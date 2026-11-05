/**
 * Wallet auth over the real Socket.IO server: the Origin allowlist, SIWE
 * challenges (tampering, link vs login, cross-socket replay, contract
 * wallets), identity:hello keeping the socket's wallet in sync with its
 * account, permanent links, and wallet:login revoking the rotated token's
 * other sockets.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { createPublicClient, custom, hashMessage, verifyMessage, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { parseSiweMessage } from "viem/siwe";
import { giwaSepolia } from "@thebingofi/chain";

import { createRealtimeServer, type LoadoutVerifier, type RealtimeServerOptions } from "./server.ts";
import { recordProgressionEvent } from "../api/progressionStore.ts";
import type { SignatureVerifier } from "../identity/siwe.ts";
import { createReferralStore } from "../referral/referralStore.ts";

type AckResponse = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string; code?: string };

const APP_ORIGIN = "http://localhost:3000";
const eoaVerifier: SignatureVerifier = {
  verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
};

function emit(socket: ClientSocket, event: string, payload: unknown): Promise<AckResponse> {
  return new Promise((resolve) => socket.emit(event, payload, (res: AckResponse) => resolve(res)));
}

function expectOk(res: AckResponse, what: string): Record<string, unknown> {
  assert.equal(res.ok, true, `${what} should succeed: ${JSON.stringify(res)}`);
  return res as Record<string, unknown>;
}

function expectCode(res: AckResponse, code: string): void {
  assert.equal(res.ok, false, `expected ${code}, got success`);
  if (!res.ok) assert.equal(res.code, code);
}

interface Harness {
  /** Connects with the given Origin header (`null` = none, like a non-browser client). */
  connect(origin?: string | null): Promise<ClientSocket>;
}

async function withServer(opts: RealtimeServerOptions, body: (h: Harness) => Promise<void>): Promise<void> {
  const srv = createServer();
  createRealtimeServer(srv, { allowedOrigins: [APP_ORIGIN], signatureVerifier: eoaVerifier, ...opts });
  await new Promise<void>((resolve) => srv.listen(0, resolve));
  const port = (srv.address() as AddressInfo).port;
  const sockets: ClientSocket[] = [];
  const connect = (origin: string | null = APP_ORIGIN): Promise<ClientSocket> =>
    new Promise((resolve, reject) => {
      const socket = ioClient(`http://localhost:${port}`, {
        reconnection: false,
        forceNew: true,
        ...(origin === null ? {} : { extraHeaders: { origin } }),
      });
      sockets.push(socket);
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", reject);
    });
  try {
    await body({ connect });
  } finally {
    for (const socket of sockets) socket.disconnect();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

async function challenge(socket: ClientSocket, address: string, purpose: "link" | "login"): Promise<string> {
  return expectOk(await emit(socket, "wallet:nonce", { address, purpose }), "wallet:nonce").message as string;
}

async function link(socket: ClientSocket, account: PrivateKeyAccount): Promise<AckResponse> {
  const message = await challenge(socket, account.address, "link");
  return emit(socket, "wallet:link", { message, signature: await account.signMessage({ message }) });
}

async function login(socket: ClientSocket, account: PrivateKeyAccount): Promise<AckResponse> {
  const message = await challenge(socket, account.address, "login");
  return emit(socket, "wallet:login", { message, signature: await account.signMessage({ message }) });
}

async function seatWallet(socket: ClientSocket): Promise<string | undefined> {
  const created = expectOk(await emit(socket, "room:create", { nickname: "Seat" }), "room:create");
  expectOk(await emit(socket, "room:leave", {}), "room:leave");
  return (created.view as { players: { wallet?: string }[] }).players[0]!.wallet;
}

// -- origin allowlist ---------------------------------------------------------

test("a disallowed Origin is refused at the handshake; an allowed one and none at all connect", async () => {
  await withServer({}, async ({ connect }) => {
    await assert.rejects(connect("https://evil.example"));
    assert.ok((await connect(APP_ORIGIN)).connected);
    assert.ok((await connect(null)).connected);
  });
});

test("wallet:nonce needs an allowlisted Origin to name as the SIWE domain", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect(null);
    const account = privateKeyToAccount(generatePrivateKey());
    expectCode(await emit(socket, "wallet:nonce", { address: account.address, purpose: "link" }), "ORIGIN_NOT_ALLOWED");
  });
});

