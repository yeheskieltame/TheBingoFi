/**
 * Shared quest-progress store. Both the realtime layer (../realtime/server.ts,
 * which records progress as match events happen during a game) and the HTTP
 * API (../api/http.ts, GET /quests/progress/:playerId) read/write through
 * this ONE module, so there's a single source of truth instead of two
 * stores that can drift apart.
 *
 * `playerId` here is the STABLE accountId from ../identity/identity.ts, not
 * the ephemeral per-room seat id realtime/rooms.ts hands out on every
 * room:create/join - see server/API.md's "Identity" section for why (the
 * old behavior, keying on the ephemeral id, reset quest progress on every
 * match). realtime/server.ts is responsible for mapping a MatchState's
 * ephemeral player ids to accountId before calling recordEvent - this
 * module has no idea rooms/matches exist at all, only GameEvent.playerId.
 *
 * Two backends behind one interface (QuestStore), chosen automatically by
 * db/pool.ts's `pool` presence - see api/dailyLeaderboard.ts's doc for the
 * same pattern:
 *  - in-memory: EXACTLY the previous behavior (a plain Map), so every
 *    existing test keeps passing without Postgres.
 *  - Postgres: `quest_progress`, keyed (player_id, quest_id, period_key)
 *    per db/migrations. Reuses quest/quest.ts's pure `applyEvent` exactly
 *    like the in-memory path (load this player's progress, fold the event
 *    in memory, upsert the result) rather than reimplementing the
 *    increment/completion logic in SQL - one source of truth for what
 *    "quest progress" even means. Because that fold reads the current rows,
 *    recordEvent runs it inside a transaction with SELECT ... FOR UPDATE -
 *    see the method's own comment. `getProgress` is a plain read and stays
 *    on the pool.
 *
 * Both only ever read the CURRENT period of each window (today, this ISO
 * week, the current season - quest.ts's currentPeriodKeys), and an event
 * writes back only the rows it changed. Older periods' rows are history:
 * never returned, locked or rewritten, so a player's growing pile of past
 * days costs nothing per event.
 *
 * // ponytail: in-memory backend resets on restart - same caveat as
 * realtime/rooms.ts. Only the Postgres backend actually persists.
 */
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import { getActiveQuests } from "../liveops/liveOps.ts";
import {
  applyEvent,
  type ApplyEventResult,
  currentPeriodKeys,
  currentProgress,
  type GameEvent,
  type QuestProgress,
} from "@thebingofi/engine/quest";

export interface QuestStore {
  /**
   * A player's progress on each active quest in its CURRENT period: `dateISO`'s
   * day and ISO week, and `seasonId`'s season (quest.ts's periodKeyFor; the
   * engine's "S1" when absent). Yesterday's daily or last season's ladder is
   * never returned, so it can't read as done today.
   */
  getProgress(playerId: string, dateISO: string, seasonId?: string): Promise<QuestProgress[]>;
  /**
   * Folds one GameEvent into the store for `event.playerId`, using `dateISO`
   * and `seasonId` to resolve which daily/weekly/season period it belongs to
   * (see quest/quest.ts's periodKeyFor). Returns the same shape as
   * quest.ts's applyEvent (over the current periods' rows only), including
   * the quests newly completed by this event.
   */
  recordEvent(event: GameEvent, dateISO: string, seasonId?: string): Promise<ApplyEventResult>;
}

function createInMemoryQuestStore(): QuestStore {
  const progressByPlayer = new Map<string, QuestProgress[]>();

  return {
    async getProgress(playerId, dateISO, seasonId) {
      return currentProgress(getActiveQuests(), progressByPlayer.get(playerId) ?? [], { dateISO, seasonId });
    },

    async recordEvent(event, dateISO, seasonId) {
      const ctx = { dateISO, seasonId };
      // Past periods are dropped here, so the map never holds more than the current ones.
      const keys = currentPeriodKeys(ctx);
      const progress = (progressByPlayer.get(event.playerId) ?? []).filter((p) => keys.includes(p.periodKey));
      const result = applyEvent(getActiveQuests(), progress, event, ctx);
      progressByPlayer.set(event.playerId, result.progress);
      return result;
    },
  };
}

interface QuestProgressRow {
  readonly quest_id: string;
  readonly player_id: string;
  readonly period_key: string;
  readonly count: number;
  readonly completed: boolean;
}

