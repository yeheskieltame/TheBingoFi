/**
 * Shared player-progression store: lifetime XP/level, season points and
 * W/L counters. The exact mirror of ./questStore.ts - same `playerId`
 * meaning (the STABLE accountId from ../identity/identity.ts, never
 * realtime/rooms.ts's ephemeral per-room seat id), same two-backend
 * selection (db/pool.ts's `pool` presence), same load-fold-upsert shape on
 * the Postgres path so the fold logic lives in exactly one place -
 * engine progression's pure `applyProgression`, never reimplemented in SQL.
 *
 * Written from ../realtime/server.ts's emitQuestEvent (the single call site
 * that already folds a match event into quest progress) and read by
 * ./http.ts's GET /progression/:playerId, so realtime and HTTP can never
 * disagree about a player's level.
 *
 * // ponytail: in-memory backend resets on restart - same caveat as
 * questStore.ts. Only the Postgres backend actually persists.
 */
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import { applyProgression, EMPTY_PROGRESSION, type ProgressionState } from "@thebingofi/engine/progression";
import type { GameEvent, QuestReward } from "@thebingofi/engine/quest";

export interface ProgressionStore {
  /** A player's lifetime progression; EMPTY_PROGRESSION for an account with no rows yet. */
  get(playerId: string): Promise<ProgressionState>;
  /** Folds one GameEvent plus the rewards of quests that event just completed. Returns the new state. */
  recordEvent(event: GameEvent, completedRewards: readonly QuestReward[]): Promise<ProgressionState>;
}

function createInMemoryProgressionStore(): ProgressionStore {
  const byPlayer = new Map<string, ProgressionState>();

  return {
    async get(playerId) {
      return byPlayer.get(playerId) ?? EMPTY_PROGRESSION;
    },

    async recordEvent(event, completedRewards) {
      const next = applyProgression(byPlayer.get(event.playerId) ?? EMPTY_PROGRESSION, event, completedRewards);
      byPlayer.set(event.playerId, next);
      return next;
    },
  };
}

interface ProgressionRow {
  readonly xp: number;
  readonly season_points: number;
  readonly wins: number;
  readonly matches_played: number;
}

function createPostgresProgressionStore(pg: Pool): ProgressionStore {
  async function load(playerId: string): Promise<ProgressionState> {
    const result = await pg.query<ProgressionRow>(
      `SELECT xp, season_points, wins, matches_played FROM progression WHERE player_id = $1`,
      [playerId],
    );
    const row = result.rows[0];
    return row
      ? { xp: row.xp, seasonPoints: row.season_points, wins: row.wins, matchesPlayed: row.matches_played }
      : EMPTY_PROGRESSION;
  }

  return {
    get: load,

    async recordEvent(event, completedRewards) {
      const next = applyProgression(await load(event.playerId), event, completedRewards);
      await pg.query(
        `INSERT INTO progression (player_id, xp, season_points, wins, matches_played)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (player_id)
         DO UPDATE SET xp = EXCLUDED.xp, season_points = EXCLUDED.season_points,
                       wins = EXCLUDED.wins, matches_played = EXCLUDED.matches_played`,
        [event.playerId, next.xp, next.seasonPoints, next.wins, next.matchesPlayed],
      );
      return next;
    },
  };
}

/** Picks Postgres when `pg` (default: db/pool.ts's module-level pool) is set, else in-memory - same switch as questStore. */
export function createProgressionStore(pg: Pool | undefined = defaultPool): ProgressionStore {
  return pg ? createPostgresProgressionStore(pg) : createInMemoryProgressionStore();
}

const store = createProgressionStore();

export function getProgression(playerId: string): Promise<ProgressionState> {
  return store.get(playerId);
}

export function recordProgressionEvent(
  event: GameEvent,
  completedRewards: readonly QuestReward[],
): Promise<ProgressionState> {
  return store.recordEvent(event, completedRewards);
}