// -- SIWE challenge -------------------------------------------------------------

test("wallet:nonce returns an EIP-4361 message for the page origin, GIWA Sepolia and the claimed address", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const res = expectOk(
      await emit(socket, "wallet:nonce", { address: account.address.toLowerCase(), purpose: "login" }),
      "wallet:nonce",
    );
    const fields = parseSiweMessage(res.message as string);
    assert.equal(fields.domain, "localhost:3000");
    assert.equal(fields.uri, APP_ORIGIN);
    assert.equal(fields.chainId, giwaSepolia.id);
    assert.equal(fields.address, account.address, "checksummed, whatever case was sent");
    assert.equal(fields.nonce, res.nonce);
    assert.match(fields.statement ?? "", /Sign in/);
    assert.ok(fields.expirationTime && fields.issuedAt && fields.expirationTime > fields.issuedAt);

    expectCode(await emit(socket, "wallet:nonce", { address: account.address }), "INVALID_PAYLOAD");
    expectCode(await emit(socket, "wallet:nonce", {}), "INVALID_PAYLOAD");
  });
});

test("a tampered message (domain, chain id, or address swapped) is rejected even when validly signed", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    const victim = privateKeyToAccount(generatePrivateKey());
    const attacker = privateKeyToAccount(generatePrivateKey());
    const tamper: Record<string, (m: string) => string> = {
      domain: (m) => m.replace("localhost:3000 wants", "evil.example wants"),
      chainId: (m) => m.replace("Chain ID: 91342", "Chain ID: 1"),
      address: (m) => m.replace(victim.address, attacker.address),
    };
    for (const [field, edit] of Object.entries(tamper)) {
      const message = edit(await challenge(socket, victim.address, "link"));
      const signer = field === "address" ? attacker : victim;
      const res = await emit(socket, "wallet:link", { message, signature: await signer.signMessage({ message }) });
      assert.equal(res.ok, false, field);
      if (!res.ok) assert.equal(res.code, "WALLET_SIGNATURE_INVALID", field);
    }
  });
});

test("a link challenge never logs in and a login challenge never links (and the failed attempt burns it)", async () => {
  await withServer({}, async ({ connect }) => {
    const owner = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    expectOk(await link(owner, account), "first link");

    const socket = await connect();
    const linkMessage = await challenge(socket, account.address, "link");
    const linkSignature = await account.signMessage({ message: linkMessage });
    expectCode(
      await emit(socket, "wallet:login", { message: linkMessage, signature: linkSignature }),
      "WALLET_SIGNATURE_INVALID",
    );
    expectCode(
      await emit(socket, "wallet:link", { message: linkMessage, signature: linkSignature }),
      "WALLET_NONCE_MISSING",
    );

    const loginMessage = await challenge(socket, account.address, "login");
    const loginSignature = await account.signMessage({ message: loginMessage });
    expectCode(
      await emit(socket, "wallet:link", { message: loginMessage, signature: loginSignature }),
      "WALLET_SIGNATURE_INVALID",
    );
  });
});

test("a challenge only verifies on the socket it was issued to", async () => {
  await withServer({}, async ({ connect }) => {
    const issuedTo = await connect();
    const thief = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const message = await challenge(issuedTo, account.address, "link");
    const signature = await account.signMessage({ message });

    expectCode(await emit(thief, "wallet:link", { message, signature }), "WALLET_NONCE_MISSING");
    expectOk(await emit(issuedTo, "wallet:link", { message, signature }), "link on the issuing socket");
  });
});

test("concurrent login and link challenges on one socket both stay valid", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const loginMessage = await challenge(socket, account.address, "login");
    const linkMessage = await challenge(socket, account.address, "link");

    expectOk(
      await emit(socket, "wallet:link", {
        message: linkMessage,
        signature: await account.signMessage({ message: linkMessage }),
      }),
      "link",
    );
    expectOk(
      await emit(socket, "wallet:login", {
        message: loginMessage,
        signature: await account.signMessage({ message: loginMessage }),
      }),
      "login with the earlier challenge",
    );
  });
});

