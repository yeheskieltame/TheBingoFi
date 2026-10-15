import { test } from "node:test";
import assert from "node:assert/strict";
import { type Board, BOARD_SIZE } from "./board.ts";
import { EngineError } from "./error.ts";
import { countCompletedLinesForPlayer, markedCellsFor } from "./lines.ts";
import {
  callNumber,
  createMatch,
  lockedNumbers,
  type MatchPlayer,
  reservedNumbersFor,
  type MatchState,
  type SkillInstance,
} from "./match.ts";
import {
  canUseSkill,
  CELL_SWAP,
  DOUBLE_CALL,
  GHOST_CALL,
  NULLIFY,
  respondToSkill,
  skillNumber,
  useSkill,
  WILD_DAUB,
} from "./skills.ts";

/** 1..25 in row-major order. */
function identityBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

/**
 * A board where 21-25 sit on the main diagonal (indices 0,6,12,18,24).
 * Every one of the 12 lines (5 rows, 5 cols, both diagonals) passes
 * through exactly one main-diagonal index (the two diagonals share index
 * 12), so every line contains at least one of {21..25}. As long as a test
 * only ever calls numbers 1-20, a board built this way can never complete
 * a line - handy as a "safe" opponent board so tests that drive many
 * low-numbered calls don't have to reason about the opponent accidentally
 * completing lines (or winning) as a side effect.
 */
function safeOpponentBoard(): Board {
  const board = new Array<number>(BOARD_SIZE);
  const diagIndices = [0, 6, 12, 18, 24];
  const diagValues = [21, 22, 23, 24, 25];
  diagIndices.forEach((idx, i) => {
    board[idx] = diagValues[i]!;
  });
  let filler = 1;
  for (let i = 0; i < BOARD_SIZE; i++) {
    if (!diagIndices.includes(i)) board[i] = filler++;
  }
  return board;
}

function skill(effectType: string, chargesLeft = 1): SkillInstance {
  return { effectType, chargesLeft };
}

/** Builds a match via createMatch, routing each player's optional
 *  `loadout` through opts.loadouts (the only sanctioned way to seed a
 *  starting loadout - see match.ts's createMatch). */
function makeMatch(players: readonly { id: string; board: Board; loadout?: readonly SkillInstance[] }[]): MatchState {
  const loadouts: Record<string, readonly SkillInstance[]> = {};
  for (const p of players) {
    if (p.loadout) loadouts[p.id] = p.loadout;
  }
  return createMatch(
    players.map((p) => ({ id: p.id, board: p.board })),
    { loadouts },
  );
}

/** Calls `numbers` in order, each time letting whoever currently holds the
 *  turn make the call (rather than hard-coding which player calls which
 *  number) - works regardless of arming (Double/Ghost) changing whose turn
 *  it is next. */
function callSequence(state: MatchState, numbers: readonly number[]): MatchState {
  let next = state;
  for (const n of numbers) {
    const callerId = next.players[next.currentTurnIndex]!.id;
    next = callNumber(next, callerId, n);
  }
  return next;
}

function playerIn(state: MatchState, id: string): MatchPlayer {
  const player = state.players.find((p) => p.id === id);
  if (!player) throw new Error(`test setup error: no player ${id}`);
  return player;
}

/** Leaves p1 (identityBoard) on 4 lines with 7 finishing a 5th, p2 (safeOpponentBoard) far behind, p1 to move. */
const DAUB_WIN_CALLS = [1, 2, 5, 6, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 20, 21, 22, 23, 24, 25];

// -- createMatch / baseline defaults ----------------------------------

test("createMatch defaults every player's skill state to empty/false when no loadouts are given", () => {
  const state = createMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.equal(state.pendingSkill, undefined);
  for (const player of state.players) {
    assert.deepEqual(player.loadout, []);
    assert.deepEqual(player.daubedCells, []);
    assert.deepEqual(player.ghostNumbers, []);
  }
});

test("createMatch(players, opts) seeds each player's loadout from opts.loadouts by id", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB), skill(NULLIFY)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.deepEqual(playerIn(state, "p1").loadout, [skill(WILD_DAUB), skill(NULLIFY)]);
  assert.deepEqual(playerIn(state, "p2").loadout, []);
});

// -- useSkill: generic validation --------------------------------------

test("useSkill rejects a skill use from the player who is not on turn", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(WILD_DAUB)] },
  ]);
  assert.throws(() => useSkill(state, "p2", WILD_DAUB, {}), /not p2's turn/);
});

