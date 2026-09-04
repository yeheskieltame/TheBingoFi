import { test } from "node:test";
import assert from "node:assert/strict";
import { padHex, stringToHex } from "viem";

import { decodeEffectType } from "./effectType.ts";

// -- real padded-bytes32 fixtures, built the same way viem/Solidity does --

/**
 * Exactly how a real `bytes32("WILD_DAUB")` Solidity string literal arrives
 * over readContract via viem: data first, zero bytes trailing (`dir:
 * "right"` - viem's padHex defaults to LEFT padding, which is for numeric
 * values, not this short-string bytes32 convention). Confirmed against the
 * real playtest evidence in the phase-14 report:
 * `0x57494c445f4441554200...00` for "WILD_DAUB" - data first, zeros after.
 */
function bytes32Of(s: string): string {
  return padHex(stringToHex(s), { size: 32, dir: "right" });
}

test("decodes a real bytes32-padded hex effectType (viem padHex/stringToHex fixture)", () => {
  assert.equal(decodeEffectType(bytes32Of("WILD_DAUB")), "WILD_DAUB");
  assert.equal(decodeEffectType(bytes32Of("DOUBLE_CALL")), "DOUBLE_CALL");
  assert.equal(decodeEffectType(bytes32Of("GHOST_CALL")), "GHOST_CALL");
  assert.equal(decodeEffectType(bytes32Of("CELL_SWAP")), "CELL_SWAP");
  assert.equal(decodeEffectType(bytes32Of("NULLIFY")), "NULLIFY");
});

test("strips ALL trailing NUL bytes, not just one", () => {
  // 32 bytes total: "WILD_DAUB" (9 bytes) + 23 trailing 0x00 bytes.
  const hex = `0x${Buffer.from("WILD_DAUB").toString("hex").padEnd(64, "0")}`;
  assert.equal(hex.length, 66);
  assert.equal(decodeEffectType(hex), "WILD_DAUB");
});

test("a short hex payload with no padding still decodes cleanly", () => {
  assert.equal(decodeEffectType(`0x${Buffer.from("X").toString("hex")}`), "X");
});

test("an already-decoded plain string (unit-test fixtures) passes through unchanged", () => {
  assert.equal(decodeEffectType("WILD_DAUB"), "WILD_DAUB");
  assert.equal(decodeEffectType(""), "");
});

test("real bytes32 encoding round-trips through decodeEffectType for every starter skill name", () => {
  for (const name of ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"]) {
    const raw = bytes32Of(name);
    assert.notEqual(raw, name, "sanity: the raw hex must actually differ from the decoded name");
    assert.equal(decodeEffectType(raw), name);
  }
});