/**
 * A GIWA public client whose only RPC is eth_call, answering like a deployed
 * ERC-1271 wallet at `wallet` that has approved exactly the message hashes
 * passed to `approve` (any other call returns false).
 */
function contractWalletClient(wallet: Address): { client: SignatureVerifier; approve: (message: string) => void } {
  const approved = new Set<string>();
  const client = createPublicClient({
    chain: giwaSepolia,
    transport: custom({
      async request({ method, params }) {
        if (method !== "eth_call") throw new Error(`unexpected RPC ${method}`);
        const data = (params as [{ data: Hex }])[0].data.toLowerCase();
        const valid = data.includes(wallet.slice(2).toLowerCase()) && [...approved].some((hash) => data.includes(hash));
        return `0x${"0".repeat(63)}${valid ? "1" : "0"}`;
      },
    }),
  });
  return { client, approve: (message) => approved.add(hashMessage(message).slice(2)) };
}

test("a smart-contract wallet links through ERC-1271 verification on the public client", async () => {
  const wallet = privateKeyToAccount(generatePrivateKey()).address;
  const { client, approve } = contractWalletClient(wallet);
  await withServer({ signatureVerifier: client }, async ({ connect }) => {
    const socket = await connect();
    const contractSignature: Hex = `0x${"ab".repeat(80)}`;

    const unapproved = await challenge(socket, wallet, "link");
    expectCode(
      await emit(socket, "wallet:link", { message: unapproved, signature: contractSignature }),
      "WALLET_SIGNATURE_INVALID",
    );

    const message = await challenge(socket, wallet, "link");
    approve(message);
    const res = expectOk(
      await emit(socket, "wallet:link", { message, signature: contractSignature }),
      "contract wallet link",
    );
    assert.equal(res.address, wallet.toLowerCase());
  });
});

// -- the socket's wallet follows its account ------------------------------------

test("re-helloing as another account drops the previous wallet (one wallet's NFTs never serve two accounts)", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();
    const holder = privateKeyToAccount(generatePrivateKey());
    expectOk(await emit(socket, "identity:hello", {}), "hello as A");
    expectOk(await link(socket, holder), "link A");

    const other = expectOk(await emit(socket, "identity:hello", {}), "hello as B");
    assert.equal(other.wallet, null);
    expectOk(await emit(socket, "room:create", { nickname: "B", mode: "standard" }), "room:create as B");
    expectCode(await emit(socket, "loadout:set", { skillIds: [1] }), "WALLET_NOT_LINKED");
  });
});

test("a wallet-bound account gets its wallet back on reconnect, with no new signature", async () => {
  await withServer({}, async ({ connect }) => {
    const first = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const token = expectOk(await emit(first, "identity:hello", {}), "hello").token as string;
    expectOk(await link(first, account), "link");
    first.disconnect();

    const second = await connect();
    expectOk(await emit(second, "identity:hello", { token }), "re-hello");
    assert.equal(await seatWallet(second), account.address.toLowerCase());
  });
});

test("a room action re-reads the wallet from the store (linked from another socket of the same account)", async () => {
  await withServer({}, async ({ connect }) => {
    const a = await connect();
    const b = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const token = expectOk(await emit(a, "identity:hello", {}), "hello a").token as string;
    expectOk(await emit(b, "identity:hello", { token }), "hello b");

    expectOk(await link(b, account), "link from b");
    assert.equal(await seatWallet(a), account.address.toLowerCase());
  });
});

// -- permanent links ------------------------------------------------------------

test("an account linked to one wallet refuses a second wallet (ACCOUNT_ALREADY_LINKED) and keeps the first", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    const first = privateKeyToAccount(generatePrivateKey());
    const second = privateKeyToAccount(generatePrivateKey());
    const token = expectOk(await emit(socket, "identity:hello", {}), "hello").token as string;
    expectOk(await link(socket, first), "first link");
    expectCode(await link(socket, second), "ACCOUNT_ALREADY_LINKED");

    const rehello = expectOk(await emit(socket, "identity:hello", { token }), "re-hello");
    assert.equal(rehello.wallet, first.address.toLowerCase());
    // The refused wallet stays free: it never got attached to anything.
    expectCode(await login(await connect(), second), "WALLET_NO_ACCOUNT");
  });
});

