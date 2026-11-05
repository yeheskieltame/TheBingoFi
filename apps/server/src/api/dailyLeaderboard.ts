/**
 * Daily Challenge plays: one scored play per account per calendar day.
 * Written by POST /daily/play, read by GET /daily/leaderboard and
 * GET /daily/streak (see ./http.ts).
 *
 * The first submission of the day is final; a repeat gets the stored play
 * back. Both backends key by (date, accountId) and rank by score, the
 * earlier submission winning a tie. Only wallet-linked accounts are listed
 * (BIN-68: guests are free to mint, so one network could fill the board); a
 * guest's play still counts for its own result and streak. Chosen by db/pool.ts's `pool` presence:
 * in-memory (resets on restart) or Postgres (`daily_scores`, db/migrations).
 */
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import type { LeaderboardEntry } from "@thebingofi/protocol";

export type { LeaderboardEntry };

/** One account's play as stored. `board` is null only on rows written before migration 002. */
export interface DailyPlay extends LeaderboardEntry {
  readonly board: readonly number[] | null;
}

/** What POST /daily/play hands the store - always an authenticated account; `wallet` set when it is linked. */
export interface DailySubmission extends LeaderboardEntry {
  readonly accountId: string;
  readonly board: readonly number[];
}

export interface DailySubmitResult {
  /** False when the account had already played that day - `play` is then the stored first play. */
  readonly inserted: boolean;
  readonly play: DailyPlay;
}

export interface LeaderboardStore {
  /** Records `entry` unless its account already played `dateISO`; either way returns the play that counts. */
  submitScore(dateISO: string, entry: DailySubmission): Promise<DailySubmitResult>;
  /** Top MAX_LEADERBOARD_SIZE wallet-linked plays for `dateISO`: score desc, earlier submission first on ties. `viewerId`'s row gets `me`. */
  getLeaderboard(dateISO: string, viewerId?: string): Promise<LeaderboardEntry[]>;
  /** Every day (ISO "YYYY-MM-DD") `playerId` (an accountId) played, unordered - GET /daily/streak's input. */
  getPlayedDates(playerId: string): Promise<string[]>;
}

const MAX_LEADERBOARD_SIZE = 50;

function toEntry(play: LeaderboardEntry): LeaderboardEntry {
  return {
    nickname: play.nickname,
    score: play.score,
    callsToBingo: play.callsToBingo,
    ...(play.wallet ? { wallet: play.wallet } : {}),
  };
}

function createInMemoryLeaderboardStore(): LeaderboardStore {
  const playsByDate = new Map<string, Map<string, DailyPlay>>();

  return {
    async submitScore(dateISO, entry) {
      let day = playsByDate.get(dateISO);
      if (!day) {
        day = new Map();
        playsByDate.set(dateISO, day);
      }
      const existing = day.get(entry.accountId);
      if (existing) return { inserted: false, play: existing };

      const play: DailyPlay = { ...toEntry(entry), board: [...entry.board] };
      day.set(entry.accountId, play);
      return { inserted: true, play };
    },

    async getLeaderboard(dateISO, viewerId) {
      // Map keeps insertion order and sort is stable, so ties rank by who submitted first.
      // ponytail: the wallet the play was submitted with; a guest who links later stays off that day's board here (Postgres reads the live one).
      return Array.from(playsByDate.get(dateISO) ?? [], ([accountId, play]) =>
        accountId === viewerId ? { ...toEntry(play), me: true as const } : toEntry(play),
      )
        .filter((entry) => entry.wallet !== undefined)
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_LEADERBOARD_SIZE);
    },

    async getPlayedDates(playerId) {
      return Array.from(playsByDate)
        .filter(([, day]) => day.has(playerId))
        .map(([date]) => date);
    },
  };
}

interface DailyScoreRow {
  readonly nickname: string;
  readonly score: number;
  readonly calls_to_bingo: number;
  readonly board: number[] | null;
  /** Only selected by getLeaderboard (joined from players). */
  readonly wallet?: string | null;
}

function createPostgresLeaderboardStore(pg: Pool): LeaderboardStore {
  return {
    async submitScore(dateISO, entry) {
      const inserted = await pg.query(
        `INSERT INTO daily_scores (date, player_id, nickname, score, calls_to_bingo, board)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (date, player_id) DO NOTHING`,
        [dateISO, entry.accountId, entry.nickname, entry.score, entry.callsToBingo, entry.board],
      );
      if (inserted.rowCount === 1) return { inserted: true, play: { ...toEntry(entry), board: entry.board } };

      const stored = await pg.query<DailyScoreRow>(
        `SELECT nickname, score, calls_to_bingo, board FROM daily_scores WHERE date = $1 AND player_id = $2`,
        [dateISO, entry.accountId],
      );
      const row = stored.rows[0]!;
      return {
        inserted: false,
        play: { nickname: row.nickname, score: row.score, callsToBingo: row.calls_to_bingo, board: row.board },
      };
    },

    async getLeaderboard(dateISO, viewerId) {
      // Guests and banned accounts drop off (like the BP leaderboard); a back office rename shows on today's entry too.
      const result = await pg.query<DailyScoreRow & { readonly me: boolean | null }>(
        `SELECT CASE WHEN p.nickname_pinned THEN p.nickname ELSE d.nickname END AS nickname,
                d.score, d.calls_to_bingo, p.wallet, d.player_id = $3 AS me FROM daily_scores d
         LEFT JOIN players p ON p.id = d.player_id
         WHERE d.date = $1 AND p.wallet IS NOT NULL AND p.banned_at IS NULL ORDER BY d.score DESC, d.submitted_at ASC LIMIT $2`,
        [dateISO, MAX_LEADERBOARD_SIZE, viewerId ?? null],
      );
      return result.rows.map((row) => ({
        nickname: row.nickname,
        score: row.score,
        callsToBingo: row.calls_to_bingo,
        ...(row.wallet ? { wallet: row.wallet } : {}),
        ...(row.me ? { me: true } : {}),
      }));
    },

    async getPlayedDates(playerId) {
      // `date` is a text column holding the server's own "YYYY-MM-DD", so it needs no parsing.
      const result = await pg.query<{ date: string }>(`SELECT DISTINCT date FROM daily_scores WHERE player_id = $1`, [
        playerId,
      ]);
      return result.rows.map((row) => row.date);
    },
  };
}

/** Picks the Postgres-backed store when `pg` (default: db/pool.ts's module-level pool) is set, else the in-memory one. */
export function createLeaderboardStore(pg: Pool | undefined = defaultPool): LeaderboardStore {
  return pg ? createPostgresLeaderboardStore(pg) : createInMemoryLeaderboardStore();
}

/** The process-wide store api/http.ts uses unless a test injects its own. */
export const sharedLeaderboardStore: LeaderboardStore = createLeaderboardStore();
