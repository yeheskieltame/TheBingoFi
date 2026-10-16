import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { exclusionLabel, MAX_ROSTER_ENTRIES, parseRoster } from "./roster.ts";

// The well-known first local dev-chain key; its address is public knowledge.
const PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const PK_ADDRESS = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
const ACCOUNT = "0b8f3c2e-6a1d-4f7e-9c35-2d4b8e1f0a67";

describe("parseRoster", () => {
  it("reads the seed script's members: wallet from pk, accountId once played; secrets never come out", () => {
    // The shape apps/server/playtest/prod/seed.ts writes: { name, pk, token?, accountId?, linked?, dailyDate? }.
    const file = JSON.stringify([
      { name: "Hannah", pk: PK, token: "secret-token", accountId: ACCOUNT.toUpperCase(), linked: true },
      { name: "Minjun", pk: PK.replace("ac09", "bc09") },
    ]);
    const parsed = parseRoster(file, "BIN-10 seed roster");
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value.entries[0], {
      wallet: PK_ADDRESS,
      accountId: ACCOUNT,
      label: "BIN-10 seed roster · Hannah",
    });
    assert.equal(parsed.value.entries[1]!.label, "BIN-10 seed roster · Minjun");
    assert.match(parsed.value.entries[1]!.wallet!, /^0x[0-9a-f]{40}$/);
    assert.deepEqual(
      [parsed.value.members, parsed.value.wallets, parsed.value.accountIds, parsed.value.skipped],
      [2, 2, 1, 0],
    );
    const sent = JSON.stringify(parsed.value.entries);
    assert.equal(sent.includes(PK.slice(2)), false, "no private key");
    assert.equal(sent.includes("secret-token"), false, "no session token");
  });

  it("prefers an explicit address and skips members with no key", () => {
    const parsed = parseRoster(
      JSON.stringify([
        { nickname: "Ruby", address: `0x${"AB".repeat(20)}`, pk: PK },
        { name: "keyless" },
        "not a member",
        { wallet: `0x${"cd".repeat(20)}` },
      ]),
      "Team",
    );
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value.entries, [
      { wallet: `0x${"ab".repeat(20)}`, label: "Team · Ruby" },
      { wallet: `0x${"cd".repeat(20)}`, label: "Team" },
    ]);
    assert.equal(parsed.value.skipped, 2);
  });

  it("refuses what the server would", () => {
    assert.equal(parseRoster("{", "x").ok, false);
    assert.equal(parseRoster(JSON.stringify({ roster: [] }), "x").ok, false);
    assert.equal(parseRoster(JSON.stringify([{ name: "no key" }]), "x").ok, false);
    assert.equal(parseRoster(JSON.stringify([{ address: `0x${"a".repeat(40)}` }]), "   ").ok, false);
    const tooMany = Array.from({ length: MAX_ROSTER_ENTRIES + 1 }, () => ({ address: `0x${"a".repeat(40)}` }));
    assert.equal(parseRoster(JSON.stringify(tooMany), "x").ok, false);
  });
});

describe("exclusionLabel", () => {
  it("drops hidden characters and keeps within 64 characters without splitting one", () => {
    assert.equal(exclusionLabel(" Seed ", "Ha​nnah\u0007"), "Seed · Hannah");
    assert.equal(exclusionLabel("x".repeat(70)).length, 64);
    const label = exclusionLabel("x".repeat(62), "😀😀");
    assert.equal(label, `${"x".repeat(62)} ·`);
    assert.ok(exclusionLabel("x".repeat(60), "😀😀").length <= 64);
  });
});