// -- login revokes the rotated token's sockets ----------------------------------

test("wallet:login disconnects other sockets still bound to the account's old token, and nobody else", async () => {
  await withServer({}, async ({ connect }) => {
    const owner = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const oldToken = expectOk(await emit(owner, "identity:hello", {}), "hello").token as string;
    expectOk(await link(owner, account), "link");

    const stolen = await connect();
    expectOk(await emit(stolen, "identity:hello", { token: oldToken }), "thief hello");
    const bystander = await connect();
    expectOk(await emit(bystander, "identity:hello", {}), "bystander hello");

    const kicked = (socket: ClientSocket) =>
      new Promise<string>((resolve) => socket.once("disconnect", (reason) => resolve(reason)));
    const ownerKicked = kicked(owner);
    const stolenKicked = kicked(stolen);
    const told: string[] = [];
    owner.on("session:notice", ({ code }: { code: string }) => told.push(code));

    const fresh = await connect();
    expectOk(await login(fresh, account), "login");
    assert.equal(await ownerKicked, "io server disconnect");
    assert.equal(await stolenKicked, "io server disconnect");
    assert.deepEqual(told, ["SIGNED_IN_ELSEWHERE"], "the kicked device is told why before it goes");

    assert.ok(fresh.connected, "the signing socket stays");
    assert.ok(bystander.connected, "other accounts are untouched");
    expectOk(await emit(bystander, "room:list", {}), "bystander still served");
  });
});

test("a sign-in challenge survives the reconnect a phone makes while its wallet app signs", async () => {
  await withServer({}, async ({ connect }) => {
    const first = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    const token = expectOk(await emit(first, "identity:hello", {}), "hello").token as string;
    const message = await challenge(first, account.address, "link");
    first.disconnect();

    const back = await connect();
    expectOk(await emit(back, "identity:hello", { token }), "hello again");
    const signature = await account.signMessage({ message });
    expectOk(await emit(back, "wallet:link", { message, signature }), "link on the new socket");

    // Another account's socket still can't redeem one.
    const other = await connect();
    expectOk(await emit(other, "identity:hello", {}), "other hello");
    const foreign = await challenge(back, account.address, "link");
    expectCode(
      await emit(other, "wallet:link", {
        message: foreign,
        signature: await account.signMessage({ message: foreign }),
      }),
      "WALLET_NONCE_MISSING",
    );
  });
});

test("a referral the landing guest claimed follows wallet:login, or is dropped when that account can't take it", async () => {
  const referrals = createReferralStore(null);
  await withServer({ referralStore: referrals }, async ({ connect }) => {
    const referrer = await connect();
    const referrerId = expectOk(await emit(referrer, "identity:hello", {}), "hello").playerId as string;
    const { code } = await referrals.view(referrerId);

    // A fresh wallet account that never played: the claim moves to it.
    const newcomer = privateKeyToAccount(generatePrivateKey());
    const setup = await connect();
    expectOk(await emit(setup, "identity:hello", {}), "hello");
    expectOk(await link(setup, newcomer), "link");
    const device = await connect();
    expectOk(await emit(device, "identity:hello", {}), "landing guest hello");
    assert.deepEqual(await emit(device, "referral:claim", { code }), { ok: true, result: "claimed" });
    const signedIn = expectOk(await login(device, newcomer), "login").playerId as string;
    assert.equal((await referrals.view(signedIn)).referredBy, true);

    // An account that already finished a match: the guest's claim is dropped, not stranded in `joined`.
    const veteran = privateKeyToAccount(generatePrivateKey());
    const veteranSetup = await connect();
    const veteranId = expectOk(await emit(veteranSetup, "identity:hello", {}), "hello").playerId as string;
    expectOk(await link(veteranSetup, veteran), "link");
    await recordProgressionEvent({ type: "match_played", playerId: veteranId }, []);
    const other = await connect();
    expectOk(await emit(other, "identity:hello", {}), "landing guest hello");
    assert.deepEqual(await emit(other, "referral:claim", { code }), { ok: true, result: "claimed" });
    expectOk(await login(other, veteran), "login");
    assert.equal((await referrals.view(veteranId)).referredBy, false);
    assert.equal((await referrals.view(referrerId)).joined, 1, "only the account that moved in counts");
  });
});
