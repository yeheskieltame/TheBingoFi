/**
 * Clubs: up to CLUB_MAX_MEMBERS players, one club each, with a shared weekly
 * goal (every member's wins count) and a Club Battle score (the wins of its
 * CLUB_TOP_N best members, so a big club can't win on headcount alone). A
 * "win" is whatever realtime/server.ts reports through recordWin - BINGOs
 * against players or a VS Bot of Lv5 and up, the bot ones at most
 * CLUB_BOT_WINS_PER_DAY per account and UTC day. Weeks are ISO weeks
 * ("2026-W42", engine quest's periodKeyFor).
 *
 * Only current members count: the score, the goal's progress and the roster
 * all sum the same people, so a player who leaves takes their wins with them
 * (they come back if they rejoin the same week). The goal is sealed by the
 * first win that meets it: that win posts the club_goal card, once per club
 * and week, and the target it was met at stays the week's goal.
 *
 * Postgres serializes everything that changes one club (join, leave, a win)
 * on that club's row lock, so the member cap, the hand-over of ownership and
 * the goal hold under concurrent requests.
 *
 * Two backends behind one interface, like referral/referralStore.ts. Account
 * ids stay inside: views mark the viewer with `me` instead.
 * // ponytail: in-memory backend resets on restart; only Postgres persists.
 */
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type { ClubDetail, ClubMemberView, ClubSummary } from "@thebingofi/protocol";

import { pool as defaultPool } from "../db/pool.ts";
import { serverError } from "../errors.ts";
import { containsBlockedWord, containsReservedName, posesAsLatin } from "./moderation.ts";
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
 * name (and taken), except on Korean: NFKC turns a compatibility jamo (ㅋ) into
 * a leading consonant that renders broken on its own, so Hangul only gets NFC.
 * Blank-looking letters (Hangul fillers), Latin mixed with Cyrillic/Greek
 * look-alikes (social/nickname.ts) and an all-look-alike Cyrillic/Greek name
 * that reads as a Latin one ("Сосо" for "Coco", posesAsLatin) are refused, and
 * so is a name that poses as staff or the game, like a nickname.
 */
