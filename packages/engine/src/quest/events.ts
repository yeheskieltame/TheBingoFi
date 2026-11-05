/**
 * Gameplay events derived from engine state transitions. Pure, no I/O.
 *
 * The match engine (server/src/engine/match.ts) has no concept of quests,
 * XP, or social features - it only knows bingo rules. This module bridges
 * that gap by *deriving* a stream of domain events from consecutive
 * MatchState snapshots, without the engine ever needing to know quests
 * exist (see CLAUDE.md "Social & Live-Ops" / docs/social-growth.mdx).
 */

import { LINES, markedCellsFor } from "../engine/lines.ts";
import type { MatchPlayer, MatchState } from "../engine/match.ts";

/** Discriminated union of every gameplay event the quest/social layer cares about. */
export type GameEvent =
  | { readonly type: "match_played"; readonly playerId: string }
  | {
      readonly type: "match_won";
      readonly playerId: string;
      /**
       * Set only when this win was against a VS Bot match (docs/gameplay.mdx's
       * "bot ladder" quests) - the bot's difficulty level (1-10), added by
       * the realtime layer (../realtime/server.ts) AFTER eventsFromCall,
       * which has no idea a bot was even involved (see bot/bot.ts's doc -
       * the engine/quest layers never see bot-specific concepts). Absent
       * for a human-vs-human win.
       */
      readonly botLevel?: number;
    }
  | {
      readonly type: "line_completed";
      readonly playerId: string;
      /** Indexes into engine LINES that newly became complete on this transition (0-4 rows, 5-9 cols, 10-11 diagonals). */
      readonly lineIndexes: readonly number[];
    }
  | { readonly type: "skill_used"; readonly playerId: string; readonly effectType: string }
  /** The host of a private room, once per other human who finished a match there (the friend they brought in). */
  | { readonly type: "friend_invited"; readonly playerId: string }
  /** A match result or board posted to the Clubhouse. */
  | { readonly type: "result_shared"; readonly playerId: string }
  /** The referrer, once an account that joined through their link qualifies (referral/referralStore.ts). */
  | { readonly type: "friend_referred"; readonly playerId: string };

/** Every GameEvent type, for the back office's quest editor. */
export const GAME_EVENT_TYPES = [
  "match_played",
  "match_won",
  "line_completed",
  "skill_used",
  "friend_invited",
  "result_shared",
  "friend_referred",
] as const satisfies readonly GameEvent["type"][];

/** Indexes (into LINES) of every line fully marked for `player` - called, ghost and daubed marks all count. */
function completedLineIndexes(player: MatchPlayer, calledSet: ReadonlySet<number>): number[] {
  const marked = markedCellsFor(player.board, calledSet, new Set(player.ghostNumbers ?? []), player.daubedCells ?? []);
  const result: number[] = [];
  for (let i = 0; i < LINES.length; i++) {
    if (LINES[i]!.every((index) => marked[index])) result.push(i);
  }
  return result;
}

/**
 * Derives the GameEvents produced by one callNumber transition (prev -> next).
 * Pure: never mutates either state, only reads.
 *
 * - Emits one "line_completed" per player who newly completed at least one
 *   line on this call (comparing the set of complete lines in prev vs next
 *   for that player's board), listing every newly-completed line index.
 *   A player with no newly-completed line, or who forfeited, gets no event.
 * - When the match transitions into "finished" on this call, emits
 *   "match_played" for every player plus "match_won" for next.winnerId.
 */
export function eventsFromCall(prev: MatchState, next: MatchState): GameEvent[] {
  const events: GameEvent[] = [];

  const prevCalledSet = new Set(prev.calledNumbers);
  const nextCalledSet = new Set(next.calledNumbers);

  for (const [i, player] of next.players.entries()) {
    // A seat that left plays no more: calls made after it forfeited are not its lines.
    if (player.forfeited) continue;
    const before = prev.players[i] ?? player;
    const prevLines = new Set(completedLineIndexes(before, prevCalledSet));
    const newLines = completedLineIndexes(player, nextCalledSet).filter((index) => !prevLines.has(index));
    if (newLines.length > 0) {
      events.push({ type: "line_completed", playerId: player.id, lineIndexes: newLines });
    }
  }

  if (prev.status !== "finished" && next.status === "finished") {
    for (const player of next.players) {
      events.push({ type: "match_played", playerId: player.id });
    }
    if (next.winnerId !== undefined) {
      events.push({ type: "match_won", playerId: next.winnerId });
    }
  }

  return events;
}
