/**
 * Clubs: up to CLUB_MAX_MEMBERS players, one club each, with a shared weekly
 * goal (every member's wins count) and a Club Battle score (the wins of its
 * CLUB_TOP_N best members, so a big club can't win on headcount alone). A
 * "win" is whatever realtime/server.ts reports through recordWin - BINGOs
 * against players or a VS Bot of Lv5 and up. Weeks are ISO weeks
 * ("2026-W42", engine quest's periodKeyFor).
 *
 * Two backends behind one interface, like referral/referralStore.ts. Account
 * ids stay inside: views mark the viewer with `me` instead.
 * // ponytail: in-memory backend resets on restart; only Postgres persists.
 */
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

import type { ClubDetail, ClubMemberView, ClubSummary } from "@thebingofi/protocol";

import { pool as defaultPool } from "../db/pool.ts";
import { serverError } from "../errors.ts";
import { containsBlockedWord } from "./moderation.ts";
import { unprintableReason } from "./nickname.ts";

export const CLUB_MAX_MEMBERS = 30;
export const CLUB_TOP_N = 10;
const LIST_LIMIT = 50;

/** The weekly win goal for a club of `members`: 5 each, between 10 and 100. */
export function weeklyGoal(members: number): number {
  return Math.min(100, Math.max(10, members * 5));
}

/**
 * 3-24 letters (any script), digits, spaces, `_` or `-`, and nothing the word
 * filter would mask. NFKC first, so a full-width copy of a name is the same
 * name (and taken); blank-looking letters (Hangul fillers) and Latin mixed
 * with Cyrillic/Greek look-alikes are refused (social/nickname.ts).
 */
export function validateClubName(value: unknown): string {
  const name = typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/g, " ") : "";
  if (!/^[\p{L}\p{N} _-]{3,24}$/u.test(name) || unprintableReason(name, "name") || containsBlockedWord(name)) {
    throw serverError("INVALID_CLUB_NAME", "Club names are 3-24 letters, digits, spaces, _ or -");
  }
  return name;
}

/** 2-4 letters or digits, stored upper-case. */
export function validateClubTag(value: unknown): string {
  const tag = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{2,4}$/.test(tag) || containsBlockedWord(tag)) {
    throw serverError("INVALID_CLUB_NAME", "Club tags are 2-4 letters or digits");
  }
  return tag;
}

export interface ClubMemberInput {
  readonly accountId: string;
  readonly nickname: string;
  /** Only the in-memory backend uses it; Postgres joins the current wallet. */
  readonly wallet?: string;
}

export interface WinResult {
  readonly name: string;
  readonly tag: string;
  readonly target: number;
  /** This win is the one that reached the weekly goal. */
  readonly reachedGoal: boolean;
}

export interface ClubStore {
  clubOf(accountId: string): Promise<string | undefined>;
  /** Throws ALREADY_IN_CLUB / CLUB_NAME_TAKEN. Returns the new club's id. */
  create(member: ClubMemberInput, name: string, tag: string): Promise<string>;
  /** Throws NOT_FOUND / ALREADY_IN_CLUB / CLUB_FULL. */
  join(member: ClubMemberInput, clubId: string): Promise<void>;
  /** Throws NOT_IN_CLUB. The oldest member inherits an owner's club; an empty club closes. */
  leave(accountId: string): Promise<void>;
  /** This week's standings, best first. */
  list(week: string): Promise<ClubSummary[]>;
  detail(clubId: string, week: string, viewerId: string | undefined): Promise<ClubDetail | undefined>;
  memberIds(clubId: string): Promise<string[]>;
  /** Credits one win to the account's club for `week`; undefined when they're in no club. */
  recordWin(accountId: string, week: string): Promise<WinResult | undefined>;
}

function topScore(wins: readonly number[]): number {
  return [...wins]
    .sort((a, b) => b - a)
    .slice(0, CLUB_TOP_N)
    .reduce((sum, w) => sum + w, 0);
}

// -- in-memory ----------------------------------------------------------------