export function validateClubName(value: unknown): string {
  const name =
    typeof value === "string"
      ? value
          .replace(/[^\p{Script=Hangul}]+/gu, (run) => run.normalize("NFKC"))
          .normalize("NFC")
          .trim()
          .replace(/\s+/g, " ")
      : "";
  if (
    !/^[\p{L}\p{N} _-]{3,24}$/u.test(name) ||
    unprintableReason(name, "name") ||
    posesAsLatin(name) ||
    containsBlockedWord(name)
  ) {
    throw serverError("INVALID_CLUB_NAME", "Club names are 3-24 letters, digits, spaces, _ or -");
  }
  if (containsReservedName(name)) throw serverError("INVALID_CLUB_NAME", "That club name is reserved");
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

/** What a club's own feed shows (realtime/handlers/social.ts's clubView, social/activityStore.ts's clubFeed). */
export interface ClubFeedScope {
  readonly tag: string;
  /** When the club was founded (epoch ms): club cards with its tag from then on are about this club. */
  readonly since: number;
  /** Current members and when they joined (epoch ms): their other cards count from then on. */
  readonly members: readonly { readonly accountId: string; readonly joinedAt: number }[];
}

export interface ClubStore {
  clubOf(accountId: string): Promise<string | undefined>;
  /** Throws ALREADY_IN_CLUB / CLUB_NAME_TAKEN / CLUB_TAG_TAKEN. Returns the new club's id. */
  create(member: ClubMemberInput, name: string, tag: string): Promise<string>;
  /** Throws NOT_FOUND / ALREADY_IN_CLUB / CLUB_FULL. Returns the club's id in its canonical spelling. */
  join(member: ClubMemberInput, clubId: string): Promise<string>;
  /** Throws NOT_IN_CLUB. The oldest remaining member owns a club whose owner left; an empty club closes. */
  leave(accountId: string): Promise<void>;
  /** This week's standings, best first. */
  list(week: string): Promise<ClubSummary[]>;
  detail(clubId: string, week: string, viewerId: string | undefined): Promise<ClubDetail | undefined>;
  feedScope(clubId: string): Promise<ClubFeedScope | undefined>;
  /**
   * Credits one win to the account's club for `week`; undefined when they're
   * in no club. `botDay` ("YYYY-MM-DD", UTC) marks a VS Bot win: past
   * CLUB_BOT_WINS_PER_DAY of those that day it is not credited (undefined too).
   */
  recordWin(accountId: string, week: string, botDay?: string): Promise<WinResult | undefined>;
}

/** Counted VS Bot wins per account and UTC day (BIN-68: Lv5+ bot wins were an uncapped Club Battle farm). */
export const CLUB_BOT_WINS_PER_DAY = 3;

/** At most one club_joined card per account in this window... */
export const CLUB_CARD_GAP_MS = 10 * 60_000;
/** ...and one per account and club in this one. */
export const CLUB_CARD_REPEAT_MS = 7 * 24 * 60 * 60_000;

/**
 * Whether founding or joining a club earns a club_joined card, so a
 * join/leave loop can't flood the global feed. Keyed by tag: tags are unique
 * among open clubs. // ponytail: per process, like realtime/server.ts's win-card gap.
 */
export function createClubCardThrottle(now: () => number = Date.now) {
  const byAccount = new Map<string, number>();
  const byClub = new Map<string, number>();
  return {
    shouldPost(accountId: string, tag: string): boolean {
      const at = now();
      const clubKey = `${accountId}|${tag}`;
      if (at - (byAccount.get(accountId) ?? -Infinity) < CLUB_CARD_GAP_MS) return false;
      if (at - (byClub.get(clubKey) ?? -Infinity) < CLUB_CARD_REPEAT_MS) return false;
      if (byClub.size >= 10_000) {
        for (const [key, posted] of byClub) if (at - posted >= CLUB_CARD_REPEAT_MS) byClub.delete(key);
        for (const [key, posted] of byAccount) if (at - posted >= CLUB_CARD_GAP_MS) byAccount.delete(key);
      }
      byAccount.set(accountId, at);
      byClub.set(clubKey, at);
      return true;
    },
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A club id in its one canonical spelling (lower-case, dashed), or undefined for anything else. */
export function normalizeClubId(clubId: string): string | undefined {
  return UUID_RE.test(clubId) ? clubId.toLowerCase() : undefined;
}

function topScore(wins: readonly number[]): number {
  return [...wins]
    .sort((a, b) => b - a)
    .slice(0, CLUB_TOP_N)
    .reduce((sum, w) => sum + w, 0);
}

/** The goal as a view shows it: a sealed week keeps the target it was met at. */
function goalView(sealed: number | undefined, members: number, progress: number): ClubDetail["goal"] {
  const target = sealed ?? weeklyGoal(members);
  return { target, progress, reached: sealed !== undefined || progress >= target };
}

// -- in-memory ----------------------------------------------------------------

interface MemClub {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  ownerId: string;
  readonly createdAt: number;
  /** Epoch ms, for the club feed. */
  readonly foundedAt: number;
}

interface MemMember extends ClubMemberInput {
  readonly clubId: string;
  readonly joinedAt: number;
  /** Epoch ms, for the club feed. */
  readonly joinedAtMs: number;
}

function createInMemoryClubStore(): ClubStore {
  const clubs = new Map<string, MemClub>();
  const members = new Map<string, MemMember>();
  /** `${clubId}|${accountId}|${week}` -> wins */
  const wins = new Map<string, number>();
  /** `${clubId}|${week}` -> the target the goal was sealed at */
  const goals = new Map<string, number>();
  /** `${accountId}|${day}` -> VS Bot wins credited that day */
  const botWins = new Map<string, number>();
  let clock = 0; // ponytail: a counter, so join order is strict even within one millisecond

  const roster = (clubId: string) => [...members.values()].filter((m) => m.clubId === clubId);
  const winsOf = (clubId: string, accountId: string, week: string) => wins.get(`${clubId}|${accountId}|${week}`) ?? 0;
  const weekWins = (clubId: string, week: string) => roster(clubId).map((m) => winsOf(clubId, m.accountId, week));
  const progressOf = (clubId: string, week: string) => weekWins(clubId, week).reduce((sum, w) => sum + w, 0);
  const clubById = (rawClubId: string) => {
    const clubId = normalizeClubId(rawClubId);
    return clubId === undefined ? undefined : clubs.get(clubId);
  };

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
        if (c.name.toLowerCase() === name.toLowerCase())
          throw serverError("CLUB_NAME_TAKEN", "That club name is taken");
        if (c.tag === tag) throw serverError("CLUB_TAG_TAKEN", "That club tag is taken");
      }
      const id = randomUUID();
      const now = Date.now();
      clubs.set(id, { id, name, tag, ownerId: member.accountId, createdAt: ++clock, foundedAt: now });
      members.set(member.accountId, { ...member, clubId: id, joinedAt: ++clock, joinedAtMs: now });
      return id;
    },
    async join(member, rawClubId) {
      const club = clubById(rawClubId);
      if (!club) throw serverError("NOT_FOUND", "No such club");
      if (members.has(member.accountId)) throw serverError("ALREADY_IN_CLUB", "Leave your club first");
      if (roster(club.id).length >= CLUB_MAX_MEMBERS) throw serverError("CLUB_FULL", "That club is full");
      members.set(member.accountId, { ...member, clubId: club.id, joinedAt: ++clock, joinedAtMs: Date.now() });
      return club.id;
    },
    async leave(accountId) {
      const member = members.get(accountId);
      if (!member) throw serverError("NOT_IN_CLUB", "You are not in a club");
      members.delete(accountId);
      const club = clubs.get(member.clubId)!;
      const rest = roster(club.id).sort((a, b) => a.joinedAt - b.joinedAt);
      if (rest.length === 0) clubs.delete(club.id);
      else if (!rest.some((m) => m.accountId === club.ownerId)) club.ownerId = rest[0]!.accountId;
    },
    async list(week) {
      return standings(week);
    },
    async detail(rawClubId, week, viewerId) {
      const club = clubById(rawClubId);
      if (!club) return undefined;
      const summary = standings(week).find((s) => s.id === club.id) ?? {
        id: club.id,
        name: club.name,
        tag: club.tag,
        members: roster(club.id).length,
        score: topScore(weekWins(club.id, week)),
        rank: clubs.size,
      };
      const list: ClubMemberView[] = roster(club.id)
        .sort(
          (a, b) => winsOf(club.id, b.accountId, week) - winsOf(club.id, a.accountId, week) || a.joinedAt - b.joinedAt,
        )
        .map((m) => ({
          nickname: m.nickname,
          ...(m.wallet ? { wallet: m.wallet } : {}),
          wins: winsOf(club.id, m.accountId, week),
          owner: m.accountId === club.ownerId,
          me: m.accountId === viewerId,
        }));
      const goal = goalView(goals.get(`${club.id}|${week}`), list.length, progressOf(club.id, week));
      return { ...summary, goal, roster: list };
    },
    async feedScope(rawClubId) {
      const club = clubById(rawClubId);
      if (!club) return undefined;
      return {
        tag: club.tag,
        since: club.foundedAt,
        members: roster(club.id).map((m) => ({ accountId: m.accountId, joinedAt: m.joinedAtMs })),
      };
    },
    async recordWin(accountId, week, botDay) {
      const member = members.get(accountId);
      if (!member) return undefined;
      if (botDay !== undefined) {
        const botKey = `${accountId}|${botDay}`;
        const today = botWins.get(botKey) ?? 0;
        if (today >= CLUB_BOT_WINS_PER_DAY) return undefined;
        botWins.set(botKey, today + 1);
      }
      const club = clubs.get(member.clubId)!;
      const key = `${club.id}|${accountId}|${week}`;
      wins.set(key, (wins.get(key) ?? 0) + 1);
      const goalKey = `${club.id}|${week}`;
      const sealed = goals.get(goalKey);
      const target = sealed ?? weeklyGoal(roster(club.id).length);
      const reachedGoal = sealed === undefined && progressOf(club.id, week) >= target;
      if (reachedGoal) goals.set(goalKey, target);
      return { name: club.name, tag: club.tag, target, reachedGoal };
    },
  };
}

