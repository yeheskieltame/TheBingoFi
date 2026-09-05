import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseSkillIdParam } from "./skillIdParam.ts";

describe("parseSkillIdParam", () => {
  it("accepts a plain positive integer", () => {
    assert.equal(parseSkillIdParam("1"), 1);
    assert.equal(parseSkillIdParam("3"), 3);
    assert.equal(parseSkillIdParam("42"), 42);
  });

  it("accepts the whole 9-digit range", () => {
    assert.equal(parseSkillIdParam("999999999"), 999_999_999);
  });

  it("treats leading zeros as the same id (documented leniency)", () => {
    assert.equal(parseSkillIdParam("007"), 7);
  });

  it("rejects zero and negatives - skill ids start at 1", () => {
    assert.equal(parseSkillIdParam("0"), null);
    assert.equal(parseSkillIdParam("00"), null);
    assert.equal(parseSkillIdParam("-1"), null);
  });

  it("rejects anything that is not digits", () => {
    assert.equal(parseSkillIdParam("abc"), null);
    assert.equal(parseSkillIdParam("1abc"), null);
    assert.equal(parseSkillIdParam("0x2"), null);
    assert.equal(parseSkillIdParam("Infinity"), null);
    assert.equal(parseSkillIdParam("NaN"), null);
  });

  it("rejects non-integer and exponent notation Number() would have accepted", () => {
    assert.equal(parseSkillIdParam("1.5"), null);
    assert.equal(parseSkillIdParam("1e3"), null);
  });

  it("rejects an empty or whitespace-padded segment", () => {
    assert.equal(parseSkillIdParam(""), null);
    assert.equal(parseSkillIdParam(" "), null);
    assert.equal(parseSkillIdParam(" 3"), null);
    assert.equal(parseSkillIdParam("3 "), null);
  });

  it("rejects overflow before it can round into a different number", () => {
    // 10 digits is already past the cap, and 16+ digits is where Number()
    // starts silently returning a value that is NOT what the URL said.
    assert.equal(parseSkillIdParam("1000000000"), null);
    assert.equal(parseSkillIdParam("9007199254740993"), null);
    assert.equal(parseSkillIdParam("99999999999999999999"), null);
  });
});
