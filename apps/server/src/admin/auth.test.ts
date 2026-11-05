/** Back office sign-in helpers and the route role table: no database, no RPC. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage, parseSiweMessage } from "viem/siwe";

import type { SignatureVerifier } from "../identity/siwe.ts";
import {
  ADMIN_SIWE_STATEMENT,
  createAdminChallenges,
  hashSessionToken,
  hasRole,
  newSessionToken,
  parseAdminWallets,
} from "./auth.ts";
import { ADMIN_ROUTES, allowedMethods, matchRoute } from "./routes.ts";
import { AdminHttpError } from "./validate.ts";

const ORIGIN = "https://admin.thebingofi.xyz";
const eoaVerifier: SignatureVerifier = {
  verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
};

function clock(start = Date.UTC(2026, 9, 6, 12)): { now: () => number; advance: (ms: number) => void } {
  let at = start;
  return { now: () => at, advance: (ms) => (at += ms) };
}

async function rejectsWith(promise: Promise<unknown>, code: string, status = 401): Promise<void> {
  await assert.rejects(
    promise,
    (err: unknown) => err instanceof AdminHttpError && err.code === code && err.status === status,
  );
}

test("hasRole ranks viewer < admin < owner", () => {
  assert.equal(hasRole("owner", "admin"), true);
  assert.equal(hasRole("admin", "admin"), true);
  assert.equal(hasRole("admin", "owner"), false);
  assert.equal(hasRole("viewer", "admin"), false);
  assert.equal(hasRole("viewer", "viewer"), true);
});

test("parseAdminWallets: comma-separated, trimmed, case-insensitive; garbage fails at boot", () => {
  const wallets = parseAdminWallets(` 0x${"AB".repeat(20)} ,,0x${"cd".repeat(20)}`);
  assert.deepEqual([...wallets], [`0x${"ab".repeat(20)}`, `0x${"cd".repeat(20)}`]);
  assert.equal(parseAdminWallets(undefined).size, 0);
  assert.equal(parseAdminWallets("").size, 0);
  assert.throws(() => parseAdminWallets("0x123"), /ADMIN_WALLETS/);
});

test("session tokens: 32 random bytes as base64url; only the sha256 is stored", () => {
  const token = newSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(newSessionToken(), token);
  assert.match(hashSessionToken(token), /^[0-9a-f]{64}$/);
  assert.equal(hashSessionToken(token), hashSessionToken(token));
});

test("challenge: the message names the origin, GIWA Sepolia, the back office statement and a 5 minute expiry", () => {
  const time = clock();
  const challenges = createAdminChallenges(() => eoaVerifier, { now: time.now });
  const account = privateKeyToAccount(generatePrivateKey());
  const fields = parseSiweMessage(challenges.issue(account.address.toLowerCase(), ORIGIN));
  assert.equal(fields.address, account.address, "checksummed in the message");
  assert.equal(fields.domain, "admin.thebingofi.xyz");
  assert.equal(fields.uri, ORIGIN);
  assert.equal(fields.scheme, undefined);
  assert.equal(fields.chainId, 91342);
  assert.equal(fields.statement, ADMIN_SIWE_STATEMENT);
  assert.equal(fields.expirationTime!.getTime() - fields.issuedAt!.getTime(), 5 * 60 * 1000);

  const local = parseSiweMessage(challenges.issue(account.address, "http://localhost:3003"));
  assert.equal(local.scheme, "http");
  assert.equal(local.domain, "localhost:3003");
});

test("challenge: a correct signature resolves to the lowercased wallet, once", async () => {
  const challenges = createAdminChallenges(() => eoaVerifier, { now: clock().now });
  const account = privateKeyToAccount(generatePrivateKey());
  const message = challenges.issue(account.address, ORIGIN);
  const signature = await account.signMessage({ message });
  assert.equal(await challenges.verify(message, signature), account.address.toLowerCase());
  await rejectsWith(challenges.verify(message, signature), "WALLET_NONCE_MISSING");
});

test("challenge: a signature from another key is WALLET_SIGNATURE_INVALID and burns the nonce", async () => {
  const challenges = createAdminChallenges(() => eoaVerifier, { now: clock().now });
  const account = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  const message = challenges.issue(account.address, ORIGIN);
  await rejectsWith(challenges.verify(message, await other.signMessage({ message })), "WALLET_SIGNATURE_INVALID");
  await rejectsWith(challenges.verify(message, await account.signMessage({ message })), "WALLET_NONCE_MISSING");
});

test("challenge: a tampered message (same nonce) is rejected even when it is validly signed", async () => {
  const challenges = createAdminChallenges(() => eoaVerifier, { now: clock().now });
  const account = privateKeyToAccount(generatePrivateKey());
  const issued = parseSiweMessage(challenges.issue(account.address, ORIGIN));
  const forged = createSiweMessage({
    address: account.address,
    domain: "evil.example",
    uri: "https://evil.example",
    nonce: issued.nonce!,
    chainId: 91342,
    statement: ADMIN_SIWE_STATEMENT,
    version: "1",
    issuedAt: issued.issuedAt!,
    expirationTime: issued.expirationTime!,
  });
  await rejectsWith(
    challenges.verify(forged, await account.signMessage({ message: forged })),
    "WALLET_SIGNATURE_INVALID",
  );
});

test("challenge: expired after 5 minutes; an unknown message has no nonce", async () => {
  const time = clock();
  const challenges = createAdminChallenges(() => eoaVerifier, { now: time.now });
  const account = privateKeyToAccount(generatePrivateKey());
  const message = challenges.issue(account.address, ORIGIN);
  const signature = await account.signMessage({ message });
  time.advance(5 * 60 * 1000);
  await rejectsWith(challenges.verify(message, signature), "WALLET_NONCE_EXPIRED");
  await rejectsWith(challenges.verify("not a siwe message", signature), "WALLET_NONCE_MISSING");
});

test("challenge: a verifier that throws (RPC down, malformed signature) is a failed verification", async () => {
  const throwing: SignatureVerifier = { verifyMessage: () => Promise.reject(new Error("rpc down")) };
  const challenges = createAdminChallenges(() => throwing, { now: clock().now });
  const account = privateKeyToAccount(generatePrivateKey());
  const message = challenges.issue(account.address, ORIGIN);
  const original = console.error;
  console.error = () => {};
  try {
    await rejectsWith(challenges.verify(message, await account.signMessage({ message })), "WALLET_SIGNATURE_INVALID");
  } finally {
    console.error = original;
  }
});

// -- route table -------------------------------------------------------------

test("routes: reads need viewer; player/flag/plaza/announcement/quest/exclusion writes admin; admins/seasons/settings writes owner", () => {
  for (const route of ADMIN_ROUTES) {
    if (route.name === "auth.logout") {
      assert.equal(route.role, "viewer", "sign-out needs a session, any role");
    } else if (route.name.startsWith("auth.")) {
      assert.equal(route.role, null, route.name);
    } else if (route.method === "GET") {
      assert.equal(route.role, "viewer", route.name);
    } else if (["admins.", "seasons.", "settings."].some((prefix) => route.name.startsWith(prefix))) {
      assert.equal(route.role, "owner", route.name);
    } else {
      assert.equal(route.role, "admin", route.name);
    }
  }
});

test("matchRoute resolves method + path and decodes params", () => {
  const uuid = "0b8f3c2e-6a1d-4f7e-9c35-2d4b8e1f0a67";
  assert.equal(matchRoute("GET", "/players")?.route.name, "players.list");
  assert.deepEqual(matchRoute("GET", `/players/${uuid}`)?.params, [uuid]);
  assert.equal(matchRoute("POST", `/players/${uuid}/points`)?.route.name, "players.points");
  assert.equal(matchRoute("DELETE", "/announcement")?.route.name, "announcement.clear");
  assert.equal(matchRoute("POST", "/announcement")?.route.name, "announcement.set");
  assert.deepEqual(matchRoute("POST", "/seasons/S%202/close")?.params, ["S 2"]);
  assert.equal(matchRoute("GET", "/metrics")?.route.name, "metrics.get");
  assert.equal(matchRoute("POST", "/metrics/exclusions")?.route.name, "metrics.exclusions.add");
  assert.deepEqual(matchRoute("DELETE", "/metrics/exclusions/12")?.params, ["12"]);
  assert.equal(matchRoute("DELETE", "/metrics/exclusions")?.route.name, undefined);
  assert.equal(matchRoute("DELETE", "/players"), undefined);
  assert.equal(matchRoute("GET", "/nope"), undefined);
  assert.throws(() => matchRoute("GET", "/players/%zz"), URIError);
});

test("allowedMethods lists what a known path answers to (the 405's Allow), nothing for an unknown one", () => {
  assert.deepEqual(allowedMethods("/announcement").sort(), ["DELETE", "POST"]);
  assert.deepEqual(allowedMethods("/players"), ["GET"]);
  assert.deepEqual(allowedMethods("/metrics/exclusions").sort(), ["GET", "POST"]);
  assert.deepEqual(allowedMethods("/nope"), []);
});

test("challenge: a flood of requests for other wallets never evicts a staff wallet's open challenge", async () => {
  const challenges = createAdminChallenges(() => eoaVerifier, { now: clock().now });
  const owner = privateKeyToAccount(generatePrivateKey());
  const message = challenges.issue(owner.address, ORIGIN, true);
  for (let i = 0; i < 1100; i++) challenges.issue(privateKeyToAccount(generatePrivateKey()).address, ORIGIN);
  assert.equal(await challenges.verify(message, await owner.signMessage({ message })), owner.address.toLowerCase());
});

test("challenge: a staff wallet keeps its 8 newest open challenges", async () => {
  const challenges = createAdminChallenges(() => eoaVerifier, { now: clock().now });
  const owner = privateKeyToAccount(generatePrivateKey());
  const messages = Array.from({ length: 9 }, () => challenges.issue(owner.address, ORIGIN, true));
  await rejectsWith(
    challenges.verify(messages[0]!, await owner.signMessage({ message: messages[0]! })),
    "WALLET_NONCE_MISSING",
  );
  const last = messages[8]!;
  assert.equal(await challenges.verify(last, await owner.signMessage({ message: last })), owner.address.toLowerCase());
});

test("challenge: requests in a staff wallet's name from another client never evict that client's own", async () => {
  const challenges = createAdminChallenges(() => eoaVerifier, { now: clock().now });
  const owner = privateKeyToAccount(generatePrivateKey());
  const message = challenges.issue(owner.address, ORIGIN, true, "203.0.113.7");
  for (let i = 0; i < 20; i++) challenges.issue(owner.address, ORIGIN, true, "198.51.100.9");
  assert.equal(await challenges.verify(message, await owner.signMessage({ message })), owner.address.toLowerCase());
});