// -- Postgres -----------------------------------------------------------------

const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

const STANDINGS = `
  SELECT c.id, c.name, c.tag,
         (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS members,
         COALESCE((SELECT sum(t.wins)::int FROM (
           SELECT w.wins FROM club_wins w
           JOIN club_members m ON m.account_id = w.account_id AND m.club_id = w.club_id
           WHERE w.club_id = c.id AND w.week = $1 ORDER BY w.wins DESC LIMIT ${CLUB_TOP_N}) t), 0) AS score
  FROM clubs c
  ORDER BY score DESC, c.created_at ASC`;

/** $1 = club id, $2 = week: the member count, the current members' wins, and the sealed target. */
const GOAL_STATE = `
  SELECT (SELECT count(*)::int FROM club_members WHERE club_id = $1) AS members,
         (SELECT COALESCE(sum(w.wins), 0)::int FROM club_wins w
          JOIN club_members m ON m.account_id = w.account_id AND m.club_id = w.club_id
          WHERE w.club_id = $1 AND w.week = $2) AS progress,
         (SELECT target FROM club_goals WHERE club_id = $1 AND week = $2) AS sealed`;

interface SummaryRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
  readonly score: number;
}

interface GoalStateRow {
  readonly members: number;
  readonly progress: number;
  readonly sealed: number | null;
}

