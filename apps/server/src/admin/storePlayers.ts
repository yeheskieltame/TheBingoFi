/** Players: search, detail, bans, point adjustments and renames. */
import { randomUUID } from "node:crypto";
import { levelForXp } from "@thebingofi/engine/progression";
import type { PointsKind, PointsLedgerEntryView } from "@thebingofi/protocol";

import { encodeTimeCursor, escapeLike, isUuid, MAX_POINTS_BALANCE } from "./validate.ts";
import type { AdminStore } from "./store.ts";
import {
  PAGE_SIZE,
  DETAIL_LEDGER_LIMIT,
  DETAIL_MATCH_LIMIT,
  DETAIL_FLAG_LIMIT,
  notFound,
  conflict,
  iso,
  timeCursorClause,
  page,
  runningSeason,
  type PlayerSqlRow,
  PLAYER_SELECT,
  toPlayerRow,
  playerRow,
  type MatchSqlRow,
  MATCH_SELECT,
  withParticipants,
  type FlagSqlRow,
  FLAG_SELECT,
  toFlagRow,
  type StoreBase,
} from "./storeShared.ts";

export function playerOps({
  pool,
  write,
}: StoreBase): Pick<AdminStore, "listPlayers" | "getPlayer" | "ban" | "unban" | "adjustPoints" | "rename"> {
  return {
    async listPlayers(q, cursor) {
      const season = await runningSeason(pool);
      const { rows } = await pool.query<PlayerSqlRow>(
        `${PLAYER_SELECT}
         WHERE ($2::text IS NULL
                OR p.nickname ILIKE $3 ESCAPE '\\'
                OR p.wallet LIKE $4 ESCAPE '\\'
                OR p.id = $5::uuid)
           AND ${timeCursorClause("p.created_at", "p.id", 6, 7)}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $8`,
        [
          season,
          q,
          q === null ? null : `%${escapeLike(q)}%`,
          q === null ? null : `${escapeLike(q.toLowerCase())}%`,
          q !== null && isUuid(q) ? q.toLowerCase() : null,
          cursor?.micros ?? null,
          cursor?.id ?? null,
          PAGE_SIZE + 1,
        ],
      );
      const { items, nextCursor } = page(rows, toPlayerRow, (row) => encodeTimeCursor(row.cursor_us, row.id));
      return { players: items, nextCursor };
    },

    async getPlayer(id) {
      const player = await playerRow(pool, id);
      const season = await runningSeason(pool);
      const progression = await pool.query<{ xp: number; wins: number; matches_played: number }>(
        `SELECT xp, wins, matches_played FROM progression WHERE player_id = $1`,
        [id],
      );
      const xp = progression.rows[0]?.xp ?? 0;
      const ledger = await pool.query<{
        id: string;
        delta: number;
        kind: PointsKind;
        reason: string | null;
        created_at: Date;
      }>(
        `SELECT id::text AS id, delta, kind, reason, created_at FROM points_ledger
         WHERE account_id = $1 AND season_id = $2
         ORDER BY points_ledger.created_at DESC, points_ledger.id DESC LIMIT $3`,
        [id, season, DETAIL_LEDGER_LIMIT],
      );
      const matches = await pool.query<MatchSqlRow>(MATCH_SELECT, [id, null, null, DETAIL_MATCH_LIMIT]);
      const flags = await pool.query<FlagSqlRow>(`${FLAG_SELECT} WHERE f.account_id = $1 ORDER BY f.id DESC LIMIT $2`, [
        id,
        DETAIL_FLAG_LIMIT,
      ]);
      return {
        player,
        progression: {
          xp,
          ...levelForXp(xp),
          seasonPoints: player.seasonBalance,
          wins: progression.rows[0]?.wins ?? 0,
          matchesPlayed: progression.rows[0]?.matches_played ?? 0,
        },
        ledger: ledger.rows.map((row): PointsLedgerEntryView => ({
          id: row.id,
          delta: row.delta,
          kind: row.kind,
          ...(row.reason === null ? {} : { reason: row.reason }),
          createdAt: iso(row.created_at),
        })),
        matches: await withParticipants(pool, matches.rows),
        flags: flags.rows.map(toFlagRow),
      };
    },

    ban(admin, id, reason) {
      return write(admin, "player.ban", id, async (client, now) => {
        const updated = await client.query(
          `UPDATE players SET banned_at = coalesce(banned_at, $2), ban_reason = $3 WHERE id = $1`,
          [id, now, reason],
        );
        if (updated.rowCount === 0) throw notFound("Player not found");
        return { result: await playerRow(client, id), detail: { reason } };
      });
    },

    unban(admin, id) {
      return write(admin, "player.unban", id, async (client) => {
        const { rows } = await client.query<{ ban_reason: string | null }>(
          `SELECT ban_reason FROM players WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!rows[0]) throw notFound("Player not found");
        await client.query(`UPDATE players SET banned_at = NULL, ban_reason = NULL WHERE id = $1`, [id]);
        return { result: await playerRow(client, id), detail: { previousReason: rows[0].ban_reason } };
      });
    },

    adjustPoints(admin, id, delta, reason) {
      return write(admin, "player.points", id, async (client, now) => {
        // Account row first, then the balance row: the per-account lock order.
        const { rows } = await client.query<{ wallet: string | null }>(
          `SELECT wallet FROM players WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!rows[0]) throw notFound("Player not found");
        if (rows[0].wallet === null) {
          throw conflict("Bingo Points only accrue to accounts with a linked wallet", "WALLET_NOT_LINKED");
        }
        // FOR SHARE holds off a concurrent season rollover until this row lands.
        const season = await runningSeason(client, " FOR SHARE");
        if (season === null) throw conflict("No season is running");

        await client.query(
          `INSERT INTO points_balances (account_id, season_id, balance) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING`,
          [id, season],
        );
        const balance = await client.query<{ balance: number }>(
          `SELECT balance FROM points_balances WHERE account_id = $1 AND season_id = $2 FOR UPDATE`,
          [id, season],
        );
        const next = balance.rows[0]!.balance + delta;
        if (next < 0) throw conflict(`The balance can't go below 0 (current balance ${balance.rows[0]!.balance})`);
        if (next > MAX_POINTS_BALANCE) {
          throw conflict(
            `The balance can't go above ${MAX_POINTS_BALANCE} (current balance ${balance.rows[0]!.balance})`,
          );
        }

        const sourceId = `admin:${randomUUID()}`;
        await client.query(
          `INSERT INTO points_ledger (account_id, season_id, delta, kind, source_id, reason, created_at)
           VALUES ($1, $2, $3, 'admin_adjust', $4, $5, $6)`,
          [id, season, delta, sourceId, reason, now],
        );
        await client.query(
          `UPDATE points_balances SET balance = balance + $3 WHERE account_id = $1 AND season_id = $2`,
          [id, season, delta],
        );
        return {
          result: await playerRow(client, id),
          detail: { delta, reason, seasonId: season, sourceId, balance: next },
        };
      });
    },

    rename(admin, id, nickname) {
      return write(admin, nickname === null ? "player.unpin" : "player.rename", id, async (client) => {
        const { rows } = await client.query<{ nickname: string | null }>(
          `SELECT nickname FROM players WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!rows[0]) throw notFound("Player not found");
        if (nickname === null) {
          // The stored name stays until the player's next match replaces it (points/postgresPointsStore.ts).
          await client.query(`UPDATE players SET nickname_pinned = false WHERE id = $1`, [id]);
          return { result: await playerRow(client, id), detail: { nickname: rows[0].nickname } };
        }
        // Pinned: rooms, the Plaza, clubs and the Daily board show this name from now on, and the
        // account's earlier posts and feed cards take it too (a rename is usually about a bad name).
        // ponytail: names other players' cards mention in their data (opponents) keep the old one.
        await client.query(`UPDATE players SET nickname = $2, nickname_pinned = true WHERE id = $1`, [id, nickname]);
        await client.query(`UPDATE club_members SET nickname = $2 WHERE account_id = $1`, [id, nickname]);
        await client.query(`UPDATE plaza_messages SET nickname = $2 WHERE player_id = $1`, [id, nickname]);
        await client.query(`UPDATE activity_events SET nickname = $2 WHERE account_id = $1`, [id, nickname]);
        return { result: await playerRow(client, id), detail: { from: rows[0].nickname, to: nickname } };
      });
    },
  };
}