test("useSkill rejects an unknown player id", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.throws(() => useSkill(state, "ghost", WILD_DAUB, {}), /unknown player/i);
});

test("useSkill rejects once the match has finished", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  state = callSequence(state, DAUB_WIN_CALLS);
  state = useSkill(state, "p1", WILD_DAUB, {}); // wins (see the WILD_DAUB win test below)
  assert.equal(state.status, "finished");
  assert.throws(() => useSkill(state, "p1", WILD_DAUB, {}), /already finished/);
});

test("useSkill rejects a player without an available charge for that effectType", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard() }, // no loadout at all - casual
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.throws(() => useSkill(state, "p1", WILD_DAUB, {}), /no available charge/);
  assert.throws(
    () => useSkill(state, "p1", WILD_DAUB, {}),
    (err: unknown) => err instanceof EngineError && err.code === "SKILL_NOT_AVAILABLE",
  );
});

test("useSkill rejects a skill the player holds but with 0 charges left", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB, 0)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.throws(() => useSkill(state, "p1", WILD_DAUB, {}), /no available charge/);
});

test("useSkill consumes the charge immediately - a second use of the same skill fails even after the effect resolved", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB, 1)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  state = useSkill(state, "p1", WILD_DAUB, {});
  assert.equal(playerIn(state, "p1").loadout![0]!.chargesLeft, 0);
  state = callNumber(state, "p1", 10);
  state = callNumber(state, "p2", 11);
  assert.throws(() => useSkill(state, "p1", WILD_DAUB, {}), /no available charge/);
});

test("both cards can be played in the same turn, and the turn stays with the caster", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB), skill(CELL_SWAP)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  const afterBoth = useSkill(useSkill(state, "p1", WILD_DAUB, {}), "p1", CELL_SWAP, { cellIndex: 1 });
  assert.deepEqual(playerIn(afterBoth, "p1").daubedCells, [6]);
  assert.equal(playerIn(afterBoth, "p1").board[1], 12);
  assert.equal(afterBoth.currentTurnIndex, 0);
});

test("useSkill rejects NULLIFY - it can only be used to respond to a pending skill", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(NULLIFY)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.throws(() => useSkill(state, "p1", NULLIFY, {}), /NULLIFY cannot be used via useSkill/);
});

test("useSkill rejects an unknown effectType", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill("TELEPORT")] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.throws(() => useSkill(state, "p1", "TELEPORT", {}), /Unknown skill effectType/);
});

test("useSkill and callNumber are both rejected while a skill is pending a Nullify decision", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB), skill(CELL_SWAP)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
  ]);
  const pending = useSkill(state, "p1", WILD_DAUB, {});
  assert.deepEqual(pending.pendingSkill?.awaiting, ["p2"]);
  assert.throws(() => callNumber(pending, "p1", 1), /pending a Nullify decision/);
  assert.throws(() => useSkill(pending, "p1", CELL_SWAP, { cellIndex: 1 }), /already pending/);
  assert.throws(
    () => useSkill(pending, "p1", CELL_SWAP, { cellIndex: 1 }),
    (err: unknown) => err instanceof EngineError && err.code === "SKILL_PENDING",
  );
});

// -- the card numbers (Wild Daub 7, Double Call 22, Cell Swap 12, Ghost Call 13, Nullify 25) --

/** identityBoard index of `n`. */
const at = (n: number) => n - 1;

test("every skill acts on its card number by default, and a SkillInstance can carry its own", () => {
  assert.equal(skillNumber(skill(WILD_DAUB)), 7);
  assert.equal(skillNumber(skill(DOUBLE_CALL)), 22);
  assert.equal(skillNumber(skill(CELL_SWAP)), 12);
  assert.equal(skillNumber(skill(GHOST_CALL)), 13);
  assert.equal(skillNumber(skill(NULLIFY)), 25);
  assert.equal(skillNumber({ effectType: WILD_DAUB, chargesLeft: 1, number: 3 }), 3);
});

test("a client-sent number is ignored: the caster's own card number wins", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  const next = useSkill(state, "p1", WILD_DAUB, { number: 1 });
  assert.deepEqual(playerIn(next, "p1").daubedCells, [at(7)]);
});

// -- WILD_DAUB -----------------------------------------------------------

test("WILD_DAUB marks 7 on the caster's board only; the turn stays with them", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: identityBoard() },
  ]);
  const next = useSkill(state, "p1", WILD_DAUB, {});
  assert.deepEqual(playerIn(next, "p1").daubedCells, [at(7)]);
  assert.deepEqual(playerIn(next, "p2").daubedCells, []);
  assert.deepEqual(next.calledNumbers, [], "7 is still callable for everyone");
  assert.equal(next.currentTurnIndex, 0);
  assert.equal(callNumber(next, "p1", 7).calledNumbers.at(-1), 7);
});

