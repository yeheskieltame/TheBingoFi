import assert from "node:assert/strict";
import { test } from "node:test";

import type { MatchView, SkillResolvedPayload } from "@thebingofi/protocol";

import { diffJuice, type JuiceEvent, type JuiceInputs, newlyCompletedLineIndexes } from "./juice.ts";

/**
 * Identity board (index i holds number i+1), so a cell index is always
 * `value - 1` and the engine's LINES map to easy number sets:
 * row 0 = 1..5 (LINES[0]), column 0 = 1,6,11,16,21 (LINES[5]),
 * column 1 = 2,7,12,17,22 (LINES[6]).
 */
const BOARD = Array.from({ length: 25 }, (_, i) => i + 1);

/** A Cell Swap: the NUMBERS move, the daubed indexes do not (engine/skills.ts). */
function swapped(board: readonly number[], a: number, b: number): number[] {
  const next = [...board];
  next[a] = board[b]!;
  next[b] = board[a]!;
  return next;
}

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
  return { phase: "playing", match: match(), myPlayerId: "me", resolutions: [], ...over };
}

/** One `skill:resolved` socket payload, as useRoom appends it to `state.skillResolutions`. */
function resolution(over: Partial<SkillResolvedPayload> = {}): SkillResolvedPayload {
  return { playerId: "foe", effectType: "WILD_DAUB", nullified: false, ...over };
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

test("diffJuice: a null phase emits no phase_changed", () => {
  assert.deepEqual(kinds(diffJuice(inputs(), inputs({ phase: null }))), []);
  assert.deepEqual(kinds(diffJuice(null, inputs({ phase: null, match: null }))), []);
});

test("diffJuice: a grown calledNumbers emits one number_called per new value, in array order", () => {
  const prev = inputs({ match: match({ calledNumbers: [7], currentTurnPlayerId: "me" }) });
  const next = inputs({ match: match({ calledNumbers: [7, 13, 20], currentTurnPlayerId: "foe" }) });
  const events = diffJuice(prev, next);

  assert.deepEqual(kinds(events), ["number_called", "number_called", "cells_marked", "turn_changed"]);
  assert.deepEqual(only(events, "number_called"), [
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

test("diffJuice: without a board there is no cellIndex, no cells_marked and no lines_completed", () => {
  // 1..5 would be a completed row on the identity board; with no board the
  // module refuses to guess rather than inventing counts from players[].
  const prev = inputs({ match: match({ board: undefined, calledNumbers: [1, 2, 3, 4] }) });
  const next = inputs({ match: match({ board: undefined, calledNumbers: [1, 2, 3, 4, 5] }) });
  const events = diffJuice(prev, next);

  assert.deepEqual(kinds(events), ["number_called"]);
  assert.deepEqual(only(events, "number_called"), [{ kind: "number_called", value: 5, cellIndex: null, byMe: true }]);
});

test("diffJuice: a board appearing (redacted -> present) replays no marks or lines", () => {
  const called = [1, 2, 3, 4, 5];
  const prev = inputs({ match: match({ board: undefined, calledNumbers: called }) });
  const next = inputs({ match: match({ board: BOARD, calledNumbers: called }) });

  assert.deepEqual(kinds(diffJuice(prev, next)), []);
});

test("diffJuice: a match appearing (mid-match join) replays no calls", () => {
  const prev = inputs({ match: null });
  const next = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5] }) });

  assert.deepEqual(diffJuice(prev, next), []);
});

test("diffJuice: a different match code is a first sighting, not a diff", () => {
  const prev = inputs({ match: match({ code: "AAAA", calledNumbers: [1, 2, 3, 4, 5, 6, 7] }) });
  const next = inputs({ match: match({ code: "BBBB", calledNumbers: [9] }) });

  assert.deepEqual(kinds(diffJuice(prev, next)), []);
});

test("diffJuice: lines 1 -> 3 emits lines_completed with exactly the newly completed lines", () => {
  const prev = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 5] }) });
  const next = inputs({
    match: match({ calledNumbers: [1, 2, 3, 4, 5, 6, 11, 16, 21, 7, 12, 17, 22] }),
  });
  const events = diffJuice(prev, next);

  assert.deepEqual(only(events, "lines_completed"), [{ kind: "lines_completed", from: 1, to: 3, lineIndexes: [5, 6] }]);
  assert.equal(kinds(events).filter((kind) => kind === "lines_completed").length, 1);
});

