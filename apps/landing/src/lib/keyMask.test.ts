import assert from "node:assert/strict";
import { test } from "node:test";

import { keepBorderConnected } from "./keyMask.ts";

/**
 * Turns a small ASCII grid into a candidate mask: `#` is a key candidate
 * (mask 1), `.` is not (mask 0). Every row must be the same length — reads
 * far more clearly at a glance than a flat `Uint8Array` literal, which is
 * the whole point of a helper this small.
 */
function maskFromRows(rows: readonly string[]): { mask: Uint8Array; width: number; height: number } {
  const width = rows[0]?.length ?? 0;
  const height = rows.length;
  const mask = new Uint8Array(width * height);
  rows.forEach((row, y) => {
    assert.equal(row.length, width, "every row of a test grid must be the same length");
    for (let x = 0; x < width; x++) mask[y * width + x] = row[x] === "#" ? 1 : 0;
  });
  return { mask, width, height };
}

/** The flood result back to the same ASCII shape, for a readable diff on a failing assertion. */
function rowsFromMask(mask: Uint8Array, width: number, height: number): string[] {
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = "";
    for (let x = 0; x < width; x++) row += mask[y * width + x] === 1 ? "#" : ".";
    rows.push(row);
  }
  return rows;
}

test("keepBorderConnected keeps a full ring, including its bottom row", () => {
  // The ring's bottom row is never seeded directly (seeding skips the
  // bottom's interior), but it is still filled by propagation from the two
  // bottom corners, which the left/right columns do seed directly.
  const { mask, width, height } = maskFromRows(["#####", "#...#", "#...#", "#...#", "#####"]);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(rowsFromMask(result, width, height), ["#####", "#...#", "#...#", "#...#", "#####"]);
});

test("keepBorderConnected does not seed the bottom row's interior — a bottom-only region is restored, not kept as floor", () => {
  // Revision 7: the figure in the real footage always exits the frame
  // through the bottom, so fabric there can pass the colour/flatness gates
  // too; seeding the bottom used to pull those pixels into the "floor"
  // region and cut ragged bites out of the hem. This strip touches neither
  // the top row nor the left/right columns — only the bottom edge's
  // interior — so it must come back fully restored (opaque), not kept.
  const { mask, width, height } = maskFromRows([".......", ".......", ".......", ".#####."]);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(rowsFromMask(result, width, height), [".......", ".......", ".......", "......."]);
});

test("keepBorderConnected still seeds both bottom corners, through the left/right columns", () => {
  // A wide shot where the visible studio floor reaches both bottom corners
  // (but not the bottom edge in between) must still key correctly: each
  // corner is the last cell of its own column, not of a bottom-row pass.
  const { mask, width, height } = maskFromRows([".....", ".....", ".....", "#...#"]);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(rowsFromMask(result, width, height), [".....", ".....", ".....", "#...#"]);
});

test("keepBorderConnected restores an interior island the border never reaches", () => {
  // A plus-shaped blob entirely inside the border ring — the false positive
  // `keyStudioFloor` used to key out as a hole in the figure.
  const { mask, width, height } = maskFromRows([".....", "..#..", ".###.", "..#..", "....."]);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(rowsFromMask(result, width, height), [".....", ".....", ".....", ".....", "....."]);
});

test("keepBorderConnected does not treat a diagonal touch as connected (4-connectivity)", () => {
  // (0,0) is a border candidate; (1,1) only touches it corner-to-corner, which
  // 4-connectivity does not count as a connection, so (1,1) stays cut off.
  const { mask, width, height } = maskFromRows(["#....", ".#...", ".....", ".....", "....."]);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(rowsFromMask(result, width, height), ["#....", ".....", ".....", ".....", "....."]);
});

test("keepBorderConnected leaves a fully-clear frame fully clear", () => {
  // One frame that is nothing but studio floor (no figure at all): the whole
  // grid is a single region touching the border, so every pixel — including
  // ones far from any edge — must survive the fill, not just the border ring.
  const width = 6;
  const height = 6;
  const mask = new Uint8Array(width * height).fill(1);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(Array.from(result), Array.from(mask));
});

test("keepBorderConnected leaves a candidate-free mask untouched", () => {
  const width = 4;
  const height = 4;
  const mask = new Uint8Array(width * height); // no candidates anywhere
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(Array.from(result), Array.from(mask));
});

test("keepBorderConnected's reused internal buffer carries no state between calls of different sizes", () => {
  const first = maskFromRows(["#####", "#...#", "#####"]);
  const firstResult = keepBorderConnected(first.mask, first.width, first.height);
  assert.deepEqual(rowsFromMask(firstResult, first.width, first.height), ["#####", "#...#", "#####"]);

  // Same size as `first`, but its interior blob must NOT come back marked
  // just because `first`'s call left 1s in the reused buffer at those slots.
  const second = maskFromRows([".....", ".###.", "....."]);
  const secondResult = keepBorderConnected(second.mask, second.width, second.height);
  assert.deepEqual(rowsFromMask(secondResult, second.width, second.height), [".....", ".....", "....."]);

  // A different size entirely, forcing the buffer to be reallocated.
  const third = maskFromRows(["##", "##"]);
  const thirdResult = keepBorderConnected(third.mask, third.width, third.height);
  assert.deepEqual(rowsFromMask(thirdResult, third.width, third.height), ["##", "##"]);
});

test("keepBorderConnected keeps a region whose only border contact is the bottom row's interior", () => {
  // The figure exits the frame through the bottom edge (see keyMask.ts's doc
  // comment): a candidate column reaching the border ONLY via the bottom
  // row's interior is treated as figure, not floor - restored, not cut.
  const { mask, width, height } = maskFromRows([".....", ".....", "..#..", "..#..", "..#.."]);
  const result = keepBorderConnected(mask, width, height);
  assert.deepEqual(rowsFromMask(result, width, height), [".....", ".....", ".....", ".....", "....."]);
});
