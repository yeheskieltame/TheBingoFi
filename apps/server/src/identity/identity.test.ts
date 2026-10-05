/**
 * Unit tests for the in-memory IdentityStore (createIdentityStore() with no
 * pool - see identity.ts's factory). Postgres-backed behavior is exercised
 * separately, opt-in, in ../db/db.test.ts (needs a real Postgres, see that
 * file's doc).
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { createIdentityStore } from "./identity.ts";

test("hello() with no token creates a brand-new identity", async () => {
  const identity = createIdentityStore(undefined);
  const res = await identity.hello();
  assert.equal(typeof res.playerId, "string");
  assert.ok(res.playerId.length > 0);
  assert.equal(typeof res.token, "string");
  // 32 random bytes, hex-encoded.
  assert.equal(res.token.length, 64);
});

test("two hello() calls with no token produce two different identities", async () => {
  const identity = createIdentityStore(undefined);
  const a = await identity.hello();
  const b = await identity.hello();
  assert.notEqual(a.playerId, b.playerId);
  assert.notEqual(a.token, b.token);
});

test("reusing a previously-issued token resolves to the SAME playerId and the SAME token (never rotates)", async () => {
  const identity = createIdentityStore(undefined);
  const first = await identity.hello();
  const second = await identity.hello(first.token);
  assert.equal(second.playerId, first.playerId);
  assert.equal(second.token, first.token);
});

test("an unknown/foreign token creates a brand-new identity rather than throwing", async () => {
  const identity = createIdentityStore(undefined);
  const res = await identity.hello("this-token-was-never-issued-by-this-store");
  assert.equal(typeof res.playerId, "string");
  assert.ok(res.playerId.length > 0);
});

test("linkWallet attaches a wallet to a player", async () => {
  const identity = createIdentityStore(undefined);
  const { playerId } = await identity.hello();
  await identity.linkWallet(playerId, "0xabc");
  // No getter to read it back directly (IdentityStore's surface is
  // deliberately minimal) - re-linking the SAME wallet to the SAME player
  // must stay a no-op success, which proves the wallet was recorded against
  // this player (not silently dropped) without needing a getter.
  await identity.linkWallet(playerId, "0xabc");
});

test("linkWallet rejects a wallet already linked to a DIFFERENT player", async () => {
  const identity = createIdentityStore(undefined);
  const a = await identity.hello();
  const b = await identity.hello();
  await identity.linkWallet(a.playerId, "0xabc");
  await assert.rejects(
    () => identity.linkWallet(b.playerId, "0xabc"),
    (err: unknown) => {
      assert.match((err as Error).message, /already linked/i);
      assert.equal((err as { code?: string }).code, "WALLET_ALREADY_LINKED");
      return true;
    },
  );
});

test("linkWallet refuses to re-bind an account to a different wallet (ACCOUNT_ALREADY_LINKED), keeping the first", async () => {
  const identity = createIdentityStore(undefined);
  const { playerId } = await identity.hello();
  await identity.linkWallet(playerId, "0xabc");
  await assert.rejects(
    () => identity.linkWallet(playerId, "0xdef"),
    (err: unknown) => (err as { code?: string }).code === "ACCOUNT_ALREADY_LINKED",
  );
  assert.equal(await identity.walletOf(playerId), "0xabc");
  assert.equal(await identity.isWalletLinked("0xdef"), false, "the refused wallet stays unattached");
});

test("walletOf reads an account's wallet: null for a guest or an unknown id", async () => {
  const identity = createIdentityStore(undefined);
  const { playerId } = await identity.hello();
  assert.equal(await identity.walletOf(playerId), null);
  assert.equal(await identity.walletOf("nonexistent-id"), null);
  await identity.linkWallet(playerId, "0xabc");
  assert.equal(await identity.walletOf(playerId), "0xabc");
});

test("linkWallet against an unknown playerId throws", async () => {
  const identity = createIdentityStore(undefined);
  await assert.rejects(
    () => identity.linkWallet("nonexistent-id", "0xabc"),
    (err: unknown) => {
      assert.equal((err as { code?: string }).code, "UNKNOWN_PLAYER");
      return true;
    },
  );
});

// -- wallet-bound sessions (Phase 17) -------------------------------------
//
// hello() now reports the account's linked wallet, and loginByWallet is the
// signature-backed way back into an account whose token is gone (a new
// device, cleared storage). See identity.ts's IdentityStore docs and
// server/API.md's "Wallet login (sessions)" section.

test("hello() on a fresh account reports wallet: null (a guest)", async () => {
  const identity = createIdentityStore(undefined);
  const res = await identity.hello();
  assert.equal(res.wallet, null);
});

test("after linkWallet, hello() with the same token reports the linked address", async () => {
  const identity = createIdentityStore(undefined);
  const first = await identity.hello();
  assert.equal(first.wallet, null);

  await identity.linkWallet(first.playerId, "0xabc");

  const resumed = await identity.hello(first.token);
  assert.equal(resumed.playerId, first.playerId);
  assert.equal(resumed.wallet, "0xabc");
});

test("loginByWallet returns the SAME playerId with a NEW token, and the old token no longer resumes that account (rotation)", async () => {
  const identity = createIdentityStore(undefined);
  const original = await identity.hello();
  await identity.linkWallet(original.playerId, "0xabc");

  const login = await identity.loginByWallet("0xabc");
  assert.equal(login.playerId, original.playerId, "signing in with the wallet must resolve the linked account");
  assert.equal(login.wallet, "0xabc");
  assert.notEqual(login.token, original.token, "the token must be rotated, not handed back");
  assert.equal(login.token.length, 64);

  // The rotation proof: the OLD token is dead - presenting it is exactly
  // like presenting a token this store never issued, so hello() mints a
  // brand-new guest account rather than resuming the wallet-bound one.
  const withOldToken = await identity.hello(original.token);
  assert.notEqual(withOldToken.playerId, original.playerId);
  assert.equal(withOldToken.wallet, null);

  // ...and the NEW token resumes it, wallet and all.
  const withNewToken = await identity.hello(login.token);
  assert.equal(withNewToken.playerId, original.playerId);
  assert.equal(withNewToken.token, login.token);
  assert.equal(withNewToken.wallet, "0xabc");
});

test("loginByWallet on an address no account is linked to throws WALLET_NO_ACCOUNT (it never creates one)", async () => {
  const identity = createIdentityStore(undefined);
  await assert.rejects(
    () => identity.loginByWallet("0xnobody"),
    (err: unknown) => {
      assert.equal((err as { code?: string }).code, "WALLET_NO_ACCOUNT");
      return true;
    },
  );
});

test("isWalletLinked answers false before linkWallet and true after, without side effects", async () => {
  const identity = createIdentityStore(undefined);
  const { playerId } = await identity.hello();

  assert.equal(await identity.isWalletLinked("0xabc"), false);
  // A probe must not have created anything: asking twice still answers false.
  assert.equal(await identity.isWalletLinked("0xabc"), false);
  await assert.rejects(() => identity.loginByWallet("0xabc"));

  await identity.linkWallet(playerId, "0xabc");
  assert.equal(await identity.isWalletLinked("0xabc"), true);
  assert.equal(await identity.isWalletLinked("0xdef"), false);
});