test("diffJuice: a Double Call completing two lines at once reports both", () => {
  const prev = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 6, 11, 16] }) });
  // 5 finishes row 0, 21 finishes column 0 - one turn, two lines.
  const next = inputs({ match: match({ calledNumbers: [1, 2, 3, 4, 6, 11, 16, 5, 21] }) });
  const events = diffJuice(prev, next);

  assert.deepEqual(kinds(events), ["number_called", "number_called", "cells_marked", "lines_completed"]);
  assert.deepEqual(only(events, "lines_completed"), [{ kind: "lines_completed", from: 0, to: 2, lineIndexes: [0, 5] }]);
});

test("diffJuice: a Cell Swap that breaks one line and completes another reports the real counts", () => {
  // Row 0 (1..5) is complete; column 0 needs 21. Swapping cells 4 and 20
  // moves 21 into row 0 (breaking it) and 5 into column 0 (completing it):
  // one line before, one line after, but a NEW line to sweep.
  const called = [1, 2, 3, 4, 5, 6, 11, 16];
  const prev = inputs({ match: match({ calledNumbers: called }) });
  const next = inputs({ match: match({ calledNumbers: called, board: swapped(BOARD, 4, 20) }) });
  const events = diffJuice(prev, next);

  assert.deepEqual(kinds(events), ["cells_marked", "lines_completed"]);
  assert.deepEqual(only(events, "lines_completed"), [{ kind: "lines_completed", from: 1, to: 1, lineIndexes: [5] }]);
  assert.deepEqual(only(events, "cells_marked"), [{ kind: "cells_marked", indexes: [20] }]);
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

  assert.deepEqual(kinds(diffJuice(prev, next)), ["number_called", "cells_marked"]);
});

test("diffJuice: cells_marked fires for every way one of MY cells becomes marked", () => {
  const called = (over: Partial<MatchView>) => inputs({ match: match(over) });

  // An ordinary call.
  assert.deepEqual(only(diffJuice(called({ calledNumbers: [] }), called({ calledNumbers: [9] })), "cells_marked"), [
    { kind: "cells_marked", indexes: [8] },
  ]);

  // A Ghost Call: never enters the shared calledNumbers, so number_called
  // cannot carry it - this is the only signal the caster gets.
  const ghost = diffJuice(called({ ghostNumbers: [] }), called({ ghostNumbers: [9] }));
  assert.deepEqual(kinds(ghost), ["cells_marked"]);
  assert.deepEqual(only(ghost, "cells_marked"), [{ kind: "cells_marked", indexes: [8] }]);

  // A Wild Daub: index-based, no number involved at all.
  const daub = diffJuice(called({ daubedCells: [] }), called({ daubedCells: [17] }));
  assert.deepEqual(kinds(daub), ["cells_marked"]);
  assert.deepEqual(only(daub, "cells_marked"), [{ kind: "cells_marked", indexes: [17] }]);

  // A Cell Swap moving a called number onto a previously unmarked cell.
  const swap = diffJuice(
    called({ calledNumbers: [1] }),
    called({ calledNumbers: [1], board: swapped(BOARD, 0, 24), daubedCells: [0] }),
  );
  assert.deepEqual(only(swap, "cells_marked"), [{ kind: "cells_marked", indexes: [24] }]);
});

test("diffJuice: un-marking emits nothing (a plain re-render shows the cell going dark)", () => {
  // Cell 0 holds the only called number, cell 24 is Wild Daubed. Swapping
  // them moves the mark from 0 to 24, which is already marked: one cell goes
  // dark, none lights up.
  const prev = inputs({ match: match({ calledNumbers: [1], daubedCells: [24] }) });
  const next = inputs({ match: match({ calledNumbers: [1], daubedCells: [24], board: swapped(BOARD, 0, 24) }) });

  assert.deepEqual(kinds(diffJuice(prev, next)), []);
});

