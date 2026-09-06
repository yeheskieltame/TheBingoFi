import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { routeHelloAck, routeLoginAck, selectSession, type SessionSlot, type StoredSessions } from "./session.ts";

const guestSlot: SessionSlot = { token: "guest-token", accountId: "guest-account" };
const walletSlotA: SessionSlot = { token: "wallet-token-a", accountId: "wallet-account-a" };
const walletSlotB: SessionSlot = { token: "wallet-token-b", accountId: "wallet-account-b" };

const ADDRESS_A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ADDRESS_B = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function stored(overrides: Partial<StoredSessions> = {}): StoredSessions {
  return { guest: null, walletSessions: {}, ...overrides };
}

describe("selectSession", () => {
  it("disconnected with a guest slot selects the guest slot", () => {
    const active = selectSession({ connected: false }, stored({ guest: guestSlot }));
    assert.deepEqual(active, { kind: "guest", slot: guestSlot });
  });

  it("disconnected with ONLY wallet sessions is a fresh guest - NEVER a wallet session (the user ruling)", () => {
    const active = selectSession({ connected: false }, stored({ walletSessions: { [ADDRESS_A]: walletSlotA } }));
    assert.deepEqual(active, { kind: "guest", slot: null });
  });

  it("connected address with a stored session selects that wallet session", () => {
    const active = selectSession(
      { connected: true, address: ADDRESS_A },
      stored({ guest: guestSlot, walletSessions: { [ADDRESS_A]: walletSlotA } }),
    );
    assert.deepEqual(active, { kind: "wallet", address: ADDRESS_A, slot: walletSlotA });
  });

  it("connected address WITHOUT a stored session falls back to the guest slot (a guest playing with a wallet connected is normal)", () => {
    const active = selectSession({ connected: true, address: ADDRESS_A }, stored({ guest: guestSlot }));
    assert.deepEqual(active, { kind: "guest", slot: guestSlot });
  });

  it("an address switch follows the connected address", () => {
    const sessions = stored({ walletSessions: { [ADDRESS_A]: walletSlotA, [ADDRESS_B]: walletSlotB } });
    const before = selectSession({ connected: true, address: ADDRESS_B }, sessions);
    const after = selectSession({ connected: true, address: ADDRESS_A }, sessions);
    assert.deepEqual(before, { kind: "wallet", address: ADDRESS_B, slot: walletSlotB });
    assert.deepEqual(after, { kind: "wallet", address: ADDRESS_A, slot: walletSlotA });
  });

  it("lookup is address-case-insensitive (wagmi reports checksummed, the map is keyed lowercase)", () => {
    const checksummed = "0xAaAaAAAAaAAAAAAAAAaaAAAAAaaAAaaaAAAAAAAa";
    const active = selectSession(
      { connected: true, address: checksummed },
      stored({ walletSessions: { [ADDRESS_A]: walletSlotA } }),
    );
    assert.deepEqual(active, { kind: "wallet", address: ADDRESS_A, slot: walletSlotA });
  });

  it("connected but with no address at all behaves as disconnected", () => {
    const active = selectSession({ connected: true }, stored({ guest: guestSlot }));
    assert.deepEqual(active, { kind: "guest", slot: guestSlot });
  });
});

