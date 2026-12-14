/** What the back office store's domain modules (store*.ts) share: SQL row shapes, paging and error helpers. */
import type { Pool, PoolClient } from "pg";
import { POINTS_CONFIG, type PointsConfig } from "@thebingofi/engine/points";
import type {
  AdminSettingsResponse,
  AdminClubRow,
  AdminFlagRow,
  AdminFlagStatus,
  AdminMatchParticipant,
  AdminMatchRow,
  AdminPlayerRow,
  AdminSeasonRow,
  AnnouncementView,
} from "@thebingofi/protocol";

import type { ActivityScanner } from "../chain/activity.ts";
import { AdminHttpError } from "./validate.ts";

export const PAGE_SIZE = 50;
export const DETAIL_LEDGER_LIMIT = 50;
export const DETAIL_MATCH_LIMIT = 20;
export const DETAIL_FLAG_LIMIT = 50;
export const DAY_MS = 86_400_000;

export type Db = Pool | PoolClient;
export type Detail = Record<string, unknown>;

export function notFound(message: string): AdminHttpError {
  return new AdminHttpError(404, message, "NOT_FOUND");
}

export function conflict(
  message: string,
  code: "INVALID_PAYLOAD" | "WALLET_NOT_LINKED" | "CLUB_NAME_TAKEN" | "CLUB_TAG_TAKEN" = "INVALID_PAYLOAD",
): AdminHttpError {
  return new AdminHttpError(409, message, code);
}

export function iso(value: Date): string {
  return value.toISOString();
}

export function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/** The keyset clause on (ts, id) for a time cursor; `$a`/`$b` are its two params. */
export function timeCursorClause(ts: string, id: string, a: number, b: number): string {
  return `($${a}::bigint IS NULL OR (${ts}, ${id}) < ('epoch'::timestamptz + $${a}::bigint * interval '1 microsecond', $${b}::uuid))`;
}

export function microsOf(column: string): string {
  return `(extract(epoch FROM ${column}) * 1000000)::bigint::text`;
}

/** First PAGE_SIZE rows plus the cursor of the last one when more exist. */
export function page<Row, Out>(
  rows: readonly Row[],
  map: (row: Row) => Out,
  cursorOf: (row: Row) => string,
): { items: Out[]; nextCursor: string | null } {
  const items = rows.slice(0, PAGE_SIZE);
  const last = items.at(-1);
  return { items: items.map(map), nextCursor: rows.length > PAGE_SIZE && last ? cursorOf(last) : null };
}