test("diffJuice: a skill-only turn (marks change, calledNumbers does not) still reports the mark", () => {
  // Wild Daub with a Nullify window: the window closes, the server's
  // skill:resolved lands, and a cell lights up.
  const prev = inputs({
    match: match({ pendingSkill: { playerId: "me", effectType: "WILD_DAUB", awaiting: ["foe"] } }),
  });
  const next = inputs({ match: match({ daubedCells: [7] }), resolutions: [resolution({ playerId: "me" })] });

  assert.deepEqual(kinds(diffJuice(prev, next)), ["cells_marked", "skill_resolved"]);

  // The common path in Casual / VS Bot: nobody can Nullify, so the server
  // resolves the skill immediately and no pendingSkill is ever seen - the
  // resolution alone still produces the moment.
  const immediate = diffJuice(inputs(), inputs({ match: match({ daubedCells: [7] }) }));
  assert.deepEqual(immediate, [{ kind: "cells_marked", indexes: [7] }]);
});

test("diffJuice: a changed currentTurnPlayerId emits turn_changed with isMe", () => {
  const mine = diffJuice(
    inputs({ match: match({ currentTurnPlayerId: "foe" }) }),
    inputs({ match: match({ currentTurnPlayerId: "me" }) }),
  );
  assert.deepEqual(kinds(mine), ["turn_changed"]);
  assert.deepEqual(only(mine, "turn_changed"), [{ kind: "turn_changed", playerId: "me", isMe: true }]);

  const theirs = diffJuice(
    inputs({ match: match({ currentTurnPlayerId: "me" }) }),
    inputs({ match: match({ currentTurnPlayerId: "foe" }) }),
  );
  assert.deepEqual(only(theirs, "turn_changed"), [{ kind: "turn_changed", playerId: "foe", isMe: false }]);
});

test("diffJuice: the finishing snapshot emits no turn_changed", () => {
  // The server drops currentTurnPlayerId when the match ends; "nobody's turn"
  // is not a turn change, and a pulse must not jump to a stale player.
  const prev = inputs({ match: match({ currentTurnPlayerId: "me" }) });
  const next = inputs({
    match: match({ status: "finished", currentTurnPlayerId: undefined, winnerId: "foe" }),
  });

  assert.deepEqual(kinds(diffJuice(prev, next)), ["match_won"]);
});

test("diffJuice: a pendingSkill appearing emits skill_pending with byMe/awaitingMe", () => {
  const prev = inputs();
  const next = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });
  const events = diffJuice(prev, next);

  assert.deepEqual(kinds(events), ["skill_pending"]);
  assert.deepEqual(only(events, "skill_pending"), [
    { kind: "skill_pending", effectType: "WILD_DAUB", playerId: "foe", byMe: false, awaitingMe: true },
  ]);
});

test("diffJuice: my own pendingSkill is byMe and never awaitingMe", () => {
  const prev = inputs();
  const next = inputs({
    match: match({ pendingSkill: { playerId: "me", effectType: "DOUBLE_CALL", awaiting: ["foe"] } }),
  });

  assert.deepEqual(only(diffJuice(prev, next), "skill_pending"), [
    { kind: "skill_pending", effectType: "DOUBLE_CALL", playerId: "me", byMe: true, awaitingMe: false },
  ]);
});

test("diffJuice: a pendingSkill merely disappearing emits nothing - the view cannot tell how it ended", () => {
  // PendingSkillView has only playerId/effectType/awaiting: a window that
  // vanishes could have been Nullified, passed on, or timed out. Guessing
  // here would be inventing data the server never sent.
  const prev = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });

  assert.deepEqual(kinds(diffJuice(prev, inputs())), []);
});

test("diffJuice: skill_resolved comes from the server's own skill:resolved payloads", () => {
  const prev = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });
  const nullified = diffJuice(prev, inputs({ resolutions: [resolution({ nullified: true })] }));

  assert.deepEqual(kinds(nullified), ["skill_resolved"]);
  assert.deepEqual(only(nullified, "skill_resolved"), [
    { kind: "skill_resolved", effectType: "WILD_DAUB", playerId: "foe", byMe: false, nullified: true },
  ]);

  // My own skill resolving normally: byMe true, nullified false.
  assert.deepEqual(
    only(
      diffJuice(inputs(), inputs({ resolutions: [resolution({ playerId: "me", effectType: "CELL_SWAP" })] })),
      "skill_resolved",
    ),
    [{ kind: "skill_resolved", effectType: "CELL_SWAP", playerId: "me", byMe: true, nullified: false }],
  );
});

