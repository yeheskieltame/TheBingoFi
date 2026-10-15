import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { greetingKeyFor, nameWidthUnits, stackedGreeting } from "./greeting.ts";

/** Every hour of a day, so no bucket can silently swallow a neighbour's range. */
function keysFor(hours: readonly number[]): readonly string[] {
  return hours.map((hour) => greetingKeyFor(hour));
}

describe("greetingKeyFor", () => {
  it("calls 5-11 morning", () => {
    assert.deepEqual(
      keysFor([5, 6, 7, 8, 9, 10, 11]),
      Array.from({ length: 7 }, () => "morning"),
    );
  });

  it("calls 12-17 afternoon", () => {
    assert.deepEqual(
      keysFor([12, 13, 14, 15, 16, 17]),
      Array.from({ length: 6 }, () => "afternoon"),
    );
  });

  it("calls 18-23 and 0-4 evening", () => {
    assert.deepEqual(
      keysFor([18, 19, 20, 21, 22, 23]),
      Array.from({ length: 6 }, () => "evening"),
    );
    assert.deepEqual(
      keysFor([0, 1, 2, 3, 4]),
      Array.from({ length: 5 }, () => "evening"),
    );
  });

  it("puts each boundary hour in the bucket it opens, not the one it closes", () => {
    assert.equal(greetingKeyFor(4), "evening");
    assert.equal(greetingKeyFor(5), "morning");
    assert.equal(greetingKeyFor(11), "morning");
    assert.equal(greetingKeyFor(12), "afternoon");
    assert.equal(greetingKeyFor(17), "afternoon");
    assert.equal(greetingKeyFor(18), "evening");
  });
});

/**
 * The stacked arrangement is driven by the dictionary templates themselves,
 * so the cases below use the REAL strings from i18n/en.ts and i18n/ko.ts
 * (copied, not imported: this module is pure and must stay testable without
 * pulling a dictionary in). If a template ever changes shape, these fail.
 */
describe("stackedGreeting", () => {
  it("puts a name-last sentence (en) above the name, with nothing glued", () => {
    assert.deepEqual(stackedGreeting("Good afternoon, {name}"), {
      lead: "Good afternoon,",
      glue: "",
      leadBelow: false,
    });
  });

  it("keeps the ko honorific welded to the name and drops the rest below", () => {
    assert.deepEqual(stackedGreeting("{name}님, 좋은 오후예요"), {
      lead: "좋은 오후예요",
      glue: "님,",
      leadBelow: true,
    });
    assert.deepEqual(stackedGreeting("{name}님, 좋은 아침이에요"), {
      lead: "좋은 아침이에요",
      glue: "님,",
      leadBelow: true,
    });
  });

  it("yields the bare name for the pre-mount template, so nothing is invented before the clock is read", () => {
    assert.deepEqual(stackedGreeting("{name}"), { lead: "", glue: "", leadBelow: true });
  });

  it("falls back to the first space when a name-first template has no comma", () => {
    assert.deepEqual(stackedGreeting("{name}님 좋은 오후예요"), {
      lead: "좋은 오후예요",
      glue: "님",
      leadBelow: true,
    });
  });

  it("glues a whole fragment rather than tearing a word when there is no boundary at all", () => {
    assert.deepEqual(stackedGreeting("{name}님"), { lead: "", glue: "님", leadBelow: true });
  });
});

describe("nameWidthUnits", () => {
  it("counts a Latin glyph as one and a Hangul syllable as wider", () => {
    assert.equal(nameWidthUnits("ABCDEFGHIJ"), 10);
    assert.equal(nameWidthUnits("게스트님,"), 1.6 * 4 + 1);
  });

  it("never drops below 4, so a short name keeps the full display size", () => {
    assert.equal(nameWidthUnits("Al"), 4);
    assert.equal(nameWidthUnits(""), 4);
  });
});
