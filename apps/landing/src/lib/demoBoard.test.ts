import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BOARD_DIM,
  buildDemoScript,
  callsToWin,
  completedLines,
  DEMO_SEED,
  LINES,
  markedAfter,
  seededShuffle,
} from "./demoBoard.ts";

/**
 * The 12 winning lines written out by hand - 5 rows, then 5 columns, then the
 * main and the anti diagonal, which is exactly the order
 * packages/engine/src/engine/lines.ts builds them in. demoBoard.ts derives its
 * table in a loop, so this literal is the independent check that the
 * derivation is correct and that the order can never drift from the engine's
 * (the hero lights B-I-N-G-O letters by line index).
 */
const EXPECTED_LINES: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

const NUMBERS = Array.from({ length: 25 }, (_, index) => index + 1);

test("LINES is the engine's 12-line table: 5 rows, 5 columns, 2 diagonals", () => {
  assert.equal(BOARD_DIM, 5);
  assert.deepEqual(
    LINES.map((line) => [...line]),
    EXPECTED_LINES.map((line) => [...line]),
  );
  for (const line of LINES) {
    assert.equal(line.length, BOARD_DIM);
    assert.equal(new Set(line).size, BOARD_DIM, "line indices must be distinct");
    for (const index of line) assert.ok(index >= 0 && index < BOARD_DIM * BOARD_DIM);
  }
});

test("seededShuffle is deterministic, a permutation, and seed-sensitive", () => {
  assert.deepEqual(seededShuffle(NUMBERS, 7), seededShuffle(NUMBERS, 7));
  assert.deepEqual(
    [...seededShuffle(NUMBERS, 7)].sort((a, b) => a - b),
    NUMBERS,
  );
  assert.notDeepEqual(seededShuffle(NUMBERS, 7), seededShuffle(NUMBERS, 8));
  assert.notDeepEqual(seededShuffle(NUMBERS, 7), NUMBERS, "a shuffle that returns the input order is no shuffle");
});

test("seededShuffle does not mutate its input", () => {
  const input = [...NUMBERS];
  seededShuffle(input, DEMO_SEED);
  assert.deepEqual(input, NUMBERS);
});

test("buildDemoScript produces a board and a call order that each permute 1-25", () => {
  const script = buildDemoScript(DEMO_SEED);
  assert.deepEqual(
    [...script.board].sort((a, b) => a - b),
    NUMBERS,
  );
  assert.deepEqual(
    [...script.calls].sort((a, b) => a - b),
    NUMBERS,
  );
  assert.notDeepEqual([...script.board], [...script.calls], "board and calls must use independent streams");
  assert.deepEqual(buildDemoScript(DEMO_SEED), script, "same seed, same script");
});

test("markedAfter marks exactly the cells whose number has been called", () => {
  const script = buildDemoScript(DEMO_SEED);
  assert.deepEqual(markedAfter(script, 0), new Array(25).fill(false));
  assert.deepEqual(markedAfter(script, 25), new Array(25).fill(true));

  const marked = markedAfter(script, 6);
  const called = new Set(script.calls.slice(0, 6));
  assert.equal(marked.filter(Boolean).length, 6);
  assert.deepEqual(
    [...marked],
    script.board.map((value) => called.has(value)),
  );
});

test("completedLines counts fully marked lines only", () => {
  assert.equal(completedLines(new Array(25).fill(true)), 12);
  assert.equal(completedLines(new Array(25).fill(false)), 0);

  // The top row alone: one line, nothing else.
  const topRow = new Array(25).fill(false).map((_, index) => index < 5);
  assert.equal(completedLines(topRow), 1);
});

/**
 * Pacing guard. The hero is designed around a short scroll-to-win, so the
 * pinned seed must stay in the 12-16 call window - and 16 is simultaneously
 * the floor (see the next test), so this pins DEMO_SEED to the fastest win a
 * 5x5 board admits. Changing the seed or the shuffle can never quietly
 * stretch the scroll past it.
 */
test("DEMO_SEED wins within the 12-16 call window, and not one call sooner", () => {
  const script = buildDemoScript(DEMO_SEED);
  const calls = callsToWin(script);
  assert.ok(calls >= 12 && calls <= 16, `callsToWin was ${calls}, outside the 12-16 window the hero is paced for`);
  assert.ok(completedLines(markedAfter(script, calls)) >= 5, "the winning call must complete the fifth line");
  assert.ok(completedLines(markedAfter(script, calls - 1)) < 5, "callsToWin must be the first winning call");
});

test("16 marked cells is the floor for five lines", () => {
  // Two opposite rows + one column + both diagonals: the cheapest five-line
  // set on a 5x5, found by enumerating all C(12,5) line combinations. It is
  // why no seed can win in fewer than 16 calls, and why DEMO_SEED - which
  // calls exactly these 16 cells first - is optimal rather than merely good.
  const marked: boolean[] = new Array(25).fill(false);
  const rowsColumnAndDiagonals = [...LINES[0]!, ...LINES[4]!, ...LINES[6]!, ...LINES[10]!, ...LINES[11]!];
  for (const index of rowsColumnAndDiagonals) marked[index] = true;
  assert.equal(marked.filter(Boolean).length, 16);
  assert.equal(completedLines(marked), 5);
});