test("diffJuice: resolutions are prefix-diffed, so each one fires exactly once", () => {
  const first = [resolution({ effectType: "WILD_DAUB" })];
  const both = [...first, resolution({ playerId: "me", effectType: "GHOST_CALL", nullified: true })];
  const prev = inputs({ resolutions: first });

  // Nothing new in an unchanged list...
  assert.deepEqual(kinds(diffJuice(prev, inputs({ resolutions: first }))), []);
  // ...and only the appended entry when it grows.
  assert.deepEqual(only(diffJuice(prev, inputs({ resolutions: both })), "skill_resolved"), [
    { kind: "skill_resolved", effectType: "GHOST_CALL", playerId: "me", byMe: true, nullified: true },
  ]);
});

test("diffJuice: one pendingSkill replaced by another emits pending for the new one", () => {
  const prev = inputs({
    match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } }),
  });
  const next = inputs({
    match: match({ pendingSkill: { playerId: "me", effectType: "GHOST_CALL", awaiting: ["foe"] } }),
    resolutions: [resolution()],
  });

  assert.deepEqual(kinds(diffJuice(prev, next)), ["skill_resolved", "skill_pending"]);
});

test("diffJuice: an unchanged pendingSkill emits nothing, even as awaiting shrinks", () => {
  const pendingSkill = { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me"] } as const;

  assert.deepEqual(
    diffJuice(inputs({ match: match({ pendingSkill }) }), inputs({ match: match({ pendingSkill }) })),
    [],
  );
  // One opponent responded: the same window is still open, so nothing fires -
  // a Nullify prompt reads `awaiting` off the view instead.
  assert.deepEqual(
    kinds(
      diffJuice(
        inputs({ match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["me", "x"] } }) }),
        inputs({ match: match({ pendingSkill: { playerId: "foe", effectType: "WILD_DAUB", awaiting: ["x"] } }) }),
      ),
    ),
    [],
  );
});

test("diffJuice: a winnerId appearing emits match_won once", () => {
  const prev = inputs();
  const next = inputs({ match: match({ status: "finished", winnerId: "foe", currentTurnPlayerId: undefined }) });
  const events = diffJuice(prev, next);

  assert.deepEqual(only(events, "match_won"), [{ kind: "match_won", winnerId: "foe", isMe: false }]);
  assert.deepEqual(kinds(diffJuice(next, next)), []);
});

test("diffJuice: match_won is isMe when the viewer won", () => {
  const events = diffJuice(inputs(), inputs({ match: match({ status: "finished", winnerId: "me" }) }));

  assert.deepEqual(only(events, "match_won"), [{ kind: "match_won", winnerId: "me", isMe: true }]);
});

test("diffJuice: a viewer with no playerId (guest/spectator) is never the subject of anything", () => {
  const prev = inputs({
    myPlayerId: null,
    match: match({ calledNumbers: [], currentTurnPlayerId: "me" }),
  });
  const next = inputs({
    myPlayerId: null,
    match: match({
      status: "finished",
      calledNumbers: [9],
      currentTurnPlayerId: "foe",
      winnerId: "me",
      pendingSkill: { playerId: "me", effectType: "WILD_DAUB", awaiting: ["foe"] },
    }),
  });
  const events = diffJuice(prev, next);

  assert.deepEqual(kinds(events), ["number_called", "cells_marked", "turn_changed", "skill_pending", "match_won"]);
  assert.equal(only(events, "number_called")[0]!.byMe, false);
  assert.equal(only(events, "turn_changed")[0]!.isMe, false);
  assert.equal(only(events, "skill_pending")[0]!.byMe, false);
  assert.equal(only(events, "skill_pending")[0]!.awaitingMe, false);
  assert.equal(only(events, "match_won")[0]!.isMe, false);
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
    resolutions: [resolution({ playerId: "me", effectType: "DOUBLE_CALL" })],
  });

  assert.deepEqual(kinds(diffJuice(prev, next)), [
    "phase_changed",
    "number_called",
    "number_called",
    "cells_marked",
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
  // A line that un-completes is not an addition (and never a negative count).
  assert.deepEqual(newlyCompletedLineIndexes(marks(row0), marks(col0)), [5]);
});