function rowToProgress(row: QuestProgressRow): QuestProgress {
  return {
    questId: row.quest_id,
    playerId: row.player_id,
    periodKey: row.period_key,
    count: row.count,
    completed: row.completed,
  };
}

function createPostgresQuestStore(pg: Pool): QuestStore {
  return {
    async getProgress(playerId, dateISO, seasonId) {
      const ctx = { dateISO, seasonId };
      const result = await pg.query<QuestProgressRow>(
        `SELECT quest_id, player_id, period_key, count, completed FROM quest_progress
         WHERE player_id = $1 AND period_key = ANY($2::text[])`,
        [playerId, currentPeriodKeys(ctx)],
      );
      return currentProgress(getActiveQuests(), result.rows.map(rowToProgress), ctx);
    },

    /**
     * Unlike progressionStore's, this fold genuinely READS the current rows
     * (applyEvent increments a quest's existing count and decides
     * completion from it), so the load-fold-upsert cannot collapse into one
     * additive statement. It runs in a transaction instead: the player's
     * `quest_progress` rows are locked with SELECT ... FOR UPDATE, so a
     * second concurrent event for the SAME account serializes behind the
     * first fold instead of both reading the same pre-fold rows and one
     * overwriting the other's upsert (spec 2026-09-04 §2). One statement
     * takes every one of that player's locks at once, so two concurrent
     * events can never hold half of each other's rows and deadlock.
     *
     * SELECT ... FOR UPDATE can only lock rows that already exist, so it is
     * no help the FIRST time an account ever earns quest progress - there
     * are zero quest_progress rows to lock yet, so two concurrent "first
     * fold" events would both start from an empty read and one would still
     * clobber the other's upsert. Locking the player's `players` row first
     * (the FK on quest_progress.player_id guarantees it exists for any real
     * account) closes that gap: it's the one row guaranteed to exist even
     * before this player has any quest progress, so the second transaction
     * blocks on THIS lock until the first commits, and then sees the rows
     * the first just inserted.
     *
     * Only the current periods' rows are read and locked, and only the rows
     * the event created or changed (applyEvent's `updated`) are written.
     */
    async recordEvent(event, dateISO, seasonId) {
      const ctx = { dateISO, seasonId };
      const client = await pg.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT id FROM players WHERE id = $1 FOR UPDATE", [event.playerId]);
        const locked = await client.query<QuestProgressRow>(
          `SELECT quest_id, player_id, period_key, count, completed
           FROM quest_progress WHERE player_id = $1 AND period_key = ANY($2::text[]) FOR UPDATE`,
          [event.playerId, currentPeriodKeys(ctx)],
        );
        const result = applyEvent(getActiveQuests(), locked.rows.map(rowToProgress), event, ctx);

        for (const entry of result.updated) {
          await client.query(
            `INSERT INTO quest_progress (player_id, quest_id, period_key, count, completed)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (player_id, quest_id, period_key)
             DO UPDATE SET count = EXCLUDED.count, completed = EXCLUDED.completed`,
            [entry.playerId, entry.questId, entry.periodKey, entry.count, entry.completed],
          );
        }

        await client.query("COMMIT");
        return result;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackErr) {
          // A broken connection fails the ROLLBACK too. Log it, but rethrow
          // the ORIGINAL error below - that is the one explaining the
          // failure; letting this one escape would hide it.
          console.error("[questStore] ROLLBACK failed:", rollbackErr);
        }
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

/** Picks the Postgres-backed store when `pg` (default: db/pool.ts's module-level pool) is set, else the in-memory one. */
export function createQuestStore(pg: Pool | undefined = defaultPool): QuestStore {
  return pg ? createPostgresQuestStore(pg) : createInMemoryQuestStore();
}

const store = createQuestStore();

/** See QuestStore.getProgress; `dateISO` defaults to today (UTC). */
export function getProgress(
  playerId: string,
  dateISO: string = new Date().toISOString().slice(0, 10),
  seasonId?: string,
): Promise<QuestProgress[]> {
  return store.getProgress(playerId, dateISO, seasonId);
}

export function recordEvent(event: GameEvent, dateISO: string, seasonId?: string): Promise<ApplyEventResult> {
  return store.recordEvent(event, dateISO, seasonId);
}