interface MemClub {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  ownerId: string;
  readonly createdAt: number;
}

interface MemMember extends ClubMemberInput {
  readonly clubId: string;
  readonly joinedAt: number;
}

function createInMemoryClubStore(): ClubStore {
  const clubs = new Map<string, MemClub>();
  const members = new Map<string, MemMember>();
  /** `${clubId}|${accountId}|${week}` -> wins */
  const wins = new Map<string, number>();
  let clock = 0; // ponytail: a counter, so join order is strict even within one millisecond

  const roster = (clubId: string) => [...members.values()].filter((m) => m.clubId === clubId);
  const winsOf = (clubId: string, accountId: string, week: string) => wins.get(`${clubId}|${accountId}|${week}`) ?? 0;
  const weekWins = (clubId: string, week: string) =>
    [...wins.entries()].filter(([key]) => key.startsWith(`${clubId}|`) && key.endsWith(`|${week}`)).map(([, n]) => n);

  function standings(week: string): ClubSummary[] {
    return [...clubs.values()]
      .map((c) => ({ c, score: topScore(weekWins(c.id, week)) }))
      .sort((a, b) => b.score - a.score || a.c.createdAt - b.c.createdAt)
      .slice(0, LIST_LIMIT)
      .map(({ c, score }, i) => ({
        id: c.id,
        name: c.name,
        tag: c.tag,
        members: roster(c.id).length,
        score,
        rank: i + 1,
      }));
  }

  return {
    async clubOf(accountId) {
      return members.get(accountId)?.clubId;
    },
    async create(member, name, tag) {
      if (members.has(member.accountId)) throw serverError("ALREADY_IN_CLUB", "Leave your club first");
      for (const c of clubs.values()) {
        if (c.name.toLowerCase() === name.toLowerCase() || c.tag === tag) {
          throw serverError("CLUB_NAME_TAKEN", "That club name or tag is taken");
        }
      }
      const id = randomUUID();
      clubs.set(id, { id, name, tag, ownerId: member.accountId, createdAt: ++clock });
      members.set(member.accountId, { ...member, clubId: id, joinedAt: ++clock });
      return id;
    },
    async join(member, clubId) {
      if (!clubs.has(clubId)) throw serverError("NOT_FOUND", "No such club");
      if (members.has(member.accountId)) throw serverError("ALREADY_IN_CLUB", "Leave your club first");
      if (roster(clubId).length >= CLUB_MAX_MEMBERS) throw serverError("CLUB_FULL", "That club is full");
      members.set(member.accountId, { ...member, clubId, joinedAt: ++clock });
    },
    async leave(accountId) {
      const member = members.get(accountId);
      if (!member) throw serverError("NOT_IN_CLUB", "You are not in a club");
      members.delete(accountId);
      const club = clubs.get(member.clubId)!;
      const rest = roster(club.id).sort((a, b) => a.joinedAt - b.joinedAt);
      if (rest.length === 0) clubs.delete(club.id);
      else if (club.ownerId === accountId) club.ownerId = rest[0]!.accountId;
    },
    async list(week) {
      return standings(week);
    },
    async detail(clubId, week, viewerId) {
      const club = clubs.get(clubId);
      if (!club) return undefined;
      const summary = standings(week).find((s) => s.id === clubId) ?? {
        id: club.id,
        name: club.name,
        tag: club.tag,
        members: roster(clubId).length,
        score: topScore(weekWins(clubId, week)),
        rank: clubs.size,
      };
      const list: ClubMemberView[] = roster(clubId)
        .sort(
          (a, b) => winsOf(clubId, b.accountId, week) - winsOf(clubId, a.accountId, week) || a.joinedAt - b.joinedAt,
        )
        .map((m) => ({
          nickname: m.nickname,
          ...(m.wallet ? { wallet: m.wallet } : {}),
          wins: winsOf(clubId, m.accountId, week),
          owner: m.accountId === club.ownerId,
          me: m.accountId === viewerId,
        }));
      const progress = weekWins(clubId, week).reduce((sum, w) => sum + w, 0);
      return { ...summary, goal: { target: weeklyGoal(list.length), progress }, roster: list };
    },
    async memberIds(clubId) {
      return roster(clubId).map((m) => m.accountId);
    },
    async recordWin(accountId, week) {
      const member = members.get(accountId);
      if (!member) return undefined;
      const club = clubs.get(member.clubId)!;
      const key = `${club.id}|${accountId}|${week}`;
      wins.set(key, (wins.get(key) ?? 0) + 1);
      const target = weeklyGoal(roster(club.id).length);
      const progress = weekWins(club.id, week).reduce((sum, w) => sum + w, 0);
      return { name: club.name, tag: club.tag, target, reachedGoal: progress === target };
    },
  };
}

