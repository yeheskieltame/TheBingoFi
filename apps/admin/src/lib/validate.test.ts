import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isAccountId,
  isWalletAddress,
  parseBpDelta,
  parseExclusionKey,
  parseSeasonId,
  requiredText,
  suggestNextSeasonId,
} from "./validate.ts";

describe("parseBpDelta", () => {
  it("accepts signed integers", () => {
    assert.deepEqual(parseBpDelta("+50"), { ok: true, value: 50 });
    assert.deepEqual(parseBpDelta(" -20 "), { ok: true, value: -20 });
    assert.deepEqual(parseBpDelta("75"), { ok: true, value: 75 });
  });

  it("rejects zero, decimals, text and huge values", () => {
    for (const input of ["0", "-0", "+0", "1.5", "abc", "", "1e3", "--5", "1000001"]) {
      assert.equal(parseBpDelta(input).ok, false, input);
    }
    assert.equal(parseBpDelta("-1000000").ok, true);
  });
});

describe("requiredText", () => {
  it("trims and requires content", () => {
    assert.deepEqual(requiredText("  spam  ", "Reason"), { ok: true, value: "spam" });
    assert.deepEqual(requiredText("   ", "Reason"), { ok: false, error: "Reason is required." });
    assert.equal(requiredText("abcd", "Reason", 3).ok, false);
  });
});

describe("isWalletAddress", () => {
  it("checks 0x + 40 hex", () => {
    assert.equal(isWalletAddress("0x1234567890abcdef1234567890ABCDEF12345678"), true);
    assert.equal(isWalletAddress("0x1234"), false);
    assert.equal(isWalletAddress("1234567890abcdef1234567890abcdef12345678"), false);
    assert.equal(isWalletAddress("0xZZ34567890abcdef1234567890abcdef12345678"), false);
  });
});

describe("season ids", () => {
  it("parseSeasonId", () => {
    assert.deepEqual(parseSeasonId(" S2 ", ["S1"]), { ok: true, value: "S2" });
    assert.equal(parseSeasonId("s1", ["S1"]).ok, false);
    assert.equal(parseSeasonId("", []).ok, false);
    assert.equal(parseSeasonId("Season 2", []).ok, false);
    assert.equal(parseSeasonId("S.2", []).ok, false, "the server refuses dots");
    assert.equal(parseSeasonId("S".repeat(17), []).ok, false, "and more than 16 characters");
  });

  it("suggestNextSeasonId", () => {
    assert.equal(suggestNextSeasonId([]), "S1");
    assert.equal(suggestNextSeasonId(["S1", "S3", "beta"]), "S4");
    assert.equal(suggestNextSeasonId(["preseason"]), "S1");
  });
});

describe("exclusion keys", () => {
  it("parseExclusionKey tells a wallet from an account id and lowercases both", () => {
    assert.deepEqual(parseExclusionKey(` 0x${"AB".repeat(20)} `), {
      ok: true,
      value: { wallet: `0x${"ab".repeat(20)}` },
    });
    assert.deepEqual(parseExclusionKey("0B8F3C2E-6A1D-4F7E-9C35-2D4B8E1F0A67"), {
      ok: true,
      value: { accountId: "0b8f3c2e-6a1d-4f7e-9c35-2d4b8e1f0a67" },
    });
    for (const bad of ["", "0x1234", "Hannah", "0b8f3c2e6a1d4f7e9c352d4b8e1f0a67"]) {
      assert.equal(parseExclusionKey(bad).ok, false, bad);
    }
    assert.equal(isAccountId("0b8f3c2e-6a1d-4f7e-9c35-2d4b8e1f0a67"), true);
  });
});
