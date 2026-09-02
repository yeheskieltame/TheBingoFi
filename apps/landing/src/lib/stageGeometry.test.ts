import assert from "node:assert/strict";
import { test } from "node:test";

import { fillTemplate, lineBarStyle, turnFor } from "./stageGeometry.ts";

/** The stage's own values, so the assertions below describe the real hero. */
const WIN_AT = 18;
const PLAY_FRACTION = 0.92;

test("turnFor starts at turn 0 and reaches winAt once the match has been played", () => {
  assert.equal(turnFor(0, WIN_AT, PLAY_FRACTION), 0);
  assert.equal(turnFor(PLAY_FRACTION, WIN_AT, PLAY_FRACTION), WIN_AT);
  assert.equal(turnFor(1, WIN_AT, PLAY_FRACTION), WIN_AT, "the tail of the scroll holds the winning frame");
});

test("turnFor is monotone and never overshoots winAt", () => {
  let previous = 0;
  // Well past both ends: a rubber-band scroll can report either.
  for (let step = -20; step <= 120; step++) {
    const turn = turnFor(step / 100, WIN_AT, PLAY_FRACTION);
    assert.ok(turn >= previous, `turn went backwards at progress ${step / 100}`);
    assert.ok(turn >= 0 && turn <= WIN_AT, `turn ${turn} is outside 0..${WIN_AT}`);
    previous = turn;
  }
  assert.equal(turnFor(-1, WIN_AT, PLAY_FRACTION), 0, "a negative progress is still turn 0");
});

test("turnFor spends the whole play fraction on the match, one turn at a time", () => {
  const turns = new Set<number>();
  for (let step = 0; step <= 1000; step++) turns.add(turnFor((step / 1000) * PLAY_FRACTION, WIN_AT, PLAY_FRACTION));
  assert.equal(turns.size, WIN_AT + 1, "every turn from 0 to winAt gets a slice of the scroll");
});

test("lineBarStyle draws a row across the board at that row's offset", () => {
  assert.deepEqual(lineBarStyle(0), {
    top: "calc(0 * calc(var(--cell) + var(--cell-gap)) - 0.375rem)",
    left: "calc(-1 * 0.375rem)",
    width: "calc(100% + 2 * 0.375rem)",
    height: "calc(var(--cell) + 2 * 0.375rem)",
  });
  // Row 3 sits three cell-plus-gap tracks down; nothing else changes.
  assert.equal(lineBarStyle(3).top, "calc(3 * calc(var(--cell) + var(--cell-gap)) - 0.375rem)");
  assert.equal(lineBarStyle(3).width, "calc(100% + 2 * 0.375rem)");
});

test("lineBarStyle draws a column down the board at that column's offset", () => {
  assert.deepEqual(lineBarStyle(5), {
    left: "calc(0 * calc(var(--cell) + var(--cell-gap)) - 0.375rem)",
    top: "calc(-1 * 0.375rem)",
    height: "calc(100% + 2 * 0.375rem)",
    width: "calc(var(--cell) + 2 * 0.375rem)",
  });
  // Column 9 is the fifth column: line index 9 minus the five row indices.
  assert.equal(lineBarStyle(9).left, "calc(4 * calc(var(--cell) + var(--cell-gap)) - 0.375rem)");
  assert.equal(lineBarStyle(9).height, "calc(100% + 2 * 0.375rem)");
});

test("lineBarStyle centres both diagonals and rotates them opposite ways", () => {
  const main = lineBarStyle(10);
  const anti = lineBarStyle(11);
  assert.deepEqual(main, { left: "50%", top: "50%", transform: "translate(-50%, -50%) rotate(45deg)" });
  // Screen coordinates: y grows downward, so the anti diagonal turns the other way.
  assert.deepEqual(anti, { left: "50%", top: "50%", transform: "translate(-50%, -50%) rotate(-45deg)" });
});

test("fillTemplate substitutes every placeholder, and leaves unknown ones alone", () => {
  assert.equal(fillTemplate("Call {n} · number {value}", { n: 7, value: 23 }), "Call 7 · number 23");
  assert.equal(fillTemplate("{lines}/5 lines · {called} of 25", { lines: 0, called: 0 }), "0/5 lines · 0 of 25");
  assert.equal(fillTemplate("{n}번째 콜 · 숫자 {value}", { n: 1, value: 9 }), "1번째 콜 · 숫자 9");
  assert.equal(fillTemplate("nothing to fill", { n: 1 }), "nothing to fill");
  assert.equal(fillTemplate("{missing} stays", { n: 1 }), "{missing} stays");
  assert.equal(fillTemplate("{n} and {n}", { n: 2 }), "2 and 2", "a repeated placeholder is filled every time");
});