test("WILD_DAUB is rejected (charge kept) once 7 is already marked", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  state = callSequence(state, [7, 1]);
  assert.equal(canUseSkill(state, "p1", WILD_DAUB, 7), false);
  assert.throws(
    () => useSkill(state, "p1", WILD_DAUB, {}),
    (err: unknown) => err instanceof EngineError && err.code === "SKILL_INVALID_TARGET",
  );
  assert.equal(playerIn(state, "p1").loadout![0]!.chargesLeft, 1);
});

test("WILD_DAUB completes the 5th line and wins immediately, without a call", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  state = callSequence(state, DAUB_WIN_CALLS); // p1 sits on 4 lines, 7 finishes the 5th
  const p1 = playerIn(state, "p1");
  assert.equal(countCompletedLinesForPlayer(p1.board, new Set(state.calledNumbers), new Set(), []), 4);
  assert.equal(state.players[state.currentTurnIndex]!.id, "p1");
  state = useSkill(state, "p1", WILD_DAUB, {});
  assert.equal(state.status, "finished");
  assert.equal(state.winnerId, "p1");
});

// -- DOUBLE_CALL ---------------------------------------------------------

test("DOUBLE_CALL calls 22 for every board, then the caster still makes their normal call", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(DOUBLE_CALL)] },
    { id: "p2", board: identityBoard() },
  ]);
  state = useSkill(state, "p1", DOUBLE_CALL, {});
  assert.deepEqual(state.calledNumbers, [22]);
  assert.equal(state.currentTurnIndex, 0, "still p1's turn");
  state = callNumber(state, "p1", 1);
  assert.deepEqual(state.calledNumbers, [22, 1]);
  assert.equal(state.currentTurnIndex, 1);
});

test("DOUBLE_CALL is rejected once 22 has been called", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(DOUBLE_CALL)] },
    { id: "p2", board: identityBoard() },
  ]);
  state = callSequence(state, [22, 1]);
  assert.throws(() => useSkill(state, "p1", DOUBLE_CALL, {}), /already been called/);
});

// -- GHOST_CALL ----------------------------------------------------------

test("GHOST_CALL marks 13 for the caster only and locks it: nobody can call 13 afterwards", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(GHOST_CALL)] },
    { id: "p2", board: identityBoard() },
  ]);
  state = useSkill(state, "p1", GHOST_CALL, {});
  assert.deepEqual(playerIn(state, "p1").ghostNumbers, [13]);
  assert.deepEqual(state.calledNumbers, [], "13 never reaches the shared list");
  assert.deepEqual(lockedNumbers(state), [13]);
  assert.equal(state.currentTurnIndex, 0, "still p1's turn");
  assert.throws(() => callNumber(state, "p1", 13), /Ghost Call/);
  state = callNumber(state, "p1", 1);
  assert.throws(() => callNumber(state, "p2", 13), /Ghost Call/);
  const p2 = playerIn(state, "p2");
  assert.equal(markedCellsFor(p2.board, new Set(state.calledNumbers), new Set(p2.ghostNumbers), [])[at(13)], false);
});

test("GHOST_CALL is rejected once 13 has been called", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(GHOST_CALL)] },
    { id: "p2", board: identityBoard() },
  ]);
  state = callSequence(state, [13, 1]);
  assert.throws(() => useSkill(state, "p1", GHOST_CALL, {}), /already been called/);
});

// -- CELL_SWAP -----------------------------------------------------------

test("CELL_SWAP moves 12 to the chosen cell (the two numbers trade places) and resolves without a Nullify window", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(CELL_SWAP)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
  ]);
  const next = useSkill(state, "p1", CELL_SWAP, { cellIndex: 0 });
  assert.equal(next.pendingSkill, undefined);
  const board = playerIn(next, "p1").board;
  assert.equal(board[0], 12);
  assert.equal(board[at(12)], 1);
});

test("CELL_SWAP rejects a missing/out-of-range cell or the cell 12 already sits on", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(CELL_SWAP)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  for (const cellIndex of [undefined, -1, 25, 1.5, at(12)]) {
    assert.throws(() => useSkill(state, "p1", CELL_SWAP, { cellIndex }), /CELL_SWAP|already at/);
  }
});

