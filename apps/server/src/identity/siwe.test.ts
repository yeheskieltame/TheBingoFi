/**
 * Unit tests for the SIWE challenge store: field-by-field matching, expiry,
 * single use, owner binding, and the per-socket cap. The realtime wiring
 * (origins, link vs login, contract wallets) is covered in
 * realtime/walletAuth.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyMessage, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage, parseSiweMessage } from "viem/siwe";
import { EngineError } from "@thebingofi/engine";

import { createSiweChallenges, matchesChallenge, SIWE_STATEMENTS, SIWE_TTL_MS, type IssuedChallenge } from "./siwe.ts";

const ORIGIN = "https://app.thebingofi.xyz";
const eoaVerifier = {
  verifyMessage: ({ address, message, signature }: Parameters<typeof verifyMessage>[0]) =>
    verifyMessage({ address, message, signature }),
};

function fakeClock(start = Date.UTC(2026, 9, 4, 12)): { now: () => number; advance: (ms: number) => void } {
  let at = start;
  return { now: () => at, advance: (ms) => (at += ms) };
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => err instanceof EngineError && err.code === code);
}

// -- matchesChallenge ---------------------------------------------------------

const ADDRESS: Address = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
const ISSUED: IssuedChallenge = {
  purpose: "link",
  address: ADDRESS,
  domain: "app.thebingofi.xyz",
  scheme: undefined,
  uri: ORIGIN,
  nonce: "a1b2c3d4e5f6a7b8",
};
const ISSUED_AT = new Date(Date.UTC(2026, 9, 4, 12));

function message(overrides: Partial<Parameters<typeof createSiweMessage>[0]> = {}): string {
  return createSiweMessage({
    address: ISSUED.address,
    domain: ISSUED.domain,
    uri: ISSUED.uri,
    nonce: ISSUED.nonce,
    chainId: 91342,
    statement: SIWE_STATEMENTS.link,
    version: "1",
    issuedAt: ISSUED_AT,
    expirationTime: new Date(ISSUED_AT.getTime() + SIWE_TTL_MS),
    ...overrides,
  });
}

const DURING = new Date(ISSUED_AT.getTime() + 1000);

test("matchesChallenge accepts the message exactly as issued", () => {
  assert.equal(matchesChallenge(message(), ISSUED, DURING), true);
});

test("matchesChallenge rejects every single-field deviation", () => {
  const deviations: Record<string, string> = {
    "wrong domain": message({ domain: "evil.example" }),
    "wrong chainId": message({ chainId: 1 }),
    "wrong address": message({ address: privateKeyToAccount(generatePrivateKey()).address }),
    "wrong nonce": message({ nonce: "zzzzzzzzzzzz" }),
    "wrong uri": message({ uri: "https://evil.example" }),
    "added scheme": message({ scheme: "http" }),
    "login statement on a link challenge": message({ statement: SIWE_STATEMENTS.login }),
    "no statement": message({ statement: undefined }),
    "no expiry": message({ expirationTime: undefined }),
  };
  for (const [label, text] of Object.entries(deviations)) {
    assert.equal(matchesChallenge(text, ISSUED, DURING), false, label);
  }
});

test("matchesChallenge rejects an expired message", () => {
  const after = new Date(ISSUED_AT.getTime() + SIWE_TTL_MS);
  assert.equal(matchesChallenge(message(), ISSUED, after), false);
});

// -- challenge store ----------------------------------------------------------

test("issue builds an EIP-4361 message for the origin, chain, address and purpose", () => {
  const clock = fakeClock();
  const challenges = createSiweChallenges(eoaVerifier, { now: clock.now });
  const { nonce, message: text } = challenges.issue({
    owner: "s1",
    purpose: "login",
    address: ADDRESS,
    origin: ORIGIN,
  });

  const fields = parseSiweMessage(text);
  assert.equal(fields.domain, "app.thebingofi.xyz");
  assert.equal(fields.scheme, undefined, "https is the EIP-4361 default and stays implicit");
  assert.equal(fields.uri, ORIGIN);
  assert.equal(fields.chainId, 91342);
  assert.equal(fields.address, ADDRESS);
  assert.equal(fields.nonce, nonce);
  assert.equal(fields.statement, SIWE_STATEMENTS.login);
  assert.equal(fields.expirationTime?.getTime(), clock.now() + SIWE_TTL_MS);
});

test("a non-https origin (local dev) carries its scheme", () => {
  const challenges = createSiweChallenges(eoaVerifier);
  const { message: text } = challenges.issue({
    owner: "s1",
    purpose: "link",
    address: ADDRESS,
    origin: "http://localhost:3000",
  });
  assert.match(text, /^http:\/\/localhost:3000 wants you to sign in/);
});

test("verify accepts a correct signature once, then the nonce is gone", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const challenges = createSiweChallenges(eoaVerifier);
  const { message: text } = challenges.issue({
    owner: "s1",
    purpose: "link",
    address: account.address,
    origin: ORIGIN,
  });
  const signature = await account.signMessage({ message: text });

  assert.equal(
    await challenges.verify({ owner: "s1", purpose: "link", message: text, signature }),
    account.address.toLowerCase(),
  );
  await rejectsWith(
    challenges.verify({ owner: "s1", purpose: "link", message: text, signature }),
    "WALLET_NONCE_MISSING",
  );
});

test("verify rejects an expired challenge", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const clock = fakeClock();
  const challenges = createSiweChallenges(eoaVerifier, { now: clock.now });
  const { message: text } = challenges.issue({
    owner: "s1",
    purpose: "link",
    address: account.address,
    origin: ORIGIN,
  });
  const signature = await account.signMessage({ message: text });

  clock.advance(SIWE_TTL_MS);
  await rejectsWith(
    challenges.verify({ owner: "s1", purpose: "link", message: text, signature }),
    "WALLET_NONCE_EXPIRED",
  );
});

test("an expired challenge still says EXPIRED after another socket's wallet:nonce sweeps the store", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const clock = fakeClock();
  const challenges = createSiweChallenges(eoaVerifier, { now: clock.now });
  const { message: text } = challenges.issue({
    owner: "s1",
    purpose: "link",
    address: account.address,
    origin: ORIGIN,
  });
  const signature = await account.signMessage({ message: text });

  clock.advance(SIWE_TTL_MS + 10_000);
  challenges.issue({ owner: "s2", purpose: "link", address: account.address, origin: ORIGIN });
  challenges.issue({ owner: "s1", purpose: "link", address: account.address, origin: ORIGIN });
  await rejectsWith(
    challenges.verify({ owner: "s1", purpose: "link", message: text, signature }),
    "WALLET_NONCE_EXPIRED",
  );
});

test("verify rejects a challenge from another socket, and the wrong purpose", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const challenges = createSiweChallenges(eoaVerifier);
  const { message: text } = challenges.issue({
    owner: "s1",
    purpose: "link",
    address: account.address,
    origin: ORIGIN,
  });
  const signature = await account.signMessage({ message: text });

  await rejectsWith(
    challenges.verify({ owner: "s2", purpose: "link", message: text, signature }),
    "WALLET_NONCE_MISSING",
  );
  await rejectsWith(
    challenges.verify({ owner: "s1", purpose: "login", message: text, signature }),
    "WALLET_SIGNATURE_INVALID",
  );
});

test("verify rejects a signature by a different key, and a verifier that throws", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const impostor = privateKeyToAccount(generatePrivateKey());
  const challenges = createSiweChallenges(eoaVerifier);
  const first = challenges.issue({ owner: "s1", purpose: "link", address: account.address, origin: ORIGIN });
  await rejectsWith(
    challenges.verify({
      owner: "s1",
      purpose: "link",
      message: first.message,
      signature: await impostor.signMessage({ message: first.message }),
    }),
    "WALLET_SIGNATURE_INVALID",
  );

  const throwing = createSiweChallenges({
    verifyMessage: () => Promise.reject(new Error("rpc down")),
  });
  const second = throwing.issue({ owner: "s1", purpose: "link", address: account.address, origin: ORIGIN });
  const originalError = console.error;
  console.error = () => {};
  try {
    await rejectsWith(
      throwing.verify({
        owner: "s1",
        purpose: "link",
        message: second.message,
        signature: await account.signMessage({ message: second.message }),
      }),
      "WALLET_SIGNATURE_INVALID",
    );
  } finally {
    console.error = originalError;
  }
});

test("one socket may hold several challenges at once (auto-login and a lobby link do not clobber each other)", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const challenges = createSiweChallenges(eoaVerifier);
  const login = challenges.issue({ owner: "s1", purpose: "login", address: account.address, origin: ORIGIN });
  const link = challenges.issue({ owner: "s1", purpose: "link", address: account.address, origin: ORIGIN });

  for (const [purpose, issued] of [
    ["link", link],
    ["login", login],
  ] as const) {
    const signature = await account.signMessage({ message: issued.message });
    assert.equal(
      await challenges.verify({ owner: "s1", purpose, message: issued.message, signature }),
      account.address.toLowerCase(),
    );
  }
});

test("past the per-socket cap the oldest challenge is evicted; drop() forgets a socket's challenges", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const challenges = createSiweChallenges(eoaVerifier);
  const issued = Array.from({ length: 5 }, () =>
    challenges.issue({ owner: "s1", purpose: "link", address: account.address, origin: ORIGIN }),
  );
  const sign = (text: string) => account.signMessage({ message: text });

  await rejectsWith(
    challenges.verify({
      owner: "s1",
      purpose: "link",
      message: issued[0]!.message,
      signature: await sign(issued[0]!.message),
    }),
    "WALLET_NONCE_MISSING",
  );
  assert.ok(
    await challenges.verify({
      owner: "s1",
      purpose: "link",
      message: issued[4]!.message,
      signature: await sign(issued[4]!.message),
    }),
  );

  challenges.drop("s1");
  await rejectsWith(
    challenges.verify({
      owner: "s1",
      purpose: "link",
      message: issued[3]!.message,
      signature: await sign(issued[3]!.message),
    }),
    "WALLET_NONCE_MISSING",
  );
});
