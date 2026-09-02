import assert from "node:assert/strict";
import { test } from "node:test";

import { LINES } from "@thebingofi/engine";

import { LINE_BAR_THICKNESS_PERCENT, lineBarStyle } from "./lineGeometry.ts";

test("every engine LINES index has a bar", () => {
  for (let index = 0; index < LINES.length; index++) {
    assert.ok(lineBarStyle(index), `no bar for LINES[${index}]`);
  }
});

test("a row bar spans the full width at that row's centre", () => {
  assert.deepEqual(lineBarStyle(0), {
    left: "0%",
    top: "10%",
    width: "100%",
    height: `${LINE_BAR_THICKNESS_PERCENT}%`,
    transform: "translateY(-50%)",
  });
  // Rows 1 and 3, not just the endpoints and the middle (M9).
  assert.equal(lineBarStyle(1)?.top, "30%");
  assert.equal(lineBarStyle(3)?.top, "70%");
  assert.equal(lineBarStyle(2)?.top, "50%");
  assert.equal(lineBarStyle(4)?.top, "90%");
});

test("a column bar is a full-width bar turned a quarter turn onto that column's centre", () => {
  const first = lineBarStyle(5);
  assert.equal(first?.left, "10%");
  assert.equal(first?.top, "50%");
  assert.equal(first?.width, "100%");
  assert.equal(first?.height, `${LINE_BAR_THICKNESS_PERCENT}%`);
  assert.equal(first?.transform, "translate(-50%, -50%) rotate(90deg)");
  assert.equal(lineBarStyle(9)?.left, "90%");
});

test("the diagonals are sqrt(2) long, centred, and rotated opposite ways", () => {
  const main = lineBarStyle(10);
  const anti = lineBarStyle(11);
  assert.equal(main?.left, "50%");
  assert.equal(main?.top, "50%");
  assert.equal(main?.width, `${Math.SQRT2 * 100}%`);
  assert.equal(main?.height, `${LINE_BAR_THICKNESS_PERCENT}%`);
  assert.equal(main?.transform, "translate(-50%, -50%) rotate(45deg)");
  assert.equal(anti?.height, `${LINE_BAR_THICKNESS_PERCENT}%`);
  assert.equal(anti?.transform, "translate(-50%, -50%) rotate(-45deg)");
});

test("an index that is not a line gets no bar", () => {
  assert.equal(lineBarStyle(-1), null);
  assert.equal(lineBarStyle(LINES.length), null);
  assert.equal(lineBarStyle(1.5), null);
});

test("every bar is thinner than a cell, so a sweep never covers the whole board", () => {
  assert.ok(LINE_BAR_THICKNESS_PERCENT < 20, "a cell is 20% of the board");
});
