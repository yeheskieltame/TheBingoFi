import assert from "node:assert/strict";
import { test } from "node:test";

import { tierForMaxSupply } from "./skillTier.ts";

test("tierForMaxSupply: maxSupply <= 10 is superRare", () => {
  assert.equal(tierForMaxSupply(10n), "superRare");
});

test("tierForMaxSupply: maxSupply 11..100 is rare", () => {
  assert.equal(tierForMaxSupply(11n), "rare");
  assert.equal(tierForMaxSupply(100n), "rare");
});

test("tierForMaxSupply: maxSupply 101..500 is uncommon", () => {
  assert.equal(tierForMaxSupply(101n), "uncommon");
  assert.equal(tierForMaxSupply(500n), "uncommon");
});

test("tierForMaxSupply: maxSupply > 500 is common", () => {
  assert.equal(tierForMaxSupply(501n), "common");
});
