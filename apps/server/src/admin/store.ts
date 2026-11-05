/**
 * Back office reads and writes (Postgres only). Reads the gameplay tables
 * other modules own; writes only admin rows, bans, renames, flag
 * resolutions, plaza deletions and unhides, club renames and closures,
 * seasons, announcements, metrics exclusions and admin_adjust ledger rows. Every write runs in
 * one transaction with exactly one admin_audit row. Timestamps come from the
 * injected clock.
 */
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { POINTS_CONFIG, type PointsConfig } from "@thebingofi/engine/points";
import { levelForXp } from "@thebingofi/engine/progression";
import type {
  AdminExclusionAddResponse,
  AdminExclusionListResponse,
  AdminMetricsDays,
  AdminMetricsResponse,
  AdminPointsOverviewResponse,
  AdminSkillMetaListResponse,
  AdminSkillMetaRow,
  AdminSkillMetaSaveRequest,
  AdminReferralsResponse,
  AdminQuestListResponse,
  AdminQuestRow,
  AdminQuestSaveRequest,
  AdminSettingsResponse,
  AdminAdminRow,
  AdminClubListResponse,
  AdminClubRow,
  AdminAuditListResponse,
  AdminAuditRow,
  AdminFlagListResponse,
  AdminFlagRow,
  AdminFlagStatus,
  AdminMatchListResponse,
  AdminMatchParticipant,
  AdminMatchRow,
  AdminOverviewResponse,
  AdminPlayerDetailResponse,
  AdminPlayerListResponse,
  AdminPlayerRow,
  AdminPlazaListResponse,
  AdminPlazaRow,
  AdminRole,
  AdminSeasonRow,
  AnnouncementView,
  PlazaMessage,
  PointsKind,
  PointsLedgerEntryView,
} from "@thebingofi/protocol";

import {
  QUEST_COLUMNS,
  questFromRow,
  skillMetaFromRow,
  type QuestSqlRow,
  type SkillMetaSqlRow,
} from "../liveops/liveOps.ts";
import type { ActivityScanner } from "../chain/activity.ts";
import { deleteExclusion, insertExclusions, listExclusions, metricsWindow, readMetrics } from "./metrics.ts";
import { readOnchainMetrics } from "./onchainMetrics.ts";
import {
  AdminHttpError,
  encodeTimeCursor,
  escapeLike,
  isUuid,
  MAX_POINTS_BALANCE,
  type ExclusionKey,
  type TimeCursor,
} from "./validate.ts";

export const PAGE_SIZE = 50;
const DETAIL_LEDGER_LIMIT = 50;
const DETAIL_MATCH_LIMIT = 20;
const DETAIL_FLAG_LIMIT = 50;
const DAY_MS = 86_400_000;

type Db = Pool | PoolClient;
type Detail = Record<string, unknown>;

function notFound(message: string): AdminHttpError {
  return new AdminHttpError(404, message, "NOT_FOUND");
}

function conflict(
  message: string,
  code: "INVALID_PAYLOAD" | "WALLET_NOT_LINKED" | "CLUB_NAME_TAKEN" | "CLUB_TAG_TAKEN" = "INVALID_PAYLOAD",
): AdminHttpError {
  return new AdminHttpError(409, message, code);
}

function iso(value: Date): string {
  return value.toISOString();
}

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/** The keyset clause on (ts, id) for a time cursor; `$a`/`$b` are its two params. */
function timeCursorClause(ts: string, id: string, a: number, b: number): string {
  return `($${a}::bigint IS NULL OR (${ts}, ${id}) < ('epoch'::timestamptz + $${a}::bigint * interval '1 microsecond', $${b}::uuid))`;
}

function microsOf(column: string): string {
  return `(extract(epoch FROM ${column}) * 1000000)::bigint::text`;
}

/** First PAGE_SIZE rows plus the cursor of the last one when more exist. */
function page<Row, Out>(
  rows: readonly Row[],
  map: (row: Row) => Out,
  cursorOf: (row: Row) => string,
): { items: Out[]; nextCursor: string | null } {
  const items = rows.slice(0, PAGE_SIZE);
  const last = items.at(-1);
  return { items: items.map(map), nextCursor: rows.length > PAGE_SIZE && last ? cursorOf(last) : null };
}