test("CELL_SWAP: moving an already-called 12 into a line's gap completes that line", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(CELL_SWAP)] },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  state = callSequence(state, [1, 2, 4, 5, 12, 6]); // top row waits on 3; 12 is called
  const lines = (s: MatchState) =>
    countCompletedLinesForPlayer(playerIn(s, "p1").board, new Set(s.calledNumbers), new Set(), []);
  assert.equal(lines(state), 0);
  state = useSkill(state, "p1", CELL_SWAP, { cellIndex: 2 });
  assert.equal(lines(state), 1);
});

// -- NULLIFY / pendingSkill flow -----------------------------------------

test("a nullifiable skill with no NULLIFY-capable opponent resolves immediately (no pendingSkill)", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard() }, // no NULLIFY
  ]);
  const next = useSkill(state, "p1", WILD_DAUB, {});
  assert.equal(next.pendingSkill, undefined);
  assert.deepEqual(playerIn(next, "p1").daubedCells, [6]);
});

test("a nullifiable skill only lists opponents who actually hold an available NULLIFY charge", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
    { id: "p3", board: safeOpponentBoard(), loadout: [skill(NULLIFY, 0)] }, // no charge left
    { id: "p4", board: safeOpponentBoard() }, // no NULLIFY at all
  ]);
  const next = useSkill(state, "p1", WILD_DAUB, {});
  assert.deepEqual(next.pendingSkill?.awaiting, ["p2"]);
});

test("Nullify cancels a pending WILD_DAUB: no daub applied, both sides' charges are consumed, effect never resolves", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
  ]);
  state = useSkill(state, "p1", WILD_DAUB, {});
  assert.deepEqual(state.pendingSkill?.awaiting, ["p2"]);
  assert.equal(playerIn(state, "p1").loadout![0]!.chargesLeft, 0, "caster's charge is already spent");

  state = respondToSkill(state, "p2", true);

  assert.equal(state.pendingSkill, undefined);
  assert.deepEqual(playerIn(state, "p1").daubedCells, [], "the daub never applied");
  assert.equal(playerIn(state, "p1").loadout![0]!.chargesLeft, 0, "Nullify does not refund the caster's charge");
  assert.equal(playerIn(state, "p2").loadout![0]!.chargesLeft, 0, "the responder's own NULLIFY charge is consumed");
});

test("passing (not Nullifying) resolves the skill once every awaiting opponent has responded", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
    { id: "p3", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
  ]);
  state = useSkill(state, "p1", WILD_DAUB, {});
  assert.deepEqual([...state.pendingSkill!.awaiting].sort(), ["p2", "p3"]);

  state = respondToSkill(state, "p2", false);
  assert.deepEqual(state.pendingSkill?.awaiting, ["p3"]);
  assert.deepEqual(playerIn(state, "p1").daubedCells, [], "not resolved yet - p3 still hasn't answered");

  state = respondToSkill(state, "p3", false);
  assert.equal(state.pendingSkill, undefined);
  assert.deepEqual(playerIn(state, "p1").daubedCells, [6], "resolved once everyone passed");
});

test("two NULLIFY-capable opponents: one Nullifying is enough, the second can no longer respond", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
    { id: "p3", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
  ]);
  state = useSkill(state, "p1", WILD_DAUB, {});
  state = respondToSkill(state, "p2", true);

  assert.equal(state.pendingSkill, undefined);
  assert.deepEqual(playerIn(state, "p1").daubedCells, []);
  assert.throws(() => respondToSkill(state, "p3", false), /no skill is pending/i);
  assert.equal(playerIn(state, "p3").loadout![0]!.chargesLeft, 1, "p3 never got to spend their charge");
});

test("respondToSkill rejects when nothing is pending", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
  ]);
  assert.throws(() => respondToSkill(state, "p2", false), /no skill is pending/i);
  assert.throws(
    () => respondToSkill(state, "p2", false),
    (err: unknown) => err instanceof EngineError && err.code === "NOT_AWAITING_RESPONSE",
  );
});

test("respondToSkill rejects a player who is not in the pending skill's awaiting list", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(NULLIFY)] },
    { id: "p3", board: safeOpponentBoard() }, // no NULLIFY - never entered awaiting
  ]);
  const pending = useSkill(state, "p1", WILD_DAUB, {});
  assert.throws(() => respondToSkill(pending, "p3", false), /not awaiting/);
  assert.throws(() => respondToSkill(pending, "p1", false), /not awaiting/, "the caster itself never awaits");
});

