import assert from "node:assert/strict";
import { test } from "node:test";

import { BOARD_SIZE } from "@thebingofi/engine";
import { playChallenge } from "@thebingofi/engine/daily";

import { dictionaries } from "../i18n/index.ts";
import { buildShareCard } from "./dailyShare.ts";

/** 1..25 in row-major order - same fixture the old packages/engine/src/daily/share.test.ts used. */
function identityBoard(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

/** A fixed 1-25 call order - the real one is server-secret and never reaches the client. */
const SEQUENCE = [13, 7, 21, 2, 18, 25, 9, 4, 16, 11, 1, 23, 6, 20, 14, 3, 24, 10, 17, 5, 22, 8, 15, 12, 19];

test("buildShareCard (en) headline has the challenge number and calls-to-bingo", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SEQUENCE);
  const card = buildShareCard(result, dictionaries.en);
  assert.match(card, new RegExp(`#${result.number}\\b`));
  assert.match(card, new RegExp(`${result.callsToBingo} calls\\b`));
});

test("buildShareCard (ko) headline has the challenge number and calls-to-bingo", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SEQUENCE);
  const card = buildShareCard(result, dictionaries.ko);
  assert.match(card, new RegExp(`#${result.number}\\b`));
  assert.match(card, new RegExp(`${result.callsToBingo}번 만에`));
});

test("buildShareCard renders a headline followed by exactly 5 grid rows of 5 cells (en)", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SEQUENCE);
  const lines = buildShareCard(result, dictionaries.en).split("\n");
  assert.equal(lines.length, 6); // 1 headline + 5 grid rows
  for (const row of lines.slice(1)) {
    assert.equal([...row].length, 5);
    assert.match(row, /^(?:\u{1F7E9}|\u{2B1C})+$/u);
  }
});

test("buildShareCard renders a headline followed by exactly 5 grid rows of 5 cells (ko)", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SEQUENCE);
  const lines = buildShareCard(result, dictionaries.ko).split("\n");
  assert.equal(lines.length, 6);
  for (const row of lines.slice(1)) {
    assert.equal([...row].length, 5);
    assert.match(row, /^(?:\u{1F7E9}|\u{2B1C})+$/u);
  }
});

test("buildShareCard's marked-cell count matches markedAtBingo, in every locale", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SEQUENCE);
  for (const dict of [dictionaries.en, dictionaries.ko]) {
    const card = buildShareCard(result, dict);
    const greenCount = (card.match(/\u{1F7E9}/gu) ?? []).length;
    const expected = result.markedAtBingo.filter(Boolean).length;
    assert.equal(greenCount, expected);
    assert.ok(expected > 0);
  }
});

test("buildShareCard never leaks board numbers in the grid, in every locale", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SEQUENCE);
  for (const dict of [dictionaries.en, dictionaries.ko]) {
    const card = buildShareCard(result, dict);
    const [, ...gridRows] = card.split("\n");
    for (const row of gridRows) {
      assert.doesNotMatch(row, /[0-9]/);
    }
  }
});

test("buildShareCard grid rows match a known markedAtBingo pattern exactly", () => {
  // Hand-built rather than playChallenge's real output, so the expected
  // grid is exact and not incidentally tied to the seeded call sequence.
  const result = {
    number: 42,
    callsToBingo: 12,
    markedAtBingo: [
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      true,
    ],
  };
  const [, ...rows] = buildShareCard(result, dictionaries.en).split("\n");
  assert.deepEqual(rows, ["🟩🟩🟩🟩🟩", "⬜⬜⬜⬜⬜", "🟩⬜🟩⬜🟩", "⬜⬜⬜⬜⬜", "🟩🟩🟩🟩🟩"]);
});
