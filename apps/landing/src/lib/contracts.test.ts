import assert from "node:assert/strict";
import { test } from "node:test";

import { contractRows } from "./contracts.ts";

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
