import assert from "node:assert/strict";
import { test } from "node:test";

import { contractRows, shortAddress } from "./contracts.ts";

test("contract rows list the four GIWA Sepolia contracts in catalog order with explorer links", () => {
  const rows = contractRows();
  assert.deepEqual(
    rows.map((r) => r.name),
    ["SkillRegistry", "SkillFactory", "SkillCollection", "Marketplace"],
  );
  for (const row of rows) {
    assert.match(row.address, /^0x[0-9a-fA-F]{40}$/);
    assert.equal(row.explorerUrl, `https://sepolia-explorer.giwa.io/address/${row.address}`);
  }
});

test("shortAddress keeps both ends of the address and elides the middle", () => {
  const address = "0x453Ea80704A0d28c6a174c2e0F5f0b1234f308aB";
  assert.equal(shortAddress(address), "0x453E\u202608aB");
  // Every row's short form still identifies exactly one deployed contract.
  const short = contractRows().map((row) => shortAddress(row.address));
  assert.equal(new Set(short).size, short.length);
});

test("shortAddress returns short input unchanged instead of duplicating characters", () => {
  assert.equal(shortAddress("0x1234"), "0x1234");
  assert.equal(shortAddress("0123456789"), "0123456789");
});