export async function runningSeason(db: Db, lock: "" | " FOR SHARE" | " FOR UPDATE" = ""): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM seasons WHERE ends_at IS NULL ORDER BY starts_at DESC, id LIMIT 1${lock}`,
  );
  return rows[0]?.id ?? null;
}

// -- row shapes -----------------------------------------------------------------

export interface PlayerSqlRow {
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
export const PLAYER_SELECT = `
  SELECT p.id, p.nickname, p.nickname_pinned, p.wallet, p.created_at, p.last_seen_at, p.banned_at, p.ban_reason,
         coalesce(b.balance, 0) AS season_balance,
         coalesce(g.matches_played, 0) AS matches_played,
         coalesce(g.wins, 0) AS wins,
         ${microsOf("p.created_at")} AS cursor_us
  FROM players p
  LEFT JOIN points_balances b ON b.account_id = p.id AND b.season_id = $1
  LEFT JOIN progression g ON g.player_id = p.id`;

export function toPlayerRow(row: PlayerSqlRow): AdminPlayerRow {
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

export async function playerRow(db: Db, id: string): Promise<AdminPlayerRow> {
  const season = await runningSeason(db);
  const { rows } = await db.query<PlayerSqlRow>(`${PLAYER_SELECT} WHERE p.id = $2`, [season, id]);
  if (!rows[0]) throw notFound("Player not found");
  return toPlayerRow(rows[0]);
}

export interface MatchSqlRow {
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

export interface ParticipantSqlRow {
  readonly match_id: string;
  readonly account_id: string;
  readonly nickname: string | null;
  readonly won: boolean;
  readonly forfeited: boolean;
}

/** $1 = account filter (NULL = all), $2/$3 = cursor, $4 = limit. */
export const MATCH_SELECT = `
  SELECT m.id, m.room_code, m.mode, m.bot_level, m.calls, m.end_reason, m.started_at, m.ended_at,
         ${microsOf("m.ended_at")} AS cursor_us
  FROM match_results m
  WHERE ($1::uuid IS NULL OR EXISTS (
          SELECT 1 FROM match_participants mp WHERE mp.match_id = m.id AND mp.account_id = $1::uuid))
    AND ${timeCursorClause("m.ended_at", "m.id", 2, 3)}
  ORDER BY m.ended_at DESC, m.id DESC
  LIMIT $4`;

export async function withParticipants(db: Db, rows: readonly MatchSqlRow[]): Promise<AdminMatchRow[]> {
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

export interface FlagSqlRow {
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

export const FLAG_SELECT = `
  SELECT f.id::text AS id, f.account_id, p.nickname, f.kind, f.detail, f.status, f.created_at, f.resolved_at, f.resolved_by
  FROM account_flags f JOIN players p ON p.id = f.account_id`;

export function toFlagRow(row: FlagSqlRow): AdminFlagRow {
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

export interface SeasonSqlRow {
  readonly id: string;
  readonly name: string;
  readonly starts_at: Date;
  readonly ends_at: Date | null;
  readonly snapshot_at: Date | null;
  readonly bp_issued: string;
}

export const SEASON_SELECT = `
  SELECT s.id, s.name, s.starts_at, s.ends_at, s.snapshot_at,
         coalesce((SELECT sum(l.delta) FROM points_ledger l WHERE l.season_id = s.id AND l.delta > 0), 0)::text AS bp_issued
  FROM seasons s`;

export function toSeasonRow(row: SeasonSqlRow): AdminSeasonRow {
  return {
    id: row.id,
    name: row.name,
    startsAt: iso(row.starts_at),
    endsAt: isoOrNull(row.ends_at),
    snapshotAt: isoOrNull(row.snapshot_at),
    bpIssued: Number(row.bp_issued),
  };
}

export async function seasonRow(db: Db, id: string): Promise<AdminSeasonRow> {
  const { rows } = await db.query<SeasonSqlRow>(`${SEASON_SELECT} WHERE s.id = $1`, [id]);
  if (!rows[0]) throw notFound("Season not found");
  return toSeasonRow(rows[0]);
}

export interface ClubSqlRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
  readonly owner_id: string;
  readonly owner_nickname: string | null;
  readonly created_at: Date;
}

export const CLUB_SELECT = `
  SELECT c.id, c.name, c.tag, c.owner_id, c.created_at,
         (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS members,
         COALESCE((SELECT m.nickname FROM club_members m WHERE m.account_id = c.owner_id AND m.club_id = c.id),
                  (SELECT p.nickname FROM players p WHERE p.id = c.owner_id)) AS owner_nickname
  FROM clubs c`;

export function toClubRow(row: ClubSqlRow): AdminClubRow {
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

export interface AnnouncementSqlRow {
  readonly id: string;
  readonly text_en: string;
  readonly text_ko: string;
  readonly created_at: Date;
}

export function toAnnouncement(row: AnnouncementSqlRow): AnnouncementView {
  return { id: row.id, text: { en: row.text_en, ko: row.text_ko }, createdAt: iso(row.created_at) };
}

/** The BP values in force: code defaults with the stored overrides on top. */
export function settingsView(stored: Partial<PointsConfig>): AdminSettingsResponse {
  const points = { ...POINTS_CONFIG, ...stored };
  const pointsOverridden = (Object.keys(POINTS_CONFIG) as (keyof PointsConfig)[]).filter(
    (key) => JSON.stringify(points[key]) !== JSON.stringify(POINTS_CONFIG[key]),
  );
  return { points, pointsDefaults: POINTS_CONFIG, pointsOverridden };
}

/** What every domain module gets from createAdminStore. */
export interface StoreBase {
  readonly pool: Pool;
  readonly clock: () => Date;
  /** The Metrics page's chain scan; null leaves that section out. */
  readonly onchain: ActivityScanner | null;
  /** One transaction: the change, then exactly one audit row (`fn` may name the target once it exists). */
  write<T>(
    admin: string,
    action: string,
    target: string | null,
    fn: (client: PoolClient, now: Date) => Promise<{ result: T; detail: Detail; target?: string }>,
  ): Promise<T>;
}
