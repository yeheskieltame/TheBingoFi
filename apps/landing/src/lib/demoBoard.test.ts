import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BOARD_DIM,
  buildDemoScript,
  callsToWin,
  completedLines,
  DEMO_SEED,
  type DemoScript,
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
 * The call index at which each of the five lines completes - the hero's pacing
 * in one array. A turn that finishes two lines at once contributes two entries
 * with the same index, so a "flash" seed is visible as a repeat.
 */
function lineCompletionCalls(script: DemoScript): number[] {
  const calls: number[] = [];
  let counted = 0;
  for (let call = 1; call <= script.calls.length && calls.length < 5; call++) {
    const lines = completedLines(markedAfter(script, call));
    while (counted < lines && calls.length < 5) {
      calls.push(call);
      counted++;
    }
  }
  return calls;
}

/**
 * Pacing guard. The hero lights one giant B-I-N-G-O letter per completed line
 * as the visitor scrolls, so what matters is not how fast DEMO_SEED wins but
 * WHEN each letter lights: five distinct turns, the first about a third of the
 * way in, the last three close together as a finale. Pinning the whole
 * schedule means a change of seed or of the shuffle cannot quietly re-pace the
 * stage - which is exactly what a faster (call-16) seed did before: it lit
 * nothing until call 13.
 */
test("DEMO_SEED lights one letter per turn, evenly paced", () => {
  const script = buildDemoScript(DEMO_SEED);
  assert.deepEqual(lineCompletionCalls(script), [6, 11, 13, 16, 18]);
  assert.equal(callsToWin(script), 18, "the fifth line completes on the last of those calls");
});

test("16 marked cells is the floor for five lines", () => {
  // Two opposite rows + one column + both diagonals: the cheapest five-line
  // set on a 5x5, found by enumerating all C(12,5) line combinations. It is
  // why no seed can win in fewer than 16 calls - the yardstick the pacing test
  // above measures DEMO_SEED's deliberately slower 18 against.
  const marked: boolean[] = new Array(25).fill(false);
  const rowsColumnAndDiagonals = [...LINES[0]!, ...LINES[4]!, ...LINES[6]!, ...LINES[10]!, ...LINES[11]!];
  for (const index of rowsColumnAndDiagonals) marked[index] = true;
  assert.equal(marked.filter(Boolean).length, 16);
  assert.equal(completedLines(marked), 5);
});