const errorCode = (err: unknown): string | undefined => (err as { code?: string }).code;

function createPostgresClubStore(pg: Pool): ClubStore {
  async function standings(week: string): Promise<ClubSummary[]> {
    const { rows } = await pg.query<SummaryRow>(STANDINGS, [week]);
    return rows.map((row, i) => ({ ...row, rank: i + 1 }));
  }

  async function inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pg.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /** Locks the club's row until the transaction ends; undefined when the club doesn't exist. */
  async function lockClub(client: PoolClient, clubId: string): Promise<{ owner_id: string } | undefined> {
    const { rows } = await client.query<{ owner_id: string }>(`SELECT owner_id FROM clubs WHERE id = $1 FOR UPDATE`, [
      clubId,
    ]);
    return rows[0];
  }

  return {
    async clubOf(accountId) {
      const { rows } = await pg.query<{ club_id: string }>(`SELECT club_id FROM club_members WHERE account_id = $1`, [
        accountId,
      ]);
      return rows[0]?.club_id;
    },

    async create(member, name, tag) {
      try {
        return await inTransaction(async (client) => {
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
          return id;
        });
      } catch (err) {
        if (errorCode(err) === UNIQUE_VIOLATION) {
          const constraint = (err as { constraint?: string }).constraint;
          if (constraint === "club_members_pkey") throw serverError("ALREADY_IN_CLUB", "Leave your club first");
          if (constraint === "clubs_tag_key") throw serverError("CLUB_TAG_TAKEN", "That club tag is taken");
          throw serverError("CLUB_NAME_TAKEN", "That club name is taken");
        }
        throw err;
      }
    },

    async join(member, rawClubId) {
      const clubId = normalizeClubId(rawClubId);
      if (!clubId) throw serverError("NOT_FOUND", "No such club");
      try {
        await inTransaction(async (client) => {
          if (!(await lockClub(client, clubId))) throw serverError("NOT_FOUND", "No such club");
          const current = await client.query(`SELECT 1 FROM club_members WHERE account_id = $1`, [member.accountId]);
          if (current.rowCount !== 0) throw serverError("ALREADY_IN_CLUB", "Leave your club first");
          const size = await client.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM club_members WHERE club_id = $1`,
            [clubId],
          );
          if (size.rows[0]!.n >= CLUB_MAX_MEMBERS) throw serverError("CLUB_FULL", "That club is full");
          await client.query(`INSERT INTO club_members (account_id, club_id, nickname) VALUES ($1, $2, $3)`, [
            member.accountId,
            clubId,
            member.nickname,
          ]);
        });
      } catch (err) {
        // The same account joining two clubs at once: the slower insert hits the primary key.
        if (errorCode(err) === UNIQUE_VIOLATION) throw serverError("ALREADY_IN_CLUB", "Leave your club first");
        if (errorCode(err) === FOREIGN_KEY_VIOLATION) throw serverError("NOT_FOUND", "No such club");
        throw err;
      }
      return clubId;
    },

    async leave(accountId) {
      const notInClub = () => serverError("NOT_IN_CLUB", "You are not in a club");
      const { rows } = await pg.query<{ club_id: string }>(`SELECT club_id FROM club_members WHERE account_id = $1`, [
        accountId,
      ]);
      const clubId = rows[0]?.club_id;
      if (!clubId) throw notInClub();
      await inTransaction(async (client) => {
        const club = await lockClub(client, clubId);
        if (!club) throw notInClub();
        const removed = await client.query(`DELETE FROM club_members WHERE account_id = $1 AND club_id = $2`, [
          accountId,
          clubId,
        ]);
        if (removed.rowCount === 0) throw notInClub();
        // Read under the lock, so a member who left a moment earlier is already gone.
        const rest = await client.query<{ account_id: string }>(
          `SELECT account_id FROM club_members WHERE club_id = $1 ORDER BY joined_at ASC, account_id ASC`,
          [clubId],
        );
        if (rest.rows.length === 0) {
          await client.query(`DELETE FROM clubs WHERE id = $1`, [clubId]);
        } else if (!rest.rows.some((row) => row.account_id === club.owner_id)) {
          await client.query(`UPDATE clubs SET owner_id = $2 WHERE id = $1`, [clubId, rest.rows[0]!.account_id]);
        }
      });
    },

    async list(week) {
      return (await standings(week)).slice(0, LIST_LIMIT);
    },

    async detail(rawClubId, week, viewerId) {
      const clubId = normalizeClubId(rawClubId);
      if (!clubId) return undefined;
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
      const state = (await pg.query<GoalStateRow>(GOAL_STATE, [clubId, week])).rows[0]!;
      return {
        ...summary,
        goal: goalView(state.sealed ?? undefined, rows.length, state.progress),
        roster: rows.map((row) => ({
          nickname: row.nickname,
          ...(row.wallet ? { wallet: row.wallet } : {}),
          wins: row.wins,
          owner: row.owner,
          me: row.account_id === viewerId,
        })),
      };
    },

    async feedScope(rawClubId) {
      const clubId = normalizeClubId(rawClubId);
      if (!clubId) return undefined;
      const club = await pg.query<{ tag: string; created_at: Date }>(
        `SELECT tag, created_at FROM clubs WHERE id = $1`,
        [clubId],
      );
      if (!club.rows[0]) return undefined;
      const members = await pg.query<{ account_id: string; joined_at: Date }>(
        `SELECT account_id, joined_at FROM club_members WHERE club_id = $1`,
        [clubId],
      );
      return {
        tag: club.rows[0].tag,
        since: club.rows[0].created_at.getTime(),
        members: members.rows.map((row) => ({ accountId: row.account_id, joinedAt: row.joined_at.getTime() })),
      };
    },

    async recordWin(accountId, week, botDay) {
      return inTransaction(async (client) => {
        const { rows } = await client.query<{ club_id: string; name: string; tag: string }>(
          `SELECT c.id AS club_id, c.name, c.tag
           FROM club_members m JOIN clubs c ON c.id = m.club_id WHERE m.account_id = $1
           FOR UPDATE OF c`,
          [accountId],
        );
        const club = rows[0];
        if (!club) return undefined;
        if (botDay !== undefined) {
          // The conditional upsert is the check: no row comes back once the day's cap is reached.
          const counted = await client.query(
            `INSERT INTO club_bot_wins (account_id, day, wins) VALUES ($1, $2, 1)
             ON CONFLICT (account_id, day) DO UPDATE SET wins = club_bot_wins.wins + 1
             WHERE club_bot_wins.wins < $3`,
            [accountId, botDay, CLUB_BOT_WINS_PER_DAY],
          );
          if (counted.rowCount !== 1) return undefined;
        }
        await client.query(
          `INSERT INTO club_wins (club_id, account_id, week, wins) VALUES ($1, $2, $3, 1)
           ON CONFLICT (club_id, account_id, week) DO UPDATE SET wins = club_wins.wins + 1`,
          [club.club_id, accountId, week],
        );
        const state = (await client.query<GoalStateRow>(GOAL_STATE, [club.club_id, week])).rows[0]!;
        const target = state.sealed ?? weeklyGoal(state.members);
        let reachedGoal = false;
        if (state.sealed === null && state.progress >= target) {
          const sealed = await client.query(
            `INSERT INTO club_goals (club_id, week, target) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [club.club_id, week, target],
          );
          reachedGoal = sealed.rowCount === 1;
        }
        return { name: club.name, tag: club.tag, target, reachedGoal };
      });
    },
  };
}

/** Postgres when `pg` (default: db/pool.ts's pool) is set, else in-memory. */
export function createClubStore(pg: Pool | null | undefined = defaultPool): ClubStore {
  return pg ? createPostgresClubStore(pg) : createInMemoryClubStore();
}
