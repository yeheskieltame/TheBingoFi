import { test } from "node:test";
import assert from "node:assert/strict";
import { type Board, BOARD_SIZE } from "./board.ts";
import { forfeitPlayer } from "./forfeit.ts";
import { callNumber, createMatch, type MatchState } from "./match.ts";
import { NULLIFY, useSkill, WILD_DAUB } from "./skills.ts";

const board = (): Board => Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);

function threePlayers(): MatchState {
  return createMatch([
    { id: "a", board: board() },
    { id: "b", board: board() },
    { id: "c", board: board() },
  ]);
}

test("forfeit with two players left: the other player wins", () => {
  const state = createMatch([
    { id: "a", board: board() },
    { id: "b", board: board() },
  ]);
  const next = forfeitPlayer(state, "a");
  assert.equal(next.status, "finished");
  assert.equal(next.winnerId, "b");
  assert.equal(next.players[0]!.forfeited, true);
});

test("forfeit of the current player passes the turn to the next active player", () => {
  const next = forfeitPlayer(threePlayers(), "a");
  assert.equal(next.status, "in_progress");
  assert.equal(next.currentTurnIndex, 1);
});

test("turn order skips a forfeited player", () => {
  let state = forfeitPlayer(threePlayers(), "b");
  state = callNumber(state, "a", 1);
  assert.equal(state.players[state.currentTurnIndex]!.id, "c");
  state = callNumber(state, "c", 2);
  assert.equal(state.players[state.currentTurnIndex]!.id, "a");
});

test("a forfeited player can't win even with five lines", () => {
  // Everyone shares the same board, so the five lines land on all of them at once.
  let state = forfeitPlayer(threePlayers(), "c");
  for (let n = 1; n <= 25 && state.status === "in_progress"; n++) {
    state = callNumber(state, state.players[state.currentTurnIndex]!.id, n);
  }
  assert.equal(state.status, "finished");
  assert.notEqual(state.winnerId, "c");
});

test("forfeiting while awaiting a Nullify decision passes, which resolves the skill", () => {
  const state = createMatch(
    [
      { id: "a", board: board() },
      { id: "b", board: board() },
      { id: "c", board: board() },
    ],
    { loadouts: { a: [{ effectType: WILD_DAUB, chargesLeft: 1 }], b: [{ effectType: NULLIFY, chargesLeft: 1 }] } },
  );
  const pending = useSkill(state, "a", WILD_DAUB, { cellIndex: 0 });
  assert.deepEqual(pending.pendingSkill?.awaiting, ["b"]);
  const next = forfeitPlayer(pending, "b");
  assert.equal(next.pendingSkill, undefined);
  assert.deepEqual(next.players[0]!.daubedCells, [0]);
});

test("forfeiting the skill's user drops the pending skill", () => {
  const state = createMatch(
    [
      { id: "a", board: board() },
      { id: "b", board: board() },
      { id: "c", board: board() },
    ],
    { loadouts: { a: [{ effectType: WILD_DAUB, chargesLeft: 1 }], b: [{ effectType: NULLIFY, chargesLeft: 1 }] } },
  );
  const next = forfeitPlayer(useSkill(state, "a", WILD_DAUB, { cellIndex: 0 }), "a");
  assert.equal(next.pendingSkill, undefined);
  assert.deepEqual(next.players[0]!.daubedCells, []);
  assert.equal(next.players[next.currentTurnIndex]!.id, "b");
});

test("a forfeited player is never asked to Nullify", () => {
  const state = createMatch(
    [
      { id: "a", board: board() },
      { id: "b", board: board() },
      { id: "c", board: board() },
    ],
    {
      loadouts: {
        a: [{ effectType: WILD_DAUB, chargesLeft: 1 }],
        b: [{ effectType: NULLIFY, chargesLeft: 1 }],
        c: [{ effectType: NULLIFY, chargesLeft: 1 }],
      },
    },
  );
  const next = useSkill(forfeitPlayer(state, "c"), "a", WILD_DAUB, { cellIndex: 0 });
  assert.deepEqual(next.pendingSkill?.awaiting, ["b"]);
});

test("createMatch honours firstTurnIndex and rejects one out of range", () => {
  const players = [
    { id: "a", board: board() },
    { id: "b", board: board() },
  ];
  assert.equal(createMatch(players, { firstTurnIndex: 1 }).currentTurnIndex, 1);
  assert.throws(() => createMatch(players, { firstTurnIndex: 2 }));
});
