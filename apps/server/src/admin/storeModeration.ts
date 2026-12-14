/** Moderation: matches, review flags, Plaza posts and clubs. */
import type { AdminFlagStatus, AdminPlazaRow, PlazaMessage } from "@thebingofi/protocol";

import { encodeTimeCursor } from "./validate.ts";
import type { AdminStore } from "./store.ts";
import {
  PAGE_SIZE,
  notFound,
  conflict,
  timeCursorClause,
  microsOf,
  page,
  type MatchSqlRow,
  MATCH_SELECT,
  withParticipants,
  type FlagSqlRow,
  FLAG_SELECT,
  toFlagRow,
  type ClubSqlRow,
  CLUB_SELECT,
  toClubRow,
  type StoreBase,
} from "./storeShared.ts";

export function moderationOps({
  pool,
  write,
}: StoreBase): Pick<
  AdminStore,
  | "listMatches"
  | "listFlags"
  | "resolveFlag"
  | "listPlaza"
  | "deletePlaza"
  | "unhidePlaza"
  | "listClubs"
  | "renameClub"
  | "deleteClub"
> {
  return {
    async listMatches(account, cursor) {
      const { rows } = await pool.query<MatchSqlRow>(MATCH_SELECT, [
        account,
        cursor?.micros ?? null,
        cursor?.id ?? null,
        PAGE_SIZE + 1,
      ]);
      const pageRows = rows.slice(0, PAGE_SIZE);
      const last = pageRows.at(-1);
      return {
        matches: await withParticipants(pool, pageRows),
        nextCursor: rows.length > PAGE_SIZE && last ? encodeTimeCursor(last.cursor_us, last.id) : null,
      };
    },

    async listFlags(status, cursor) {
      const { rows } = await pool.query<FlagSqlRow>(
        `${FLAG_SELECT}
         WHERE ($1::text IS NULL OR f.status = $1) AND ($2::bigint IS NULL OR f.id < $2::bigint)
         ORDER BY f.id DESC LIMIT $3`,
        [status, cursor, PAGE_SIZE + 1],
      );
      const { items, nextCursor } = page(rows, toFlagRow, (row) => row.id);
      return { flags: items, nextCursor };
    },

    resolveFlag(admin, id, status) {
      return write(admin, "flag.resolve", id, async (client, now) => {
        const { rows } = await client.query<{ account_id: string; kind: string; status: AdminFlagStatus }>(
          `SELECT account_id, kind, status FROM account_flags WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!rows[0]) throw notFound("Flag not found");
        await client.query(`UPDATE account_flags SET status = $2, resolved_at = $3, resolved_by = $4 WHERE id = $1`, [
          id,
          status,
          now,
          admin,
        ]);
        const flag = await client.query<FlagSqlRow>(`${FLAG_SELECT} WHERE f.id = $1`, [id]);
        return {
          result: toFlagRow(flag.rows[0]!),
          detail: { status, previousStatus: rows[0].status, accountId: rows[0].account_id, kind: rows[0].kind },
        };
      });
    },

    async listPlaza(cursor) {
      const { rows } = await pool.query<{
        id: string;
        nickname: string;
        text: string;
        skill_id: number | null;
        reply_to: string | null;
        attachment: PlazaMessage["attachment"] | null;
        created_at: Date;
        cursor_us: string;
        player_id: string | null;
        account_wallet: string | null;
        account_nickname: string | null;
        hidden: boolean;
        reports: number;
      }>(
        `SELECT m.id, m.nickname, m.text, m.skill_id, m.reply_to, m.attachment, m.created_at,
                ${microsOf("m.created_at")} AS cursor_us,
                m.player_id, p.wallet AS account_wallet, p.nickname AS account_nickname,
                m.hidden_at IS NOT NULL AS hidden,
                (SELECT count(*)::int FROM plaza_reports r WHERE r.message_id = m.id) AS reports
         FROM plaza_messages m LEFT JOIN players p ON p.id = m.player_id
         WHERE ${timeCursorClause("m.created_at", "m.id", 1, 2)}
         ORDER BY m.created_at DESC, m.id DESC LIMIT $3`,
        [cursor?.micros ?? null, cursor?.id ?? null, PAGE_SIZE + 1],
      );
      const { items, nextCursor } = page(
        rows,
        (row): AdminPlazaRow => {
          // Same legacy skillId -> attachment normalization as plaza/plaza.ts.
          const attachment =
            row.attachment ?? (row.skill_id === null ? undefined : { kind: "skill" as const, skillId: row.skill_id });
          return {
            id: row.id,
            nickname: row.nickname,
            text: row.text,
            ...(row.skill_id === null ? {} : { skillId: row.skill_id }),
            ...(row.reply_to === null ? {} : { replyTo: row.reply_to }),
            at: row.created_at.getTime(),
            ...(attachment === undefined ? {} : { attachment }),
            accountId: row.player_id,
            accountWallet: row.account_wallet,
            accountNickname: row.account_nickname,
            hidden: row.hidden,
            reports: row.reports,
          };
        },
        (row) => encodeTimeCursor(row.cursor_us, row.id),
      );
      return { messages: items, nextCursor };
    },

    deletePlaza(admin, id) {
      return write(admin, "plaza.delete", id, async (client) => {
        const { rows } = await client.query<{ id: string; player_id: string | null; nickname: string; text: string }>(
          `DELETE FROM plaza_messages WHERE id = $1 OR reply_to = $1 RETURNING id, player_id, nickname, text`,
          [id],
        );
        const target = rows.find((row) => row.id === id);
        if (!target) throw notFound("Plaza message not found");
        const ids = rows.map((row) => row.id);
        await client.query(`DELETE FROM plaza_reports WHERE message_id = ANY($1::uuid[])`, [ids]);
        return {
          result: { deleted: rows.length, ids },
          detail: {
            accountId: target.player_id,
            nickname: target.nickname,
            text: target.text,
            replies: rows.length - 1,
          },
        };
      });
    },

    unhidePlaza(admin, id) {
      return write(admin, "plaza.unhide", id, async (client) => {
        const shown = await client.query(`UPDATE plaza_messages SET hidden_at = NULL WHERE id = $1`, [id]);
        if (shown.rowCount === 0) throw notFound("Plaza message not found");
        // Cleared, or the next report would hide it again at once.
        const cleared = await client.query(`DELETE FROM plaza_reports WHERE message_id = $1`, [id]);
        const reportsCleared = cleared.rowCount ?? 0;
        return { result: { reportsCleared }, detail: { reportsCleared } };
      });
    },

    async listClubs() {
      const { rows } = await pool.query<ClubSqlRow>(`${CLUB_SELECT} ORDER BY c.created_at DESC, c.id LIMIT 500`);
      return { clubs: rows.map(toClubRow) };
    },

    renameClub(admin, id, name, tag) {
      return write(admin, "club.rename", id, async (client) => {
        const { rows } = await client.query<{ name: string; tag: string; created_at: Date }>(
          `SELECT name, tag, created_at FROM clubs WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const before = rows[0];
        if (!before) throw notFound("Club not found");
        try {
          await client.query(`UPDATE clubs SET name = $2, tag = $3 WHERE id = $1`, [id, name, tag]);
        } catch (err) {
          if ((err as { code?: string }).code !== "23505") throw err;
          if ((err as { constraint?: string }).constraint === "clubs_tag_key") {
            throw conflict("Another club has that tag", "CLUB_TAG_TAKEN");
          }
          throw conflict("Another club has that name", "CLUB_NAME_TAKEN");
        }
        // The club's own feed cards (social/activityStore.ts's clubFeed) take the new name too.
        await client.query(
          `UPDATE activity_events SET data = data || jsonb_build_object('club', $3::text, 'tag', $4::text)
           WHERE data->>'kind' IN ('club_joined', 'club_goal') AND data->>'tag' = $1 AND created_at >= $2`,
          [before.tag, before.created_at, name, tag],
        );
        const club = await client.query<ClubSqlRow>(`${CLUB_SELECT} WHERE c.id = $1`, [id]);
        return {
          result: toClubRow(club.rows[0]!),
          detail: { from: { name: before.name, tag: before.tag }, to: { name, tag } },
        };
      });
    },

    deleteClub(admin, id) {
      return write(admin, "club.delete", id, async (client) => {
        const { rows } = await client.query<{ name: string; tag: string; created_at: Date }>(
          `SELECT name, tag, created_at FROM clubs WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const club = rows[0];
        if (!club) throw notFound("Club not found");
        const members = await client.query(`DELETE FROM club_members WHERE club_id = $1`, [id]);
        await client.query(`DELETE FROM clubs WHERE id = $1`, [id]);
        const cards = await client.query(
          `DELETE FROM activity_events
           WHERE data->>'kind' IN ('club_joined', 'club_goal') AND data->>'tag' = $1 AND created_at >= $2`,
          [club.tag, club.created_at],
        );
        const count = members.rowCount ?? 0;
        return {
          result: { members: count },
          detail: { name: club.name, tag: club.tag, members: count, cardsRemoved: cards.rowCount ?? 0 },
        };
      });
    },
  };
}
