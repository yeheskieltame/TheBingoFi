import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { exclusionLabel, MAX_ROSTER_ENTRIES, parseRoster } from "./roster.ts";

const ACCOUNT = "0b8f3c2e-6a1d-4f7e-9c35-2d4b8e1f0a67";
const ADDRESS = `0x${"AB".repeat(20)}`;

describe("parseRoster", () => {
  it("reads the seed script's address-only roster: wallet, accountId once played, name as label", () => {
    // The shape apps/server/playtest/prod/seed.ts writes next to its roster: { name, address, accountId? }.
    const file = JSON.stringify([
      { name: "Hannah", address: ADDRESS, accountId: ACCOUNT.toUpperCase() },
      { nickname: "Ruby", wallet: `0x${"cd".repeat(20)}` },
      { name: "keyless" },
      "not a member",
    ]);
    const parsed = parseRoster(file, "BIN-10 seed roster");
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value.entries, [
      { wallet: ADDRESS.toLowerCase(), accountId: ACCOUNT, label: "BIN-10 seed roster · Hannah" },
      { wallet: `0x${"cd".repeat(20)}`, label: "BIN-10 seed roster · Ruby" },
    ]);
    assert.deepEqual(
      [parsed.value.members, parsed.value.wallets, parsed.value.accountIds, parsed.value.skipped],
      [4, 2, 1, 2],
    );
  });

  it("refuses a roster that still carries private keys or tokens", () => {
    for (const secret of [{ pk: `0x${"1".repeat(64)}` }, { privateKey: "x" }, { token: "t" }]) {
      const parsed = parseRoster(JSON.stringify([{ name: "Hannah", address: ADDRESS, ...secret }]), "x");
      assert.equal(parsed.ok, false);
    }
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
