import assert from "node:assert/strict";
import { test } from "node:test";

import { draftCascadeDelaySeconds, DRAFT_SHUFFLE_TOTAL_MS, isShuffleChange, movedCellCount } from "./draftMotion.ts";

const BOARD = Array.from({ length: 25 }, (_, i) => i + 1);

function swap(board: readonly number[], a: number, b: number): number[] {
  const next = [...board];
  [next[a], next[b]] = [next[b]!, next[a]!];
  return next;
}

test("movedCellCount: counts only the positions whose number changed", () => {
  assert.equal(movedCellCount(BOARD, BOARD), 0);
  assert.equal(movedCellCount(BOARD, swap(BOARD, 0, 24)), 2);
  assert.equal(movedCellCount(BOARD, [...BOARD].reverse()), 24); // the middle cell maps to itself
});

test("movedCellCount: a length mismatch counts as fully changed", () => {
  assert.equal(movedCellCount([], BOARD), 25);
  assert.equal(movedCellCount(BOARD, [1, 2, 3]), 3);
});

test("isShuffleChange: a swap is not a shuffle", () => {
  assert.equal(isShuffleChange(BOARD, swap(BOARD, 3, 9)), false);
  // useDraftBoard.swapCells rejects a === b, so a swap always moves exactly
  // two cells - never one.
  assert.equal(isShuffleChange(BOARD, BOARD), false);
});

test("isShuffleChange: a fresh permutation is a shuffle", () => {
  assert.equal(isShuffleChange(BOARD, [...BOARD].reverse()), true);
  assert.equal(isShuffleChange(BOARD, swap(swap(BOARD, 0, 1), 5, 6)), true);
});

test("draftCascadeDelaySeconds: the first cell starts at once and the last at the full budget", () => {
  assert.equal(draftCascadeDelaySeconds(0, 25), 0);
  assert.equal(draftCascadeDelaySeconds(24, 25), DRAFT_SHUFFLE_TOTAL_MS / 1000);
  assert.ok(DRAFT_SHUFFLE_TOTAL_MS <= 400, "the plan caps the cascade at 400ms total");
});

test("draftCascadeDelaySeconds: delays rise in reading order", () => {
  const delays = [0, 6, 12, 18, 24].map((index) => draftCascadeDelaySeconds(index, 25));
  for (let i = 1; i < delays.length; i++) {
    assert.ok(delays[i]! > delays[i - 1]!);
  }
});

test("draftCascadeDelaySeconds: degenerate boards never delay", () => {
  assert.equal(draftCascadeDelaySeconds(0, 1), 0);
  assert.equal(draftCascadeDelaySeconds(-2, 25), 0);
  // An index past the end is clamped to the last slot rather than overshooting.
  assert.equal(draftCascadeDelaySeconds(99, 25), DRAFT_SHUFFLE_TOTAL_MS / 1000);
});
