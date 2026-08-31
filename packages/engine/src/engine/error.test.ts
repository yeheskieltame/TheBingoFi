import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError, engineError } from "./error.ts";
import { callNumber, createMatch, type MatchPlayer, type MatchState } from "./match.ts";
import { BOARD_SIZE, type Board } from "./board.ts";

/** 1..25 in row-major order. */
function identityBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

/** 25..1 in row-major order - still a valid, unrelated permutation. */
function reversedBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, (_, i) => BOARD_SIZE - i);
}

/** Plays numbers 1..upTo in ascending order, alternating strictly between
 *  two players starting with the first. Mirrors match.test.ts's helper. */
function playAscending(state: MatchState, upTo: number): MatchState {
  let next = state;
  for (let n = 1; n <= upTo; n++) {
    const callerId = next.players[next.currentTurnIndex]!.id;
    next = callNumber(next, callerId, n);
  }
  return next;
}

test("EngineError carries a stable machine-readable code alongside its message", () => {
  const err = engineError("INVALID_BOARD", "Board must contain exactly 25 numbers, got 3");
  assert.ok(err instanceof Error);
  assert.ok(err instanceof EngineError);
  assert.equal(err.code, "INVALID_BOARD");
  assert.equal(err.name, "EngineError");
  assert.equal(err.message, "Board must contain exactly 25 numbers, got 3");
});

test("callNumber on a finished match throws an EngineError with code MATCH_FINISHED and the existing message", () => {
  const p1: MatchPlayer = { id: "p1", board: identityBoard() };
  const p2: MatchPlayer = { id: "p2", board: reversedBoard() };
  const initial = createMatch([p1, p2]);
  const finished = playAscending(initial, 21);
  assert.equal(finished.status, "finished");

  assert.throws(
    () => callNumber(finished, "p2", 22),
    (err: unknown) =>
      err instanceof EngineError &&
      err.code === "MATCH_FINISHED" &&
      /already finished/.test((err as Error).message),
  );
});
