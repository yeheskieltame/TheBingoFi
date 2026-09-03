import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { greetingKeyFor } from "./greeting.ts";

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