async function runningSeason(db: Db, lock: "" | " FOR SHARE" | " FOR UPDATE" = ""): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM seasons WHERE ends_at IS NULL ORDER BY starts_at DESC, id LIMIT 1${lock}`,
  );
  return rows[0]?.id ?? null;
}

// -- row shapes -----------------------------------------------------------------

interface PlayerSqlRow {
  readonly id: string;
  readonly nickname: string | null;
  readonly nickname_pinned: boolean;
  readonly wallet: string | null;
  readonly created_at: Date;
  readonly last_seen_at: Date;
  readonly banned_at: Date | null;
  readonly ban_reason: string | null;
  readonly season_balance: number;
  readonly matches_played: number;
  readonly wins: number;
  readonly cursor_us: string;
}

/** $1 = the running season id (NULL reads a zero balance). */
const PLAYER_SELECT = `
  SELECT p.id, p.nickname, p.nickname_pinned, p.wallet, p.created_at, p.last_seen_at, p.banned_at, p.ban_reason,
         coalesce(b.balance, 0) AS season_balance,
         coalesce(g.matches_played, 0) AS matches_played,
         coalesce(g.wins, 0) AS wins,
         ${microsOf("p.created_at")} AS cursor_us
  FROM players p
  LEFT JOIN points_balances b ON b.account_id = p.id AND b.season_id = $1
  LEFT JOIN progression g ON g.player_id = p.id`;

function toPlayerRow(row: PlayerSqlRow): AdminPlayerRow {
  return {
    id: row.id,
    nickname: row.nickname,
    nicknamePinned: row.nickname_pinned,
    wallet: row.wallet,
    createdAt: iso(row.created_at),
    lastSeenAt: iso(row.last_seen_at),
    banned: row.banned_at !== null,
    banReason: row.ban_reason,
    seasonBalance: row.season_balance,
    matchesPlayed: row.matches_played,
    wins: row.wins,
  };
}

async function playerRow(db: Db, id: string): Promise<AdminPlayerRow> {
  const season = await runningSeason(db);
  const { rows } = await db.query<PlayerSqlRow>(`${PLAYER_SELECT} WHERE p.id = $2`, [season, id]);
  if (!rows[0]) throw notFound("Player not found");
  return toPlayerRow(rows[0]);
}

interface MatchSqlRow {
  readonly id: string;
  readonly room_code: string;
  readonly mode: "casual" | "standard";
  readonly bot_level: number | null;
  readonly calls: number;
  readonly end_reason: "bingo" | "forfeit";
  readonly started_at: Date;
  readonly ended_at: Date;
  readonly cursor_us: string;
}

interface ParticipantSqlRow {
  readonly match_id: string;
  readonly account_id: string;
  readonly nickname: string | null;
  readonly won: boolean;
  readonly forfeited: boolean;
}

/** $1 = account filter (NULL = all), $2/$3 = cursor, $4 = limit. */
const MATCH_SELECT = `
  SELECT m.id, m.room_code, m.mode, m.bot_level, m.calls, m.end_reason, m.started_at, m.ended_at,
         ${microsOf("m.ended_at")} AS cursor_us
  FROM match_results m
  WHERE ($1::uuid IS NULL OR EXISTS (
          SELECT 1 FROM match_participants mp WHERE mp.match_id = m.id AND mp.account_id = $1::uuid))
    AND ${timeCursorClause("m.ended_at", "m.id", 2, 3)}
  ORDER BY m.ended_at DESC, m.id DESC
  LIMIT $4`;

async function withParticipants(db: Db, rows: readonly MatchSqlRow[]): Promise<AdminMatchRow[]> {
  const byMatch = new Map<string, AdminMatchParticipant[]>();
  if (rows.length > 0) {
    const { rows: participants } = await db.query<ParticipantSqlRow>(
      `SELECT mp.match_id, mp.account_id, p.nickname, mp.won, mp.forfeited
       FROM match_participants mp JOIN players p ON p.id = mp.account_id
       WHERE mp.match_id = ANY($1::uuid[])
       ORDER BY mp.won DESC, mp.account_id`,
      [rows.map((row) => row.id)],
    );
    for (const p of participants) {
      const list = byMatch.get(p.match_id) ?? [];
      list.push({ accountId: p.account_id, nickname: p.nickname, won: p.won, forfeited: p.forfeited });
      byMatch.set(p.match_id, list);
    }
  }
  return rows.map((row) => ({
    id: row.id,
    roomCode: row.room_code,
    mode: row.mode,
    botLevel: row.bot_level,
    calls: row.calls,
    endReason: row.end_reason,
    endedAt: iso(row.ended_at),
    durationMs: Math.max(0, row.ended_at.getTime() - row.started_at.getTime()),
    participants: byMatch.get(row.id) ?? [],
  }));
}

interface FlagSqlRow {
  readonly id: string;
  readonly account_id: string;
  readonly nickname: string | null;
  readonly kind: string;
  readonly detail: Record<string, unknown>;
  readonly status: AdminFlagStatus;
  readonly created_at: Date;
  readonly resolved_at: Date | null;
  readonly resolved_by: string | null;
}

const FLAG_SELECT = `
  SELECT f.id::text AS id, f.account_id, p.nickname, f.kind, f.detail, f.status, f.created_at, f.resolved_at, f.resolved_by
  FROM account_flags f JOIN players p ON p.id = f.account_id`;

function toFlagRow(row: FlagSqlRow): AdminFlagRow {
  return {
    id: row.id,
    accountId: row.account_id,
    nickname: row.nickname,
    kind: row.kind,
    detail: row.detail,
    status: row.status,
    createdAt: iso(row.created_at),
    resolvedAt: isoOrNull(row.resolved_at),
    resolvedBy: row.resolved_by,
  };
}

interface SeasonSqlRow {
  readonly id: string;
  readonly name: string;
  readonly starts_at: Date;
  readonly ends_at: Date | null;
  readonly snapshot_at: Date | null;
  readonly bp_issued: string;
}

const SEASON_SELECT = `
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.snapshot_at,
         coalesce((SELECT sum(l.delta) FROM points_ledger l WHERE l.season_id = s.id AND l.delta > 0), 0)::text AS bp_issued
  FROM seasons s`;

function toSeasonRow(row: SeasonSqlRow): AdminSeasonRow {
  return {
    id: row.id,
    name: row.name,
    startsAt: iso(row.starts_at),
    endsAt: isoOrNull(row.ends_at),
    snapshotAt: isoOrNull(row.snapshot_at),
    bpIssued: Number(row.bp_issued),
  };
}

async function seasonRow(db: Db, id: string): Promise<AdminSeasonRow> {
  const { rows } = await db.query<SeasonSqlRow>(`${SEASON_SELECT} WHERE s.id = $1`, [id]);
  if (!rows[0]) throw notFound("Season not found");
  return toSeasonRow(rows[0]);
}

interface ClubSqlRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
  readonly owner_id: string;
  readonly owner_nickname: string | null;
  readonly created_at: Date;
}

const CLUB_SELECT = `
  SELECT c.id, c.name, c.tag, c.owner_id, c.created_at,
         (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS members,
         COALESCE((SELECT m.nickname FROM club_members m WHERE m.account_id = c.owner_id AND m.club_id = c.id),
                  (SELECT p.nickname FROM players p WHERE p.id = c.owner_id)) AS owner_nickname
  FROM clubs c`;

function toClubRow(row: ClubSqlRow): AdminClubRow {
  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    members: row.members,
    ownerId: row.owner_id,
    ownerNickname: row.owner_nickname,
    createdAt: iso(row.created_at),
  };
}

interface AnnouncementSqlRow {
  readonly id: string;
  readonly text_en: string;
  readonly text_ko: string;
  readonly created_at: Date;
}

function toAnnouncement(row: AnnouncementSqlRow): AnnouncementView {
  return { id: row.id, text: { en: row.text_en, ko: row.text_ko }, createdAt: iso(row.created_at) };
}

/** The BP values in force: code defaults with the stored overrides on top. */
function settingsView(stored: Partial<PointsConfig>): AdminSettingsResponse {
  const points = { ...POINTS_CONFIG, ...stored };
  const pointsOverridden = (Object.keys(POINTS_CONFIG) as (keyof PointsConfig)[]).filter(
    (key) => JSON.stringify(points[key]) !== JSON.stringify(POINTS_CONFIG[key]),
  );
  return { points, pointsDefaults: POINTS_CONFIG, pointsOverridden };
}

// -- store ----------------------------------------------------------------------

export interface AdminStore {
  findSessionWallet(tokenHash: string): Promise<string | null>;
  roleOf(wallet: string): Promise<AdminRole | null>;
  createSession(wallet: string, role: AdminRole, tokenHash: string, expiresAt: Date): Promise<void>;
  overview(live: { rooms: number; players: number }): Promise<AdminOverviewResponse>;
  listPlayers(q: string | null, cursor: TimeCursor | null): Promise<AdminPlayerListResponse>;
  getPlayer(id: string): Promise<AdminPlayerDetailResponse>;
  ban(admin: string, id: string, reason: string): Promise<AdminPlayerRow>;
  unban(admin: string, id: string): Promise<AdminPlayerRow>;
  adjustPoints(admin: string, id: string, delta: number, reason: string): Promise<AdminPlayerRow>;
  /**
   * Pins the name: gameplay shows it instead of the client's (identity.ts's
   * nicknameFor), and so do the account's earlier Plaza posts and feed cards.
   * `null` unpins it: the player's next match name takes over again.
   */
  rename(admin: string, id: string, nickname: string | null): Promise<AdminPlayerRow>;
  /** Ends the session with this token hash (sign-out). */
  endSession(admin: string, tokenHash: string): Promise<null>;
  listMatches(account: string | null, cursor: TimeCursor | null): Promise<AdminMatchListResponse>;
  listFlags(status: AdminFlagStatus | null, cursor: string | null): Promise<AdminFlagListResponse>;
  resolveFlag(admin: string, id: string, status: Exclude<AdminFlagStatus, "open">): Promise<AdminFlagRow>;
  listPlaza(cursor: TimeCursor | null): Promise<AdminPlazaListResponse>;
  /** Deletes a message with its replies and reports; `ids` are every message removed. */
  deletePlaza(admin: string, id: string): Promise<{ deleted: number; ids: string[] }>;
  /** Shows a report-hidden message again and clears its reports. */
  unhidePlaza(admin: string, id: string): Promise<{ reportsCleared: number }>;
  listClubs(): Promise<AdminClubListResponse>;
  renameClub(admin: string, id: string, name: string, tag: string): Promise<AdminClubRow>;
  deleteClub(admin: string, id: string): Promise<{ members: number }>;
  listSeasons(): Promise<AdminSeasonRow[]>;
  createSeason(admin: string, id: string, name: string): Promise<AdminSeasonRow>;
  closeSeason(admin: string, id: string): Promise<AdminSeasonRow>;
  listAudit(cursor: string | null): Promise<AdminAuditListResponse>;
  listAdmins(envOwners: ReadonlySet<string>, envSince: Date): Promise<AdminAdminRow[]>;
  addAdmin(
    admin: string,
    wallet: string,
    role: Exclude<AdminRole, "owner">,
    envOwners: ReadonlySet<string>,
  ): Promise<AdminAdminRow>;
  removeAdmin(admin: string, wallet: string, envOwners: ReadonlySet<string>): Promise<null>;
  setAnnouncement(admin: string, textEn: string, textKo: string): Promise<AnnouncementView>;
  clearAnnouncement(admin: string): Promise<null>;
  activeAnnouncement(): Promise<AnnouncementView | null>;
  listQuests(): Promise<AdminQuestListResponse>;
  saveQuest(admin: string, input: AdminQuestSaveRequest): Promise<AdminQuestRow>;
  /** Removes it from the catalog; players' progress rows stay, so re-creating the id can't pay out twice. */
  deleteQuest(admin: string, id: string): Promise<null>;
  getSettings(): Promise<AdminSettingsResponse>;
  setPointsConfig(admin: string, config: PointsConfig): Promise<AdminSettingsResponse>;
  listReferrals(): Promise<AdminReferralsResponse>;
  listSkillMeta(): Promise<AdminSkillMetaListResponse>;
  saveSkillMeta(admin: string, skillId: number, input: AdminSkillMetaSaveRequest): Promise<AdminSkillMetaRow | null>;
  pointsOverview(): Promise<AdminPointsOverviewResponse>;
  /** The Metrics page: the last `days` UTC days, exclusion list applied (./metrics.ts). */
  metrics(days: AdminMetricsDays): Promise<AdminMetricsResponse>;
  listExclusions(): Promise<AdminExclusionListResponse>;
  addExclusions(admin: string, keys: readonly ExclusionKey[]): Promise<AdminExclusionAddResponse>;
  removeExclusion(admin: string, id: string): Promise<null>;
}

/** `onchain`: the Metrics page's chain scan (../chain/activity.ts); null leaves that section out. */
export function createAdminStore(pool: Pool, clock: () => Date, onchain: ActivityScanner | null = null): AdminStore {
  async function inTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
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

  /** One transaction: the change, then exactly one audit row (`fn` may name the target once it exists). */
  function write<T>(
    admin: string,
    action: string,
    target: string | null,
    fn: (client: PoolClient, now: Date) => Promise<{ result: T; detail: Detail; target?: string }>,
  ): Promise<T> {
    const now = clock();
    return inTx(async (client) => {
      const out = await fn(client, now);
      await client.query(
        `INSERT INTO admin_audit (admin_wallet, action, target, detail, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [admin, action, out.target ?? target, JSON.stringify(out.detail), now],
      );
      return out.result;
    });
  }

  return {
    async findSessionWallet(tokenHash) {
      const { rows } = await pool.query<{ wallet: string }>(
        `SELECT wallet FROM admin_sessions WHERE token_hash = $1 AND expires_at > $2`,
        [tokenHash, clock()],
      );
      return rows[0]?.wallet ?? null;
    },

    async roleOf(wallet) {
      const { rows } = await pool.query<{ role: AdminRole }>(`SELECT role FROM admins WHERE wallet = $1`, [wallet]);
      return rows[0]?.role ?? null;
    },

    createSession(wallet, role, tokenHash, expiresAt) {
      return write(wallet, "auth.login", wallet, async (client, now) => {
        await client.query(`DELETE FROM admin_sessions WHERE expires_at <= $1`, [now]);
        await client.query(`INSERT INTO admin_sessions (token_hash, wallet, expires_at) VALUES ($1, $2, $3)`, [
          tokenHash,
          wallet,
          expiresAt,
        ]);
        return { result: undefined, detail: { role, expiresAt: iso(expiresAt) } };
      });
    },

    async overview(live) {
      const now = clock();
      const today = now.toISOString().slice(0, 10);
      const midnight = Date.parse(`${today}T00:00:00.000Z`);
      const since24h = new Date(now.getTime() - DAY_MS);

      const counts = await pool.query<{
        dau: number;
        wau: number;
        mau: number;
        new_accounts_24h: number;
        wallet_linked: number;
        total_accounts: number;
        matches_24h: number;
        bot_matches_24h: number;
        open_flags: number;
      }>(
        `SELECT
           (SELECT count(*) FROM activity_days WHERE day = $1::date)::int AS dau,
           (SELECT count(DISTINCT account_id) FROM activity_days WHERE day BETWEEN $1::date - 6 AND $1::date)::int AS wau,
           (SELECT count(DISTINCT account_id) FROM activity_days WHERE day BETWEEN $1::date - 29 AND $1::date)::int AS mau,
           (SELECT count(*) FROM players WHERE created_at > $2)::int AS new_accounts_24h,
           (SELECT count(*) FROM players WHERE wallet IS NOT NULL)::int AS wallet_linked,
           (SELECT count(*) FROM players)::int AS total_accounts,
           (SELECT count(*) FROM match_results WHERE ended_at > $2)::int AS matches_24h,
           (SELECT count(*) FROM match_results WHERE ended_at > $2 AND bot_level IS NOT NULL)::int AS bot_matches_24h,
           (SELECT count(*) FROM account_flags WHERE status = 'open')::int AS open_flags`,
        [today, since24h],
      );

      /** Of the accounts created `daysAgo` UTC days ago, the share active today; null for an empty cohort. */
      const retention = async (daysAgo: number): Promise<number | null> => {
        const start = new Date(midnight - daysAgo * DAY_MS);
        const end = new Date(midnight - (daysAgo - 1) * DAY_MS);
        const { rows } = await pool.query<{ cohort: number; retained: number }>(
          `SELECT count(*)::int AS cohort, count(a.account_id)::int AS retained
           FROM players p
           LEFT JOIN activity_days a ON a.account_id = p.id AND a.day = $1::date
           WHERE p.created_at >= $2 AND p.created_at < $3`,
          [today, start, end],
        );
        const { cohort, retained } = rows[0]!;
        return cohort === 0 ? null : retained / cohort;
      };

      const seasonId = await runningSeason(pool);
      let bpIssuedSeason = 0;
      if (seasonId !== null) {
        const { rows } = await pool.query<{ issued: string }>(
          `SELECT coalesce(sum(delta), 0)::text AS issued FROM points_ledger WHERE season_id = $1 AND delta > 0`,
          [seasonId],
        );
        bpIssuedSeason = Number(rows[0]!.issued);
      }

      const c = counts.rows[0]!;
      return {
        dau: c.dau,
        wau: c.wau,
        mau: c.mau,
        newAccounts24h: c.new_accounts_24h,
        walletLinkedAccounts: c.wallet_linked,
        totalAccounts: c.total_accounts,
        matches24h: c.matches_24h,
        botMatches24h: c.bot_matches_24h,
        liveRooms: live.rooms,
        livePlayers: live.players,
        // "" when no season is running (closed without a successor).
        seasonId: seasonId ?? "",
        bpIssuedSeason,
        d1Retention: await retention(1),
        d7Retention: await retention(7),
        openFlags: c.open_flags,
      };
    },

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

    endSession(admin, tokenHash) {
      return write(admin, "auth.logout", admin, async (client) => {
        await client.query(`DELETE FROM admin_sessions WHERE token_hash = $1`, [tokenHash]);
        return { result: null, detail: {} };
      });
    },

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

    async listSeasons() {
      const { rows } = await pool.query<SeasonSqlRow>(`${SEASON_SELECT} ORDER BY s.starts_at DESC, s.id`);
      return rows.map(toSeasonRow);
    },

    createSeason(admin, id, name) {
      return write(admin, "season.create", id, async (client, now) => {
        const running = await client.query<{ id: string }>(`SELECT id FROM seasons WHERE ends_at IS NULL FOR UPDATE`);
        const taken = await client.query(`SELECT 1 FROM seasons WHERE id = $1`, [id]);
        if (taken.rowCount !== 0) throw conflict(`Season "${id}" already exists`);
        await client.query(`UPDATE seasons SET ends_at = $1, snapshot_at = $1 WHERE ends_at IS NULL`, [now]);
        try {
          await client.query(`INSERT INTO seasons (id, name, starts_at) VALUES ($1, $2, $3)`, [id, name, now]);
        } catch (err) {
          // A concurrent create of the same id.
          if ((err as { code?: string }).code === "23505") throw conflict(`Season "${id}" already exists`);
          throw err;
        }
        return {
          result: await seasonRow(client, id),
          detail: { name, closed: running.rows.map((row) => row.id) },
        };
      });
    },

    closeSeason(admin, id) {
      return write(admin, "season.close", id, async (client, now) => {
        const { rows } = await client.query<{ ends_at: Date | null }>(
          `SELECT ends_at FROM seasons WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!rows[0]) throw notFound("Season not found");
        if (rows[0].ends_at !== null) throw conflict(`Season "${id}" is already closed`);
        await client.query(`UPDATE seasons SET ends_at = $2, snapshot_at = $2 WHERE id = $1`, [id, now]);
        return { result: await seasonRow(client, id), detail: {} };
      });
    },

    async listAudit(cursor) {
      const { rows } = await pool.query<{
        id: string;
        admin_wallet: string;
        action: string;
        target: string | null;
        detail: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT id::text AS id, admin_wallet, action, target, detail, created_at FROM admin_audit
         WHERE ($1::bigint IS NULL OR id < $1::bigint)
         ORDER BY admin_audit.id DESC LIMIT $2`,
        [cursor, PAGE_SIZE + 1],
      );
      const { items, nextCursor } = page(
        rows,
        (row): AdminAuditRow => ({
          id: row.id,
          adminWallet: row.admin_wallet,
          action: row.action,
          target: row.target,
          detail: row.detail,
          createdAt: iso(row.created_at),
        }),
        (row) => row.id,
      );
      return { entries: items, nextCursor };
    },

    async listAdmins(envOwners, envSince) {
      const { rows } = await pool.query<{
        wallet: string;
        role: AdminRole;
        added_by: string | null;
        created_at: Date;
      }>(`SELECT wallet, role, added_by, created_at FROM admins ORDER BY created_at, wallet`);
      const fromTable = new Map(rows.map((row) => [row.wallet, row]));
      const owners: AdminAdminRow[] = [...envOwners].sort().map((wallet) => {
        const row = fromTable.get(wallet);
        return {
          wallet,
          role: "owner",
          addedBy: row?.added_by ?? null,
          createdAt: iso(row?.created_at ?? envSince),
          fromEnv: true,
        };
      });
      const others = rows
        .filter((row) => !envOwners.has(row.wallet))
        .map((row): AdminAdminRow => ({
          wallet: row.wallet,
          role: row.role,
          addedBy: row.added_by,
          createdAt: iso(row.created_at),
          fromEnv: false,
        }));
      return [...owners, ...others];
    },

    addAdmin(admin, wallet, role, envOwners) {
      if (envOwners.has(wallet)) return Promise.reject(conflict("That wallet is an owner from ADMIN_WALLETS"));
      return write(admin, "admin.add", wallet, async (client, now) => {
        const previous = await client.query<{ role: AdminRole }>(
          `SELECT role FROM admins WHERE wallet = $1 FOR UPDATE`,
          [wallet],
        );
        const { rows } = await client.query<{ created_at: Date }>(
          `INSERT INTO admins (wallet, role, added_by, created_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (wallet) DO UPDATE SET role = EXCLUDED.role, added_by = EXCLUDED.added_by
           RETURNING created_at`,
          [wallet, role, admin, now],
        );
        return {
          result: { wallet, role, addedBy: admin, createdAt: iso(rows[0]!.created_at), fromEnv: false },
          detail: { role, previousRole: previous.rows[0]?.role ?? null },
        };
      });
    },

    removeAdmin(admin, wallet, envOwners) {
      if (envOwners.has(wallet)) {
        return Promise.reject(new AdminHttpError(403, "Owners from ADMIN_WALLETS can't be removed", "FORBIDDEN"));
      }
      return write(admin, "admin.remove", wallet, async (client) => {
        const { rows } = await client.query<{ role: AdminRole }>(
          `DELETE FROM admins WHERE wallet = $1 RETURNING role`,
          [wallet],
        );
        if (!rows[0]) throw notFound("Admin not found");
        // Their open sessions end with the role.
        const sessions = await client.query(`DELETE FROM admin_sessions WHERE wallet = $1`, [wallet]);
        return { result: null, detail: { role: rows[0].role, sessionsEnded: sessions.rowCount ?? 0 } };
      });
    },

    setAnnouncement(admin, textEn, textKo) {
      return write(admin, "announcement.set", null, async (client, now) => {
        const replaced = await client.query<{ id: string }>(
          `UPDATE announcements SET active = false WHERE active RETURNING id::text AS id`,
        );
        const { rows } = await client.query<AnnouncementSqlRow>(
          `INSERT INTO announcements (text_en, text_ko, active, created_by, created_at)
           VALUES ($1, $2, true, $3, $4)
           RETURNING id::text AS id, text_en, text_ko, created_at`,
          [textEn, textKo, admin, now],
        );
        const announcement = toAnnouncement(rows[0]!);
        return {
          result: announcement,
          target: announcement.id,
          detail: { textEn, textKo, replaced: replaced.rows.map((row) => row.id) },
        };
      });
    },

    clearAnnouncement(admin) {
      return write(admin, "announcement.clear", null, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE announcements SET active = false WHERE active RETURNING id::text AS id`,
        );
        return { result: null, detail: { cleared: rows.map((row) => row.id) } };
      });
    },

    async activeAnnouncement() {
      const { rows } = await pool.query<AnnouncementSqlRow>(
        `SELECT id::text AS id, text_en, text_ko, created_at FROM announcements WHERE active ORDER BY announcements.id DESC LIMIT 1`,
      );
      return rows[0] ? toAnnouncement(rows[0]) : null;
    },

    async listSkillMeta() {
      const { rows } = await pool.query<SkillMetaSqlRow>(`SELECT * FROM skill_meta ORDER BY skill_id`);
      return { metas: rows.map(skillMetaFromRow) };
    },

    saveSkillMeta(admin, skillId, input) {
      return write(admin, "skills.meta", String(skillId), async (client, now) => {
        const cleared = Object.values(input).every((value) => value === null);
        if (cleared) {
          await client.query(`DELETE FROM skill_meta WHERE skill_id = $1`, [skillId]);
          return { result: null, detail: { cleared: true } };
        }
        const { rows } = await client.query<SkillMetaSqlRow>(
          `INSERT INTO skill_meta (skill_id, name, description, image, featured_number, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (skill_id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
             image = EXCLUDED.image, featured_number = EXCLUDED.featured_number, updated_at = EXCLUDED.updated_at
           RETURNING *`,
          [skillId, input.name, input.description, input.image, input.featuredNumber, now],
        );
        return { result: skillMetaFromRow(rows[0]!), detail: { ...input } };
      });
    },

    async pointsOverview() {
      const season = await pool.query<{ id: string; name: string }>(
        `SELECT id, name FROM seasons ORDER BY (ends_at IS NULL) DESC, starts_at DESC LIMIT 1`,
      );
      const { id: seasonId, name: seasonName } = season.rows[0]!;
      const [issued, today, top] = await Promise.all([
        pool.query<{ issued: number; holders: number }>(
          `SELECT COALESCE(sum(delta) FILTER (WHERE delta > 0), 0)::int AS issued,
                  count(DISTINCT account_id)::int AS holders
           FROM points_ledger WHERE season_id = $1`,
          [seasonId],
        ),
        pool.query<{ kind: AdminPointsOverviewResponse["today"][number]["kind"]; total: number; accounts: number }>(
          `SELECT kind, sum(delta)::int AS total, count(DISTINCT account_id)::int AS accounts
           FROM points_ledger WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
           GROUP BY kind ORDER BY total DESC`,
        ),
        pool.query<{ id: string; nickname: string | null; wallet: string | null; balance: number; banned: boolean }>(
          `SELECT p.id::text AS id, p.nickname, p.wallet, b.balance, p.banned_at IS NOT NULL AS banned
           FROM points_balances b JOIN players p ON p.id = b.account_id
           WHERE b.season_id = $1 AND b.balance <> 0
           ORDER BY b.balance DESC, b.account_id LIMIT 100`,
          [seasonId],
        ),
      ]);
      return {
        seasonId,
        seasonName,
        seasonIssued: issued.rows[0]!.issued,
        holders: issued.rows[0]!.holders,
        today: today.rows,
        top: top.rows,
      };
    },

    async listReferrals() {
      const [totals, top, recent] = await Promise.all([
        pool.query<{ joined: number; qualified: number }>(
          `SELECT count(*)::int AS joined, count(qualified_at)::int AS qualified FROM referrals`,
        ),
        pool.query<{
          id: string;
          nickname: string | null;
          wallet: string | null;
          code: string | null;
          joined: number;
          qualified: number;
        }>(
          `SELECT p.id::text AS id, p.nickname, p.wallet, p.referral_code AS code,
                  count(*)::int AS joined, count(r.qualified_at)::int AS qualified
           FROM referrals r JOIN players p ON p.id = r.referrer_id
           GROUP BY p.id ORDER BY qualified DESC, joined DESC LIMIT 50`,
        ),
        pool.query<{
          referrer_id: string;
          referrer_nickname: string | null;
          referrer_wallet: string | null;
          referred_id: string;
          referred_nickname: string | null;
          referred_wallet: string | null;
          created_at: Date;
          qualified_at: Date | null;
        }>(
          `SELECT a.id::text AS referrer_id, a.nickname AS referrer_nickname, a.wallet AS referrer_wallet,
                  b.id::text AS referred_id, b.nickname AS referred_nickname, b.wallet AS referred_wallet,
                  r.created_at, r.qualified_at
           FROM referrals r JOIN players a ON a.id = r.referrer_id JOIN players b ON b.id = r.referred_id
           ORDER BY r.created_at DESC LIMIT 100`,
        ),
      ]);
      return {
        totals: totals.rows[0]!,
        top: top.rows,
        recent: recent.rows.map((row) => ({
          referrer: { id: row.referrer_id, nickname: row.referrer_nickname, wallet: row.referrer_wallet },
          referred: { id: row.referred_id, nickname: row.referred_nickname, wallet: row.referred_wallet },
          createdAt: iso(row.created_at),
          qualifiedAt: row.qualified_at ? iso(row.qualified_at) : null,
        })),
      };
    },

    async listQuests() {
      const { rows } = await pool.query<QuestSqlRow>(`SELECT ${QUEST_COLUMNS} FROM quests ORDER BY sort, id`);
      return { quests: rows.map(questFromRow) };
    },

    saveQuest(admin, { quest, active, sort }) {
      return write(admin, "quests.save", quest.id, async (client, now) => {
        const { rows } = await client.query<QuestSqlRow>(
          `INSERT INTO quests (id, title, description, event_type, target, "window", reward_xp, reward_bp,
             cosmetic_id, filter, active, sort, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description,
             event_type = EXCLUDED.event_type, target = EXCLUDED.target, "window" = EXCLUDED."window",
             reward_xp = EXCLUDED.reward_xp, reward_bp = EXCLUDED.reward_bp, cosmetic_id = EXCLUDED.cosmetic_id,
             filter = EXCLUDED.filter, active = EXCLUDED.active, sort = EXCLUDED.sort, updated_at = EXCLUDED.updated_at
           RETURNING ${QUEST_COLUMNS}`,
          [
            quest.id,
            JSON.stringify(quest.title),
            quest.description ? JSON.stringify(quest.description) : null,
            quest.eventType,
            quest.target,
            quest.window,
            quest.reward.xp,
            quest.reward.seasonPoints,
            quest.reward.cosmeticId ?? null,
            quest.filter ? JSON.stringify(quest.filter) : null,
            active,
            sort,
            now,
          ],
        );
        return { result: questFromRow(rows[0]!), detail: { quest, active, sort } };
      });
    },

    deleteQuest(admin, id) {
      return write(admin, "quests.delete", id, async (client) => {
        const { rows } = await client.query<QuestSqlRow>(
          `DELETE FROM quests WHERE id = $1 RETURNING ${QUEST_COLUMNS}`,
          [id],
        );
        if (!rows[0]) throw notFound("Quest not found");
        const { quest, active, sort } = questFromRow(rows[0]);
        return { result: null, detail: { quest, active, sort } };
      });
    },

    async getSettings() {
      const { rows } = await pool.query<{ value: Partial<PointsConfig> }>(
        `SELECT value FROM game_settings WHERE key = 'points'`,
      );
      return settingsView(rows[0]?.value ?? {});
    },

    setPointsConfig(admin, config) {
      return write(admin, "settings.points", "points", async (client, now) => {
        await client.query(
          `INSERT INTO game_settings (key, value, updated_at, updated_by) VALUES ('points', $1, $2, $3)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(config), now, admin],
        );
        return { result: settingsView(config), detail: { ...config } };
      });
    },

    async metrics(days) {
      const now = clock();
      const [offchain, chain] = await Promise.all([
        readMetrics(pool, now, days),
        onchain ? readOnchainMetrics(pool, onchain, metricsWindow(now, days)) : null,
      ]);
      return { ...offchain, onchain: chain };
    },

    listExclusions() {
      return listExclusions(pool);
    },

    addExclusions(admin, keys) {
      // A single key is the audit target; an import names only its counts.
      const only = keys.length === 1 ? (keys[0]!.wallet ?? keys[0]!.accountId) : null;
      return write(admin, "exclusion.add", only, async (client, now) => {
        const result = await insertExclusions(client, admin, keys, now);
        return { result, detail: { ...result, labels: [...new Set(keys.map((key) => key.label))].slice(0, 5) } };
      });
    },

    removeExclusion(admin, id) {
      return write(admin, "exclusion.remove", id, async (client) => {
        const removed = await deleteExclusion(client, id);
        if (!removed) throw notFound("Exclusion not found");
        return { result: null, detail: removed };
      });
    },
  };
}
