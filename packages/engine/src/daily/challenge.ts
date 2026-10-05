/**
 * Daily Challenge engine (docs/social-growth.mdx): one solo puzzle a day, identical
 * for every player worldwide, scored by how quickly a drafted board completes 5 lines ("BINGO").
 *
 * The day's call order is an INPUT here, never derived: the server generates it from a
 * secret salt (apps/server/src/api/dailySequence.ts), so no client can compute it offline.
 * Pure functions only, no I/O.
 */

import { type Board, validateBoard } from "../engine/board.ts";
import { engineError } from "../engine/error.ts";
import { countCompletedLines } from "../engine/lines.ts";
import { LINES_TO_WIN } from "../engine/match.ts";

/**
 * First day TheBingoFi's daily challenge exists. challengeNumber(LAUNCH_DATE)
 * === 1; every subsequent calendar day increments by 1.
 */
export const LAUNCH_DATE = "2026-08-01";

// --- challenge numbering -----------------------------------------------

const MS_PER_DAY = 86_400_000;

/**
 * Day count since LAUNCH_DATE (UTC), 1-based - LAUNCH_DATE itself is #1,
 * each following calendar day is +1. `dateISO` is expected as a plain
 * "YYYY-MM-DD" date (no time component). Dates before launch legitimately
 * return <= 0; callers don't need to special-case that (see task spec).
 */
export function challengeNumber(dateISO: string): number {
  const launch = Date.parse(`${LAUNCH_DATE}T00:00:00Z`);
  const date = Date.parse(`${dateISO}T00:00:00Z`);
  return Math.round((date - launch) / MS_PER_DAY) + 1;
}

// --- solo simulation -----------------------------------------------------

export interface ChallengeResult {
  readonly number: number;
  /**
   * 1-based index of the call that completed the 5th line. Always <= 25:
   * the sequence is a full 1-25 permutation and a valid board contains
   * every number 1-25, so all 12 lines are complete by call 25 at the latest.
   */
  readonly callsToBingo: number;
  readonly score: number;
  /**
   * Which of the 25 board cells (row-major, same indexing as Board) were
   * marked by the time BINGO was reached - the share card's grid, without
   * ever exposing the board's actual numbers.
   */
  readonly markedAtBingo: readonly boolean[];
}

/**
 * Score formula - placeholder pending a design decision ("Daily
 * challenge: score by the minimum number of calls, by a timer, or a
 * combination?"). For now: fewer calls to BINGO scores higher, linear in
 * callsToBingo. Revisit once there's real playtest data.
 */
function scoreFor(callsToBingo: number): number {
  return (26 - callsToBingo) * 100;
}

/**
 * Simulates a solo run of the day's challenge against `board`: marks
 * `sequence` one number at a time and stops the instant 5 lines are
 * complete. Throws INVALID_BOARD for a bad board; a sequence that isn't a
 * 1-25 permutation is a caller bug (INTERNAL).
 */
export function playChallenge(board: Board, dateISO: string, sequence: readonly number[]): ChallengeResult {
  const validation = validateBoard(board);
  if (!validation.valid) {
    throw engineError("INVALID_BOARD", `Invalid board for daily challenge: ${validation.error}`);
  }
  // A call sequence has exactly a board's shape: every number 1-25 once.
  if (!validateBoard(sequence).valid) {
    throw engineError("INTERNAL", "Daily call sequence must be a permutation of 1-25");
  }

  const calledSet = new Set<number>();
  let callsToBingo = 0;

  for (const called of sequence) {
    calledSet.add(called);
    callsToBingo += 1;
    if (countCompletedLines(board, calledSet) >= LINES_TO_WIN) break;
  }

  return {
    number: challengeNumber(dateISO),
    callsToBingo,
    score: scoreFor(callsToBingo),
    markedAtBingo: board.map((n) => calledSet.has(n)),
  };
}
