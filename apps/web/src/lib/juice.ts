import { LINES, markedCellsFor } from "@thebingofi/engine";
import type { MatchView, RoomPhase, SkillResolvedPayload } from "@thebingofi/protocol";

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
  | { kind: "cells_marked"; indexes: readonly number[] /* newly marked cells on MY board, ascending */ }
  | {
      kind: "lines_completed";
      from: number;
      to: number;
      lineIndexes: readonly number[]; /* newly completed, engine LINES order */
    }
  | { kind: "turn_changed"; playerId: string; isMe: boolean }
  | { kind: "skill_pending"; effectType: string; playerId: string; byMe: boolean; awaitingMe: boolean }
  | { kind: "skill_resolved"; effectType: string; playerId: string; byMe: boolean; nullified: boolean }
  | { kind: "match_won"; winnerId: string; isMe: boolean };

/** One snapshot of everything the juice layer reads, straight off useRoom (`phase`, `state.match`, `state.playerId`, `state.skillResolutions`). */
export interface JuiceInputs {
  readonly phase: RoomPhase | null;
  readonly match: MatchView | null;
  readonly myPlayerId: string | null;
  /**
   * useRoom's `state.skillResolutions` - the append-only log of `skill:resolved`
   * socket payloads received this session. A MatchView cannot tell a Nullify
   * from a skill that simply resolved (see `skill_resolved` below), so this is
   * the ONLY honest source for that distinction; it is diffed as a prefix, the
   * same way `calledNumbers` is.
   */
  readonly resolutions: readonly SkillResolvedPayload[];
}

/**
 * Diffs two snapshots. Emission order is fixed and depended on by the
 * consumers (a single snapshot can carry all of them - e.g. a Double Call
 * that lands two numbers, completes a line and wins the match):
 *
 *   phase -> number_called (in calledNumbers order) -> cells_marked
 *   -> lines_completed -> turn_changed -> skill_resolved -> skill_pending
 *   -> match_won
 *
 * `prev === null` (the very first snapshot, or a mid-match join) emits ONLY
 * `phase_changed`: there is no "before" to compare against, and replaying 30
 * calls of juice at once would be noise, not feedback. The same guard applies
 * per-field: a match that appears out of nowhere (`prev.match === null`, or a
 * board that was redacted and is now present) replays no marks, no lines and
 * no win.
 */