// -- Postgres -----------------------------------------------------------------

const UNIQUE_VIOLATION = "23505";
const NOT_A_UUID = "22P02";

const STANDINGS = `
  SELECT c.id, c.name, c.tag,
         (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS members,
         COALESCE((SELECT sum(t.wins)::int FROM (
           SELECT wins FROM club_wins w WHERE w.club_id = c.id AND w.week = $1 ORDER BY wins DESC LIMIT ${CLUB_TOP_N}) t), 0) AS score
  FROM clubs c
  ORDER BY score DESC, c.created_at ASC`;

interface SummaryRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
  readonly score: number;
}

function createPostgresClubStore(pg: Pool): ClubStore {
  async function standings(week: string): Promise<ClubSummary[]> {
    const { rows } = await pg.query<SummaryRow>(STANDINGS, [week]);
    return rows.map((row, i) => ({ ...row, rank: i + 1 }));
  }

  return {
    async clubOf(accountId) {
      const { rows } = await pg.query<{ club_id: string }>(`SELECT club_id FROM club_members WHERE account_id = $1`, [
        accountId,
      ]);
      return rows[0]?.club_id;
    },

    async create(member, name, tag) {
      const client = await pg.connect();
      try {
        await client.query("BEGIN");
        const id = randomUUID();
        await client.query(`INSERT INTO clubs (id, name, tag, owner_id) VALUES ($1, $2, $3, $4)`, [
          id,
          name,
          tag,
          member.accountId,
        ]);
        await client.query(`INSERT INTO club_members (account_id, club_id, nickname) VALUES ($1, $2, $3)`, [
          member.accountId,
          id,
          member.nickname,
        ]);
        await client.query("COMMIT");
        return id;
      } catch (err) {
        await client.query("ROLLBACK");
        if ((err as { code?: string; constraint?: string }).code === UNIQUE_VIOLATION) {
          const constraint = (err as { constraint?: string }).constraint;
          throw constraint === "club_members_pkey"
            ? serverError("ALREADY_IN_CLUB", "Leave your club first")
            : serverError("CLUB_NAME_TAKEN", "That club name or tag is taken");
        }
        throw err;
      } finally {
        client.release();
      }
    },

    async join(member, clubId) {
      let size: number | undefined;
      try {
        const { rows } = await pg.query<{ n: number }>(
          `SELECT (SELECT count(*)::int FROM club_members WHERE club_id = c.id) AS n FROM clubs c WHERE c.id = $1`,
          [clubId],
        );
        size = rows[0]?.n;
      } catch (err) {
        if ((err as { code?: string }).code !== NOT_A_UUID) throw err;
      }
      if (size === undefined) throw serverError("NOT_FOUND", "No such club");
      if (size >= CLUB_MAX_MEMBERS) throw serverError("CLUB_FULL", "That club is full");
      const inserted = await pg.query(
        `INSERT INTO club_members (account_id, club_id, nickname) VALUES ($1, $2, $3) ON CONFLICT (account_id) DO NOTHING`,
        [member.accountId, clubId, member.nickname],
      );
      if (inserted.rowCount === 0) throw serverError("ALREADY_IN_CLUB", "Leave your club first");
    },

    async leave(accountId) {
      const client = await pg.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query<{ club_id: string }>(
          `DELETE FROM club_members WHERE account_id = $1 RETURNING club_id`,
          [accountId],
        );
        const clubId = rows[0]?.club_id;
        if (!clubId) throw serverError("NOT_IN_CLUB", "You are not in a club");
        const heir = await client.query<{ account_id: string }>(
          `SELECT account_id FROM club_members WHERE club_id = $1 ORDER BY joined_at ASC LIMIT 1`,
          [clubId],
        );
        if (heir.rows[0]) {
          await client.query(`UPDATE clubs SET owner_id = $2 WHERE id = $1 AND owner_id = $3`, [
            clubId,
            heir.rows[0].account_id,
            accountId,
          ]);
        } else {
          await client.query(`DELETE FROM clubs WHERE id = $1`, [clubId]);
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },

    async list(week) {
      return (await standings(week)).slice(0, LIST_LIMIT);
    },

    async detail(clubId, week, viewerId) {
      const summary = (await standings(week)).find((s) => s.id === clubId);
      if (!summary) return undefined;
      const { rows } = await pg.query<{
        account_id: string;
        nickname: string;
        wallet: string | null;
        wins: number;
        owner: boolean;
      }>(
        `SELECT m.account_id, m.nickname, p.wallet, COALESCE(w.wins, 0) AS wins, (c.owner_id = m.account_id) AS owner
         FROM club_members m
         JOIN players p ON p.id = m.account_id
         JOIN clubs c ON c.id = m.club_id
         LEFT JOIN club_wins w ON w.club_id = m.club_id AND w.account_id = m.account_id AND w.week = $2
         WHERE m.club_id = $1
         ORDER BY wins DESC, m.joined_at ASC`,
        [clubId, week],
      );
      const progress = await pg.query<{ n: number }>(
        `SELECT COALESCE(sum(wins), 0)::int AS n FROM club_wins WHERE club_id = $1 AND week = $2`,
        [clubId, week],
      );
      return {
        ...summary,
        goal: { target: weeklyGoal(rows.length), progress: progress.rows[0]!.n },
        roster: rows.map((row) => ({
          nickname: row.nickname,
          ...(row.wallet ? { wallet: row.wallet } : {}),
          wins: row.wins,
          owner: row.owner,
          me: row.account_id === viewerId,
        })),
      };
    },

    async memberIds(clubId) {
      const { rows } = await pg.query<{ account_id: string }>(
        `SELECT account_id FROM club_members WHERE club_id = $1`,
        [clubId],
      );
      return rows.map((row) => row.account_id);
    },

    async recordWin(accountId, week) {
      const { rows } = await pg.query<{ club_id: string; name: string; tag: string; members: number }>(
        `SELECT c.id AS club_id, c.name, c.tag, (SELECT count(*)::int FROM club_members x WHERE x.club_id = c.id) AS members
         FROM club_members m JOIN clubs c ON c.id = m.club_id WHERE m.account_id = $1`,
        [accountId],
      );
      const club = rows[0];
      if (!club) return undefined;
      await pg.query(
        `INSERT INTO club_wins (club_id, account_id, week, wins) VALUES ($1, $2, $3, 1)
         ON CONFLICT (club_id, account_id, week) DO UPDATE SET wins = club_wins.wins + 1`,
        [club.club_id, accountId, week],
      );
      const progress = await pg.query<{ n: number }>(
        `SELECT COALESCE(sum(wins), 0)::int AS n FROM club_wins WHERE club_id = $1 AND week = $2`,
        [club.club_id, week],
      );
      const target = weeklyGoal(club.members);
      return { name: club.name, tag: club.tag, target, reachedGoal: progress.rows[0]!.n === target };
    },
  };
}

/** Postgres when `pg` (default: db/pool.ts's pool) is set, else in-memory. */
export function createClubStore(pg: Pool | null | undefined = defaultPool): ClubStore {
  return pg ? createPostgresClubStore(pg) : createInMemoryClubStore();
}