test("NULLIFY cancels the skill and marks 25 on the responder's board", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(DOUBLE_CALL)] },
    { id: "p2", board: identityBoard(), loadout: [skill(NULLIFY)] },
  ]);
  state = useSkill(state, "p1", DOUBLE_CALL, {});
  state = respondToSkill(state, "p2", true);
  assert.deepEqual(state.calledNumbers, [], "22 was never called");
  assert.deepEqual(playerIn(state, "p2").daubedCells, [at(25)]);
  state = callNumber(state, "p1", 1);
  assert.equal(state.currentTurnIndex, 1, "a single, ordinary call ends the turn");
});

test("NULLIFY can win on the spot when 25 completes the responder's 5th line", () => {
  let state = makeMatch([
    { id: "p1", board: safeOpponentBoard(), loadout: [skill(WILD_DAUB)] },
    { id: "p2", board: identityBoard(), loadout: [skill(NULLIFY)] },
  ]);
  // p2 (identity) sits on 4 lines with 25 finishing a 5th; p1 (safe) is far behind and on turn.
  state = callSequence(state, [1, 4, 5, 6, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24]);
  assert.equal(state.status, "in_progress");
  assert.equal(state.players[state.currentTurnIndex]!.id, "p1");
  state = useSkill(state, "p1", WILD_DAUB, {});
  state = respondToSkill(state, "p2", true);
  assert.equal(state.status, "finished");
  assert.equal(state.winnerId, "p2");
});

// -- casual / no-skills parity -------------------------------------------

test("a player with an empty loadout (casual mode) cannot use any skill", () => {
  const state = createMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: safeOpponentBoard() },
  ]);
  assert.throws(() => useSkill(state, "p1", WILD_DAUB, {}), /no available charge/);
  assert.throws(() => useSkill(state, "p1", DOUBLE_CALL, {}), /no available charge/);
  assert.throws(() => useSkill(state, "p1", GHOST_CALL, {}), /no available charge/);
  assert.throws(() => useSkill(state, "p1", CELL_SWAP, { cellIndex: 0 }), /no available charge/);
});

test("with no skills used, callNumber behaves exactly as the pre-skill-system engine did", () => {
  let state = createMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: identityBoard() },
  ]);
  state = callNumber(state, "p1", 1);
  assert.equal(state.currentTurnIndex, 1);
  assert.equal(state.pendingSkill, undefined);
});

test("an unplayed card's number is its holder's: opponents can't call it until the card is played", () => {
  let state = makeMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(GHOST_CALL)] },
  ]);
  assert.deepEqual(reservedNumbersFor(state, "p1"), [13]);
  assert.deepEqual(reservedNumbersFor(state, "p2"), []);
  assert.throws(
    () => callNumber(state, "p1", 13),
    (err: unknown) => err instanceof EngineError && err.code === "NUMBER_RESERVED",
  );
  state = callNumber(state, "p1", 1);
  state = useSkill(state, "p2", GHOST_CALL, {});
  assert.deepEqual(reservedNumbersFor(state, "p1"), [], "a played card frees nothing: 13 is now Ghost-locked instead");
});

test("a Nullify card reserves nothing: it can only answer a rival's skill, so it could lock its number all match", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(WILD_DAUB), skill(NULLIFY)] },
  ]);
  assert.deepEqual(reservedNumbersFor(state, "p1"), [7], "Wild Daub's 7 is held back, Nullify's 25 is not");
  assert.equal(callNumber(state, "p1", 25).calledNumbers.at(-1), 25);
});

test("a number on the caller's own card is never reserved from them, even when a rival holds the same card", () => {
  const state = makeMatch([
    { id: "p1", board: identityBoard(), loadout: [skill(DOUBLE_CALL)] },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(DOUBLE_CALL)] },
  ]);
  assert.deepEqual(reservedNumbersFor(state, "p1"), []);
  assert.deepEqual(reservedNumbersFor(state, "p2"), []);
  assert.equal(callNumber(state, "p1", 22).calledNumbers.at(-1), 22);
});

test("reservations lift when they would leave nothing to call", () => {
  const start = makeMatch([
    { id: "p1", board: identityBoard() },
    { id: "p2", board: safeOpponentBoard(), loadout: [skill(WILD_DAUB)] },
  ]);
  const state = { ...start, calledNumbers: identityBoard().filter((n) => n !== 7 && n !== 8) };
  assert.deepEqual(reservedNumbersFor(state, "p1"), [7], "8 is still free");
  const onlySeven = { ...start, calledNumbers: identityBoard().filter((n) => n !== 7) };
  assert.deepEqual(reservedNumbersFor(onlySeven, "p1"), []);
});
