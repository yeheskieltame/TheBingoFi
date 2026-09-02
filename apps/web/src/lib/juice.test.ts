import assert from "node:assert/strict";
import { test } from "node:test";

import type { MatchView } from "@thebingofi/protocol";

import { diffJuice, type JuiceEvent, type JuiceInputs, newlyCompletedLineIndexes } from "./juice.ts";

/**
 * Identity board (index i holds number i+1), so a cell index is always
 * `value - 1` and the engine's LINES map to easy number sets:
 * row 0 = 1..5 (LINES[0]), column 0 = 1,6,11,16,21 (LINES[5]),
 * column 1 = 2,7,12,17,22 (LINES[6]).
 */
const BOARD = Array.from({ length: 25 }, (_, i) => i + 1);

function match(over: Partial<MatchView> = {}): MatchView {
  return {
    code: "ABCD",
    status: "in_progress",
    calledNumbers: [],
    currentTurnPlayerId: "me",
    board: BOARD,
    players: [
      { playerId: "me", nickname: "Me", connected: true, lineCount: 0, isBot: false },
      { playerId: "foe", nickname: "Foe", connected: true, lineCount: 0, isBot: false },
    ],
    ...over,
  };
}

function inputs(over: Partial<JuiceInputs> = {}): JuiceInputs {
  return { phase: "playing", match: match(), myPlayerId: "me", ...over };
}

function kinds(events: readonly JuiceEvent[]): readonly string[] {
  return events.map((event) => event.kind);
}

function only<K extends JuiceEvent["kind"]>(
  events: readonly JuiceEvent[],
  kind: K,
): readonly Extract<JuiceEvent, { kind: K }>[] {
  return events.filter((event): event is Extract<JuiceEvent, { kind: K }> => event.kind === kind);
}

test("diffJuice: a first snapshot emits only phase_changed (no replay of history)", () => {
  const events = diffJuice(null, inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5, 6, 7] }) }));

  assert.deepEqual(events, [{ kind: "phase_changed", from: null, to: "playing" }]);
});

test("diffJuice: identical snapshots emit nothing", () => {
  const snapshot = inputs({ match: match({ calledNumbers: [1, 2] }) });

  assert.deepEqual(diffJuice(snapshot, snapshot), []);
  assert.deepEqual(diffJuice(snapshot, inputs({ match: match({ calledNumbers: [1, 2] }) })), []);
});

test("diffJuice: a phase change emits exactly one phase_changed", () => {
  const events = diffJuice(inputs({ phase: "draft", match: null }), inputs({ phase: "playing" }));

  assert.deepEqual(events, [{ kind: "phase_changed", from: "draft", to: "playing" }]);
});

test("diffJuice: a grown calledNumbers emits one number_called per new value, in array order", () => {
  const prev = inputs({ match: match({ calledNumbers: [7], currentTurnPlayerId: "me" }) });
  const next = inputs({ match: match({ calledNumbers: [7, 13, 20], currentTurnPlayerId: "foe" }) });

  assert.deepEqual(only(diffJuice(prev, next), "number_called"), [
    { kind: "number_called", value: 13, cellIndex: 12, byMe: true },
    { kind: "number_called", value: 20, cellIndex: 19, byMe: true },
  ]);
});

test("diffJuice: byMe comes from the PREVIOUS snapshot's currentTurnPlayerId (the caller)", () => {
  const prev = inputs({ match: match({ calledNumbers: [], currentTurnPlayerId: "foe" }) });
  const next = inputs({ match: match({ calledNumbers: [4], currentTurnPlayerId: "me" }) });

  assert.deepEqual(only(diffJuice(prev, next), "number_called"), [
    { kind: "number_called", value: 4, cellIndex: 3, byMe: false },
  ]);
});

test("diffJuice: cellIndex is null when the viewer has no board", () => {
  const prev = inputs({ match: match({ board: undefined, calledNumbers: [] }) });
  const next = inputs({ match: match({ board: undefined, calledNumbers: [9] }) });

  assert.deepEqual(only(diffJuice(prev, next), "number_called"), [
    { kind: "number_called", value: 9, cellIndex: null, byMe: true },
  ]);
});

test("diffJuice: a match appearing (mid-match join) replays no calls", () => {
  const prev = inputs({ match: null });
  const next = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5] }) });

  assert.deepEqual(diffJuice(prev, next), []);
});

test("diffJuice: lines 1 -> 3 emits lines_completed with exactly the newly completed lines", () => {
  const prev = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5] }) });
  const next = inputs({
    match: match({ calledNumbers: [1, 2, 3, 4, 5, 6, 11, 16, 21, 7, 12, 17, 22] }),
  });

  assert.deepEqual(only(diffJuice(prev, next), "lines_completed"), [
    { kind: "lines_completed", from: 1, to: 3, lineIndexes: [5, 6] },
  ]);
});

test("diffJuice: line marking counts ghost numbers and daubed cells, like MatchBoard does", () => {
  const prev = inputs({ match: match({ calledNumbers: [1, 2, 3], ghostNumbers: [4], daubedCells: [] }) });
  const next = inputs({ match: match({ calledNumbers: [1, 2, 3], ghostNumbers: [4], daubedCells: [4] }) });

  assert.deepEqual(only(diffJuice(prev, next), "lines_completed"), [
    { kind: "lines_completed", from: 0, to: 1, lineIndexes: [0] },
  ]);
});

