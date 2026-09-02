import { LINES, markedCellsFor } from "@thebingofi/engine";
import type { MatchView, RoomPhase } from "@thebingofi/protocol";

/**
 * The match "juice" layer: turns two consecutive server snapshots into a list
 * of things that just happened, so animations and sounds are always a
 * REACTION to server state and never a prediction (CLAUDE.md: the server is
 * authoritative, the client is never trusted). Pure - no React, no DOM, no
 * timers; hooks/useJuice.ts owns the subscription and the fan-out.
 *
 * Every event describes one moment worth showing. Anything the view cannot
 * prove is not invented here (see skill_resolved's `nullified` below).
 */
export type JuiceEvent =
  | { kind: "phase_changed"; from: RoomPhase | null; to: RoomPhase }
  | { kind: "number_called"; value: number; cellIndex: number | null /* on MY board */; byMe: boolean }
  | {
      kind: "lines_completed";
      from: number;
      to: number;
      lineIndexes: readonly number[]; /* newly completed, engine LINES order */
    }
  | { kind: "turn_changed"; playerId: string; isMe: boolean }
  | { kind: "skill_pending"; effectType: string; byMe: boolean; awaitingMe: boolean }
  | { kind: "skill_resolved"; nullified: boolean }
  | { kind: "match_won"; winnerId: string; isMe: boolean };

/** One snapshot of everything the juice layer reads, straight off useRoom (`phase`, `state.match`, `state.playerId`). */
export interface JuiceInputs {
  readonly phase: RoomPhase | null;
  readonly match: MatchView | null;
  readonly myPlayerId: string | null;
}

/**
 * Diffs two snapshots. Emission order is fixed and depended on by the
 * consumers (a single snapshot can carry all of them - e.g. a Double Call
 * that lands two numbers, completes a line and wins the match):
 *
 *   phase -> number_called (in calledNumbers order) -> lines_completed
 *   -> turn_changed -> skill_resolved -> skill_pending -> match_won
 *
 * `prev === null` (the very first snapshot, or a mid-match join) emits ONLY
 * `phase_changed`: there is no "before" to compare against, and replaying 30
 * calls of juice at once would be noise, not feedback. The same guard applies
 * per-field: a match that appears out of nowhere (`prev.match === null`)
 * replays no calls, no lines and no win.
 */
export function diffJuice(prev: JuiceInputs | null, next: JuiceInputs): readonly JuiceEvent[] {
  const events: JuiceEvent[] = [];
  if (next.phase !== null && next.phase !== prev?.phase) {
    events.push({ kind: "phase_changed", from: prev?.phase ?? null, to: next.phase });
  }

  const before = prev?.match ?? null;
  const after = next.match;
  if (!before || !after) return events;

  // The caller of a number is whoever's turn it was in the PREVIOUS snapshot -
  // by the time the new view lands the turn has usually already moved on.
  const calledByMe = before.currentTurnPlayerId === next.myPlayerId;
  for (const value of after.calledNumbers.slice(before.calledNumbers.length)) {
    const cellIndex = after.board?.indexOf(value) ?? -1;
    events.push({ kind: "number_called", value, cellIndex: cellIndex < 0 ? null : cellIndex, byMe: calledByMe });
  }

  // Marks are derived exactly the way MatchBoard renders them (called +
  // own ghost numbers + own daubed cells over the OWN board), so the sweep,
  // the letters and the cells can never disagree about what the player sees.
  const beforeMarks = marksOf(before);
  const afterMarks = marksOf(after);
  const lineIndexes = newlyCompletedLineIndexes(beforeMarks, afterMarks);
  if (lineIndexes.length > 0) {
    const from = completedLineCount(beforeMarks);
    events.push({ kind: "lines_completed", from, to: from + lineIndexes.length, lineIndexes });
  }

  if (after.currentTurnPlayerId && after.currentTurnPlayerId !== before.currentTurnPlayerId) {
    events.push({
      kind: "turn_changed",
      playerId: after.currentTurnPlayerId,
      isMe: after.currentTurnPlayerId === next.myPlayerId,
    });
  }

  const wasPending = before.pendingSkill;
  const isPending = after.pendingSkill;
  const samePending =
    wasPending &&
    isPending &&
    wasPending.playerId === isPending.playerId &&
    wasPending.effectType === isPending.effectType;
  if (wasPending && !samePending) {
    /*
     * `nullified` is ALWAYS false here, on purpose. A MatchView carries no
     * record of how a pending skill ended: `pendingSkill` simply disappears
     * whether an opponent Nullified it, everyone passed, or the server's 15s
     * window timed out (PendingSkillView in protocol/views.ts has only
     * playerId/effectType/awaiting). The only authoritative signal is the
     * separate `skill:resolved` socket event, whose SkillResolvedPayload does
     * carry `nullified` - useRoom already collects those in
     * `state.skillResolutions`. Task 3 keys the clash sound off that list;
     * guessing here from board side effects would be inventing data the
     * server never sent.
     */
    events.push({ kind: "skill_resolved", nullified: false });
  }
  if (isPending && !samePending) {
    events.push({
      kind: "skill_pending",
      effectType: isPending.effectType,
      byMe: isPending.playerId === next.myPlayerId,
      awaitingMe: next.myPlayerId !== null && isPending.awaiting.includes(next.myPlayerId),
    });
  }

  if (after.winnerId && after.winnerId !== before.winnerId) {
    events.push({ kind: "match_won", winnerId: after.winnerId, isMe: after.winnerId === next.myPlayerId });
  }

  return events;
}

/**
 * Which of the engine's 12 LINES became fully marked between two mark arrays,
 * in LINES order (rows, then columns, then the two diagonals). Only additions
 * are reported - a line can never un-complete, but comparing sets rather than
 * counts keeps the answer right even if a skill ever reshuffles cells.
 */
export function newlyCompletedLineIndexes(
  prevMarks: readonly boolean[],
  nextMarks: readonly boolean[],
): readonly number[] {
  const added: number[] = [];
  for (let i = 0; i < LINES.length; i++) {
    if (isComplete(LINES[i]!, nextMarks) && !isComplete(LINES[i]!, prevMarks)) added.push(i);
  }
  return added;
}

/** Mirror of MatchBoard's `markedCellsFor(view.board, calledSet, ghostSet, daubedCells)`; empty when the viewer has no board (spectator-ish views). */
function marksOf(view: MatchView): readonly boolean[] {
  if (!view.board) return [];
  return markedCellsFor(
    view.board,
    new Set(view.calledNumbers),
    new Set(view.ghostNumbers ?? []),
    view.daubedCells ?? [],
  );
}

function isComplete(line: readonly number[], marks: readonly boolean[]): boolean {
  return line.every((index) => marks[index] === true);
}

function completedLineCount(marks: readonly boolean[]): number {
  return LINES.filter((line) => isComplete(line, marks)).length;
}
