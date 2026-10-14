import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_SIZE } from "../engine/board.ts";
import { EngineError } from "../engine/error.ts";
import { countCompletedLines, LINES } from "../engine/lines.ts";
import { LINES_TO_WIN } from "../engine/match.ts";
import { LAUNCH_DATE, challengeNumber, challengeScore, playChallenge } from "./challenge.ts";

/** 1..25 in row-major order, as a plain mutable array (some tests mutate a copy). */
function identityBoard(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

/** A fixed hand-shuffled 1-25 permutation (the real one is server-generated, see apps/server dailySequence.ts). */
const SHUFFLED = [13, 7, 21, 2, 18, 25, 9, 4, 16, 11, 1, 23, 6, 20, 14, 3, 24, 10, 17, 5, 22, 8, 15, 12, 19];

// --- challengeNumber ---------------------------------------------------

test("challengeNumber: LAUNCH_DATE is challenge #1", () => {
  assert.equal(challengeNumber(LAUNCH_DATE), 1);
});

test("challengeNumber increases by 1 per calendar day after launch", () => {
  assert.equal(challengeNumber("2026-08-02"), 2);
  assert.equal(challengeNumber("2026-08-03"), 3);
  assert.equal(challengeNumber("2026-09-01"), 32); // 31 days after 2026-08-01
});

test("challengeNumber before LAUNCH_DATE is <= 0, unhandled specially", () => {
  assert.ok(challengeNumber("2026-07-31") <= 0);
  assert.equal(challengeNumber("2026-07-31"), 0);
});

// --- playChallenge -------------------------------------------------------

test("playChallenge: calling 1..25 in order on the identity board reaches BINGO at call 21", () => {
  // Calls 1-20 complete rows 0-3 (4 lines); 21 completes column 0 AND the anti-diagonal.
  const result = playChallenge(identityBoard(), "2026-08-01", identityBoard());
  assert.equal(result.number, 1);
  assert.equal(result.callsToBingo, 21);
  assert.equal(result.score, 500);
  assert.deepEqual(
    result.markedAtBingo,
    identityBoard().map((n) => n <= 21),
  );
});

test("playChallenge matches an independently computed callsToBingo for a shuffled sequence", () => {
  const board = identityBoard();
  const called = new Set<number>();
  let expected = 0;
  for (const n of SHUFFLED) {
    called.add(n);
    expected += 1;
    if (countCompletedLines(board, called) >= LINES_TO_WIN) break;
  }

  const result = playChallenge(board, "2026-08-05", SHUFFLED);
  assert.equal(result.callsToBingo, expected);
  assert.ok(result.callsToBingo <= BOARD_SIZE);
  assert.equal(result.score, (26 - expected) * 100);
  assert.equal(result.number, 5);
});

test("playChallenge markedAtBingo is only the cells of the lines complete at BINGO", () => {
  const board = [...identityBoard()].reverse();
  const result = playChallenge(board, "2026-08-01", SHUFFLED);
  const calledUpToBingo = new Set(SHUFFLED.slice(0, result.callsToBingo));
  const complete = LINES.filter((line) => line.every((i) => calledUpToBingo.has(board[i]!)));
  assert.ok(complete.length >= LINES_TO_WIN);
  assert.deepEqual(
    result.markedAtBingo,
    board.map((_, i) => complete.some((line) => line.includes(i))),
  );
  // Called cells off those lines would tell a prober which numbers come late; they stay unmarked.
  const calledOffLine = board.filter((n, i) => calledUpToBingo.has(n) && !result.markedAtBingo[i]);
  assert.ok(calledOffLine.length > 0, "precondition: this fixture calls numbers off the complete lines");
});

test("challengeScore: fewer calls score higher", () => {
  assert.equal(challengeScore(16), 1000);
  assert.equal(challengeScore(25), 100);
});

test("playChallenge is deterministic for the same board and sequence", () => {
  assert.deepEqual(
    playChallenge(identityBoard(), "2026-08-01", SHUFFLED),
    playChallenge(identityBoard(), "2026-08-01", SHUFFLED),
  );
});

test("playChallenge never exposes the call order in its result", () => {
  const result = playChallenge(identityBoard(), "2026-08-01", SHUFFLED);
  assert.deepEqual(Object.keys(result).sort(), ["callsToBingo", "markedAtBingo", "number", "score"]);
});

test("playChallenge throws INVALID_BOARD on an invalid board", () => {
  const badBoard = identityBoard();
  badBoard[1] = badBoard[0]!; // duplicate -> invalid
  assert.throws(
    () => playChallenge(badBoard, "2026-08-01", SHUFFLED),
    (err: unknown) => err instanceof EngineError && err.code === "INVALID_BOARD",
  );
});

test("playChallenge rejects a sequence that isn't a 1-25 permutation", () => {
  const duplicate = [...SHUFFLED];
  duplicate[0] = duplicate[1]!;
  for (const bad of [duplicate, SHUFFLED.slice(0, 24), []]) {
    assert.throws(
      () => playChallenge(identityBoard(), "2026-08-01", bad),
      (err: unknown) => err instanceof EngineError && err.code === "INTERNAL",
    );
  }
});