test("diffJuice: no lines_completed when the line count is unchanged", () => {
  const prev = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5] }) });
  const next = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5, 24] }) });

  assert.deepEqual(only(diffJuice(prev, next), "lines_completed"), []);
});

test("diffJuice: a changed currentTurnPlayerId emits turn_changed with isMe", () => {
  const mine = diffJuice(
    inputs({ match: match({ currentTurnPlayerId: "foe" }) }),
    inputs({ match: match({ currentTurnPlayerId: "me" }) }),
  );
  assert.deepEqual(only(mine, "turn_changed"), [{ kind: "turn_changed", playerId: "me", isMe: true }]);

  const theirs = diffJuice(
    inputs({ match: match({ currentTurnPlayerId: "me" }) }),
    inputs({ match: match({ currentTurnPlayerId: "foe" }) }),
  );
  assert.deepEqual(only(theirs, "turn_changed"), [{ kind: "turn_changed", playerId: "foe", isMe: false }]);
});

test("diffJuice: a pendingSkill appearing emits skill_pending with byMe/awaitingMe", () => {
  const prev = inputs();
  const next = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });

  assert.deepEqual(only(diffJuice(prev, next), "skill_pending"), [
    { kind: "skill_pending", effectType: "WILD_DAUB", byMe: false, awaitingMe: true },
  ]);
});

test("diffJuice: my own pendingSkill is byMe and never awaitingMe", () => {
  const prev = inputs();
  const next = inputs({
    match: match({ pendingSkill: { playerId: "me", effectType: "DOUBLE_CALL", awaiting: ["foe"] } }),
  });

  assert.deepEqual(only(diffJuice(prev, next), "skill_pending"), [
    { kind: "skill_pending", effectType: "DOUBLE_CALL", byMe: true, awaitingMe: false },
  ]);
});

test("diffJuice: a pendingSkill disappearing emits skill_resolved (nullified unknown from the view)", () => {
  const prev = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });
  const next = inputs();

  assert.deepEqual(only(diffJuice(prev, next), "skill_resolved"), [{ kind: "skill_resolved", nullified: false }]);
});

test("diffJuice: one pendingSkill replaced by another emits resolved then pending", () => {
  const prev = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });
  const next = inputs({
    match: match({ pendingSkill: { playerId: "me", effectType: "GHOST_CALL", awaiting: ["foe"] } }),
  });

  assert.deepEqual(kinds(diffJuice(prev, next)), ["skill_resolved", "skill_pending"]);
});

test("diffJuice: an unchanged pendingSkill emits nothing", () => {
  const pendingSkill = { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } as const;

  assert.deepEqual(
    diffJuice(inputs({ match: match({ pendingSkill }) }), inputs({ match: match({ pendingSkill }) })),
    [],
  );
});

test("diffJuice: a winnerId appearing emits match_won once", () => {
  const prev = inputs();
  const next = inputs({ match: match({ status: "finished", winnerId: "foe", currentTurnPlayerId: undefined }) });
  const events = diffJuice(prev, next);

  assert.deepEqual(only(events, "match_won"), [{ kind: "match_won", winnerId: "foe", isMe: false }]);
  assert.deepEqual(only(diffJuice(next, next), "match_won"), []);
});

test("diffJuice: match_won is isMe when the viewer won", () => {
  const events = diffJuice(inputs(), inputs({ match: match({ status: "finished", winnerId: "me" }) }));

  assert.deepEqual(only(events, "match_won"), [{ kind: "match_won", winnerId: "me", isMe: true }]);
});

test("diffJuice: many changes in one snapshot emit in a stable order", () => {
  const prev = inputs({
    phase: "playing",
    match: match({
      calledNumbers: [1, 2, 3],
      currentTurnPlayerId: "me",
      pendingSkill: { playerId: "me", effectType: "DOUBLE_CALL", awaiting: ["foe"] },
    }),
  });
  // A Double Call lands two numbers, completes row 0, ends the match and
  // hands the turn over - every event kind at once.
  const next = inputs({
    phase: "finished",
    match: match({
      status: "finished",
      calledNumbers: [1, 2, 3, 4, 5],
      currentTurnPlayerId: "foe",
      winnerId: "me",
    }),
  });

  assert.deepEqual(kinds(diffJuice(prev, next)), [
    "phase_changed",
    "number_called",
    "number_called",
    "lines_completed",
    "turn_changed",
    "skill_resolved",
    "match_won",
  ]);
});

test("newlyCompletedLineIndexes: returns only the additions, in engine LINES order", () => {
  const marks = (indexes: readonly number[]) => Array.from({ length: 25 }, (_, i) => indexes.includes(i));
  const row0 = [0, 1, 2, 3, 4];
  const col0 = [0, 5, 10, 15, 20];
  const col1 = [1, 6, 11, 16, 21];

  assert.deepEqual(newlyCompletedLineIndexes(marks(row0), marks([...row0, ...col0, ...col1])), [5, 6]);
  assert.deepEqual(newlyCompletedLineIndexes(marks(row0), marks(row0)), []);
  assert.deepEqual(newlyCompletedLineIndexes([], marks(row0)), [0]);
});