export function diffJuice(prev: JuiceInputs | null, next: JuiceInputs): readonly JuiceEvent[] {
  const events: JuiceEvent[] = [];
  if (next.phase !== null && next.phase !== prev?.phase) {
    events.push({ kind: "phase_changed", from: prev?.phase ?? null, to: next.phase });
  }

  const before = prev?.match ?? null;
  const after = next.match;
  // `prev` is re-tested (not just `before`) so TypeScript narrows it for the
  // `prev.resolutions` prefix diff further down; `before` alone cannot do that.
  if (!prev || !before || !after) return events;
  // Two snapshots of DIFFERENT matches have nothing in common to diff (one
  // match's call list is not a prefix of another's), so the newer one counts
  // as a first sighting - the same rule as `prev.match === null`. Unreachable
  // today ("Play again" resets `state.match` to null first), kept so the
  // invariant lives here instead of in the caller.
  if (before.code !== after.code) return events;

  // The caller of a number is whoever's turn it was in the PREVIOUS snapshot -
  // by the time the new view lands the turn has usually already moved on.
  const calledByMe = before.currentTurnPlayerId === next.myPlayerId;
  for (const value of after.calledNumbers.slice(before.calledNumbers.length)) {
    const cellIndex = after.board?.indexOf(value) ?? -1;
    events.push({ kind: "number_called", value, cellIndex: cellIndex < 0 ? null : cellIndex, byMe: calledByMe });
  }

  // Marks are derived exactly the way MatchBoard renders them (called +
  // own ghost numbers + own daubed cells over the OWN board), so the daub,
  // the sweep, the letters and the cells can never disagree about what the
  // player sees. Both snapshots must carry a board: a redacted -> present
  // board is a first sighting, not 12 cells lighting up at once.
  if (before.board && after.board) {
    const beforeMarks = marksOf(before);
    const afterMarks = marksOf(after);
    // One honest signal for every way a cell of MINE can become marked: an
    // ordinary call, a Ghost Call (never enters the shared `calledNumbers`),
    // a Wild Daub (index-based, no number involved) and the cells a Cell Swap
    // moves a called number into. Un-marking (a swap moving a mark away)
    // emits nothing - there is no "un-daub" moment to play, and the plain
    // re-render already shows the cell going dark.
    const indexes = newlyMarkedCellIndexes(beforeMarks, afterMarks);
    if (indexes.length > 0) events.push({ kind: "cells_marked", indexes });

    const lineIndexes = newlyCompletedLineIndexes(beforeMarks, afterMarks);
    if (lineIndexes.length > 0) {
      // `from`/`to` are the REAL completed-line counts of the two mark arrays,
      // never `from + lineIndexes.length`: a Cell Swap can break one line
      // while completing another, and the letters on screen come from the
      // server's own `countCompletedLinesForPlayer`. `from === to` therefore
      // happens, and still emits - a new line is worth its sweep even when
      // the BINGO letters do not change.
      events.push({
        kind: "lines_completed",
        from: completedLineCount(beforeMarks),
        to: completedLineCount(afterMarks),
        lineIndexes,
      });
    }
  }

  if (after.currentTurnPlayerId && after.currentTurnPlayerId !== before.currentTurnPlayerId) {
    events.push({
      kind: "turn_changed",
      playerId: after.currentTurnPlayerId,
      isMe: after.currentTurnPlayerId === next.myPlayerId,
    });
  }

  /*
   * `skill_resolved` comes from the SERVER'S OWN `skill:resolved` payloads
   * (useRoom's `state.skillResolutions`), never from `pendingSkill`
   * disappearing out of the view. Two reasons, both load-bearing:
   *
   *  - a MatchView carries no record of HOW a pending skill ended -
   *    `pendingSkill` simply vanishes whether an opponent Nullified it,
   *    everyone passed, or the server's 15s window timed out
   *    (PendingSkillView in protocol/views.ts has only playerId/effectType/
   *    awaiting) - so a view-derived `nullified` could only ever be a guess.
   *    SkillResolvedPayload carries the real flag.
   *  - a skill that never opens a window at all (CELL_SWAP, or any skill used
   *    with no Nullify-capable opponent - see the server's skill:use handler)
   *    produces no `pendingSkill` to vanish, yet still resolves and still
   *    deserves its moment.
   *
   * The list is append-only per session, so a prefix diff (exactly what
   * `calledNumbers` gets above) yields each resolution exactly once.
   *
   * The diff assumes `next.resolutions` only grows. `useRoom`'s "reset"
   * action can shrink it back to `[]`, but it does so by returning
   * `initialState` wholesale, which nulls `state.match` in the very same
   * dispatch - so a genuine shrink is already caught by the `!before ||
   * !after` guard above, before this loop ever runs. This guard is pure
   * defense against that coupling changing later: a shrink here is treated
   * as a first sighting (same rule as `prev.match === null`) rather than
   * risking a shrink-then-append inside one flush silently swallowing the
   * appended resolution (review M3).
   */
  if (next.resolutions.length < prev.resolutions.length) return events;
  for (const resolution of next.resolutions.slice(prev.resolutions.length)) {
    events.push({
      kind: "skill_resolved",
      effectType: resolution.effectType,
      playerId: resolution.playerId,
      byMe: resolution.playerId === next.myPlayerId,
      nullified: resolution.nullified,
    });
  }

  const wasPending = before.pendingSkill;
  const isPending = after.pendingSkill;
  // Identity is (caster, effectType) only: `awaiting` shrinking as opponents
  // respond is the SAME window, so it re-emits nothing. Two consequences for
  // the consumers: a resolve-then-recast of one skill by one player inside a
  // single snapshot pair reads as "unchanged" (charges are 1/match, so this
  // is theoretical), and `awaitingMe` going true -> false when I respond
  // produces no event - a Nullify prompt must read `pendingSkill.awaiting`
  // off the view, not wait for one.
  const samePending =
    wasPending &&
    isPending &&
    wasPending.playerId === isPending.playerId &&
    wasPending.effectType === isPending.effectType;
  if (isPending && !samePending) {
    events.push({
      kind: "skill_pending",
      effectType: isPending.effectType,
      playerId: isPending.playerId,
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
 * Which of the engine's 12 LINES are fully marked in `nextMarks` but were not
 * in `prevMarks`, in LINES order (rows, then columns, then the two diagonals).
 * Sets, not counts: a Cell Swap moves marks around, so a line CAN un-complete
 * while another completes - only the additions are moments worth showing, and
 * the counts on the event come from the mark arrays themselves.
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

/** Cell indexes that flipped unmarked -> marked, ascending. Additions only: see the `cells_marked` comment above. */
function newlyMarkedCellIndexes(prevMarks: readonly boolean[], nextMarks: readonly boolean[]): readonly number[] {
  const added: number[] = [];
  for (let i = 0; i < nextMarks.length; i++) {
    if (nextMarks[i] === true && prevMarks[i] !== true) added.push(i);
  }
  return added;
}

/** Mirror of MatchBoard's `markedCellsFor(view.board, calledSet, ghostSet, daubedCells)`; empty when the viewer has no board (the caller guards). */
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