describe("routeHelloAck", () => {
  it("a guest-slot token that acks a wallet migrates: store under the wallet, clear the guest slot, move the nickname (spec §4.1)", () => {
    const decision = routeHelloAck({ playerId: "acct", token: "tok", wallet: ADDRESS_A }, { kind: "guest" }, true);
    assert.deepEqual(decision, {
      store: { target: "wallet", address: ADDRESS_A },
      slot: { token: "tok", accountId: "acct" },
      clearGuestSlot: true,
      removeWalletSession: null,
      migrateLegacyNickname: true,
    });
  });

  it("the acked wallet address is lowercased before it becomes a map key", () => {
    const decision = routeHelloAck(
      { playerId: "acct", token: "tok", wallet: "0xAaAaAAAAaAAAAAAAAAaaAAAAAaaAAaaaAAAAAAAa" },
      { kind: "guest" },
      true,
    );
    assert.deepEqual(decision.store, { target: "wallet", address: ADDRESS_A });
  });

  it("a wallet-slot token that acks its own wallet just refreshes that entry - nothing cleared, nothing migrated", () => {
    const decision = routeHelloAck(
      { playerId: "acct", token: "tok", wallet: ADDRESS_A },
      { kind: "wallet", address: ADDRESS_A },
      true,
    );
    assert.deepEqual(decision, {
      store: { target: "wallet", address: ADDRESS_A },
      slot: { token: "tok", accountId: "acct" },
      clearGuestSlot: false,
      removeWalletSession: null,
      migrateLegacyNickname: false,
    });
  });

  it("a wallet-slot token that acks a DIFFERENT wallet re-homes the entry and removes the stale one", () => {
    const decision = routeHelloAck(
      { playerId: "acct", token: "tok", wallet: ADDRESS_B },
      { kind: "wallet", address: ADDRESS_A },
      true,
    );
    assert.deepEqual(decision.store, { target: "wallet", address: ADDRESS_B });
    assert.equal(decision.removeWalletSession, ADDRESS_A);
    assert.equal(decision.clearGuestSlot, false);
  });

  it("a wallet-slot token that acks wallet:null is STALE (rotated away): remove the dead entry and DISCARD the minted guest when a real guest slot exists", () => {
    const decision = routeHelloAck(
      { playerId: "minted-guest", token: "minted-token", wallet: null },
      { kind: "wallet", address: ADDRESS_A },
      true,
    );
    assert.deepEqual(decision, {
      store: null,
      slot: { token: "minted-token", accountId: "minted-guest" },
      clearGuestSlot: false,
      removeWalletSession: ADDRESS_A,
      migrateLegacyNickname: false,
    });
  });

  it("the same stale case with NO guest slot keeps the minted guest as the new guest slot", () => {
    const decision = routeHelloAck(
      { playerId: "minted-guest", token: "minted-token", wallet: null },
      { kind: "wallet", address: ADDRESS_A },
      false,
    );
    assert.deepEqual(decision.store, { target: "guest" });
    assert.equal(decision.removeWalletSession, ADDRESS_A);
  });

  it("a guest-slot token that acks wallet:null is today's flow byte-for-byte: refresh the guest slot, touch nothing else", () => {
    const decision = routeHelloAck(
      { playerId: "guest-account", token: "guest-token", wallet: null },
      { kind: "guest" },
      true,
    );
    assert.deepEqual(decision, {
      store: { target: "guest" },
      slot: { token: "guest-token", accountId: "guest-account" },
      clearGuestSlot: false,
      removeWalletSession: null,
      migrateLegacyNickname: false,
    });
  });

  it("a fresh handshake with no stored token stores the minted guest in the guest slot", () => {
    const decision = routeHelloAck(
      { playerId: "new-guest", token: "new-token", wallet: null },
      { kind: "none" },
      false,
    );
    assert.deepEqual(decision.store, { target: "guest" });
    assert.equal(decision.clearGuestSlot, false);
    assert.equal(decision.migrateLegacyNickname, false);
  });

  it("a fresh handshake that acks a wallet (token-less recovery is impossible, but a raced link is not) stores under the wallet without touching the guest slot", () => {
    const decision = routeHelloAck({ playerId: "acct", token: "tok", wallet: ADDRESS_A }, { kind: "none" }, false);
    assert.deepEqual(decision.store, { target: "wallet", address: ADDRESS_A });
    assert.equal(decision.clearGuestSlot, false);
    assert.equal(decision.migrateLegacyNickname, false);
  });
});

describe("routeLoginAck", () => {
  it("stores the rotated credential under the lowercased wallet address", () => {
    const decision = routeLoginAck(
      { playerId: "acct", token: "rotated", wallet: "0xAaAaAAAAaAAAAAAAAAaaAAAAAaaAAaaaAAAAAAAa" },
      null,
    );
    assert.equal(decision.address, ADDRESS_A);
    assert.deepEqual(decision.slot, { token: "rotated", accountId: "acct" });
    assert.equal(decision.clearGuestSlot, false);
    assert.equal(decision.migrateLegacyNickname, false);
  });

  it("clears the guest slot AND migrates the nickname when it holds THE SAME account - this login just rotated its token dead (the guest-twin bug)", () => {
    const decision = routeLoginAck({ playerId: "acct", token: "rotated", wallet: ADDRESS_A }, "acct");
    assert.equal(decision.clearGuestSlot, true);
    assert.equal(decision.migrateLegacyNickname, true);
  });

  it("leaves a guest slot holding a DIFFERENT account untouched", () => {
    const decision = routeLoginAck({ playerId: "acct", token: "rotated", wallet: ADDRESS_A }, "other-guest");
    assert.equal(decision.clearGuestSlot, false);
    assert.equal(decision.migrateLegacyNickname, false);
  });
});
