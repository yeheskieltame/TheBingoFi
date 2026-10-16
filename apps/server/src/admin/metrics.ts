/**
 * Back office Metrics (GET /admin/metrics): per UTC day numbers for the weekly
 * report, every one with the exclusion list (metrics_exclusions, migration
 * 015) applied. Each family of numbers is one aggregate query; JS only fills
 * in empty days and pools retention. Definitions: apps/server/API.md §7.
 */
import type { Pool, PoolClient } from "pg";
import type {
  AdminExclusionAddResponse,
  AdminExclusionListResponse,
  AdminMetricsDay,
  AdminMetricsDays,
  AdminMetricsResponse,
  AdminRetentionCell,
  AdminRetentionSummary,
} from "@thebingofi/protocol";

import type { ExclusionKey } from "./validate.ts";

const DAY_MS = 86_400_000;

// -- days -------------------------------------------------------------------------

/** The UTC day ("YYYY-MM-DD") `n` days after `day`; negative `n` goes back. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

function midnight(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export interface MetricsWindow {
  readonly days: AdminMetricsDays;
  readonly today: string;
  /** First day of the window. */
  readonly from: string;
  /** First sign-up day read: the retention summaries reach back `days` cohorts before the D7 cutoff. */
  readonly rangeStart: string;
}

export function metricsWindow(now: Date, days: AdminMetricsDays): MetricsWindow {
  const today = now.toISOString().slice(0, 10);
  return { days, today, from: addDays(today, 1 - days), rangeStart: addDays(today, -days - 7) };
}

/** D`n` of the accounts created on `cohortDay` is known once day cohortDay + n has ended. */
export function retentionKnown(cohortDay: string, n: number, today: string): boolean {
  return addDays(cohortDay, n) < today;
}

/** The latest `days` sign-up days whose D`n` is known: cohortDay + n runs up to yesterday. */
export function retentionCohorts(window: MetricsWindow, n: number): { fromDay: string; toDay: string } {
  return { fromDay: addDays(window.today, -n - window.days), toDay: addDays(window.today, -n - 1) };
}

// -- SQL ----------------------------------------------------------------------------

/** The accounts the exclusion list matches now: by account id, or by the wallet linked to them. */
const EXCLUDED = `excluded AS (
    SELECT p.id FROM metrics_exclusions e JOIN players p ON p.id = e.account_id
    UNION
    SELECT p.id FROM metrics_exclusions e JOIN players p ON p.wallet = e.wallet
  )`;

const notExcluded = (column: string): string => `NOT EXISTS (SELECT 1 FROM excluded x WHERE x.id = ${column})`;

/**
 * (account, UTC day) for every day a counted account finished a match or
 * played the Daily. $1/$2: the first and the day after the last day as
 * timestamps; $3/$4: the same days as "YYYY-MM-DD" (daily_scores.date is text).
 */
const ACTIVE = `played AS (
    SELECT mp.account_id, (m.ended_at AT TIME ZONE 'UTC')::date AS day
    FROM match_results m JOIN match_participants mp ON mp.match_id = m.id
    WHERE m.ended_at >= $1 AND m.ended_at < $2
    UNION
    SELECT d.player_id, d.date::date
    FROM daily_scores d JOIN players p ON p.id = d.player_id
    WHERE d.date >= $3 AND d.date < $4
  ),
  active AS (
    SELECT a.account_id, a.day FROM played a WHERE ${notExcluded("a.account_id")}
  )`;

const DAY_OF = (column: string): string => `to_char((${column} AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD')`;

/** Sign-ups per day with their D1 / D7 returns. `active` holds one row per account and day, so each join adds at most one. */
const COHORTS_SQL = `
  WITH ${EXCLUDED}, ${ACTIVE},
  cohort AS (
    SELECT p.id, (p.created_at AT TIME ZONE 'UTC')::date AS day, p.wallet IS NOT NULL AS linked
    FROM players p
    WHERE p.created_at >= $1 AND p.created_at < $2 AND ${notExcluded("p.id")}
  )
  SELECT to_char(c.day, 'YYYY-MM-DD') AS day,
         count(*)::int AS accounts,
         count(*) FILTER (WHERE c.linked)::int AS wallet_linked,
         count(a1.account_id)::int AS d1,
         count(a7.account_id)::int AS d7
  FROM cohort c
  LEFT JOIN active a1 ON a1.account_id = c.id AND a1.day = c.day + 1
  LEFT JOIN active a7 ON a7.account_id = c.id AND a7.day = c.day + 7
  GROUP BY c.day`;

/**
 * Active players and active clubs per day, plus a window row (day NULL) with
 * both counted distinct. A club counts on a day one of its current members
 * was active on or after the day they joined.
 */
const ACTIVITY_SQL = `
  WITH ${EXCLUDED}, ${ACTIVE}
  SELECT to_char(a.day, 'YYYY-MM-DD') AS day,
         count(DISTINCT a.account_id)::int AS players,
         count(DISTINCT m.club_id)::int AS clubs
  FROM active a
  LEFT JOIN club_members m ON m.account_id = a.account_id AND a.day >= (m.joined_at AT TIME ZONE 'UTC')::date
  GROUP BY GROUPING SETS ((a.day), ())`;

/** A match counts when at least one participant is a counted account. */
const MATCHES_SQL = `
  WITH ${EXCLUDED},
  counted AS (
    SELECT DISTINCT mp.match_id FROM match_participants mp JOIN match_results m ON m.id = mp.match_id
    WHERE m.ended_at >= $1 AND m.ended_at < $2 AND ${notExcluded("mp.account_id")}
  )
  SELECT ${DAY_OF("m.ended_at")} AS day,
         count(*) FILTER (WHERE m.bot_level IS NOT NULL)::int AS vs_bot,
         count(*) FILTER (WHERE m.bot_level IS NULL)::int AS human
  FROM match_results m JOIN counted c ON c.match_id = m.id
  GROUP BY 1`;

/** $1/$2: first and day-after-last as "YYYY-MM-DD". Rows from before migration 002 (no account) don't count. */
const DAILY_SQL = `
  WITH ${EXCLUDED}
  SELECT d.date AS day, count(*)::int AS plays
  FROM daily_scores d JOIN players p ON p.id = d.player_id
  WHERE d.date >= $1 AND d.date < $2 AND ${notExcluded("d.player_id")}
  GROUP BY d.date`;

/** Every message, report-hidden ones and replies included; a guest's (no account) counts too. */
const PLAZA_SQL = `
  WITH ${EXCLUDED}
  SELECT ${DAY_OF("m.created_at")} AS day, count(*)::int AS posts, count(m.reply_to)::int AS replies
  FROM plaza_messages m
  WHERE m.created_at >= $1 AND m.created_at < $2 AND ${notExcluded("m.player_id")}
  GROUP BY 1`;

/** Joined counts on the referral's day, qualified on the day it counted; the referred account decides exclusion. */
const REFERRALS_SQL = `
  WITH ${EXCLUDED},
  r AS (SELECT created_at, qualified_at FROM referrals WHERE ${notExcluded("referred_id")})
  SELECT day, sum(joined)::int AS joined, sum(qualified)::int AS qualified FROM (
    SELECT ${DAY_OF("created_at")} AS day, 1 AS joined, 0 AS qualified FROM r WHERE created_at >= $1 AND created_at < $2
    UNION ALL
    SELECT ${DAY_OF("qualified_at")}, 0, 1 FROM r WHERE qualified_at >= $1 AND qualified_at < $2
  ) t
  GROUP BY day`;

const OVERALL_SQL = `
  WITH ${EXCLUDED}
  SELECT (SELECT count(*) FROM players p WHERE ${notExcluded("p.id")})::int AS accounts,
         (SELECT count(*) FROM players p WHERE p.wallet IS NOT NULL AND ${notExcluded("p.id")})::int AS wallet_linked,
         (SELECT count(*) FROM referrals r WHERE ${notExcluded("r.referred_id")})::int AS referrals_joined,
         (SELECT count(r.qualified_at) FROM referrals r WHERE ${notExcluded("r.referred_id")})::int AS referrals_qualified,
         (SELECT count(*) FROM excluded)::int AS excluded_accounts,
         (SELECT count(*) FROM metrics_exclusions)::int AS exclusion_entries`;

// -- read ---------------------------------------------------------------------------

type Totals = AdminMetricsResponse["totals"];

function byDay<Row extends { day: string | null }>(rows: readonly Row[]): Map<string | null, Row> {
  return new Map(rows.map((row) => [row.day, row]));
}

function pooled(cells: readonly AdminRetentionCell[]): AdminRetentionCell {
  return cells.reduce((sum, cell) => ({ cohort: sum.cohort + cell.cohort, retained: sum.retained + cell.retained }), {
    cohort: 0,
    retained: 0,
  });
}

/** Everything but the on-chain section (./onchainMetrics.ts), which the store adds. */
export async function readMetrics(
  pool: Pool,
  now: Date,
  days: AdminMetricsDays,
): Promise<Omit<AdminMetricsResponse, "onchain">> {
  const window = metricsWindow(now, days);
  const tomorrow = addDays(window.today, 1);
  const [rangeStart, from, end] = [midnight(window.rangeStart), midnight(window.from), midnight(tomorrow)];

  const [cohorts, activity, matches, daily, plaza, referrals, overall] = await Promise.all([
    pool.query<{ day: string; accounts: number; wallet_linked: number; d1: number; d7: number }>(COHORTS_SQL, [
      rangeStart,
      end,
      window.rangeStart,
      tomorrow,
    ]),
    pool.query<{ day: string | null; players: number; clubs: number }>(ACTIVITY_SQL, [
      from,
      end,
      window.from,
      tomorrow,
    ]),
    pool.query<{ day: string; vs_bot: number; human: number }>(MATCHES_SQL, [from, end]),
    pool.query<{ day: string; plays: number }>(DAILY_SQL, [window.from, tomorrow]),
    pool.query<{ day: string; posts: number; replies: number }>(PLAZA_SQL, [from, end]),
    pool.query<{ day: string; joined: number; qualified: number }>(REFERRALS_SQL, [from, end]),
    pool.query<{
      accounts: number;
      wallet_linked: number;
      referrals_joined: number;
      referrals_qualified: number;
      excluded_accounts: number;
      exclusion_entries: number;
    }>(OVERALL_SQL),
  ]);

  const cohortOf = byDay(cohorts.rows);
  const activityOf = byDay(activity.rows);
  const matchesOf = byDay(matches.rows);
  const dailyOf = byDay(daily.rows);
  const plazaOf = byDay(plaza.rows);
  const referralsOf = byDay(referrals.rows);

  const retention = (day: string, n: 1 | 7): AdminRetentionCell | null => {
    if (!retentionKnown(day, n, window.today)) return null;
    const row = cohortOf.get(day);
    return { cohort: row?.accounts ?? 0, retained: (n === 1 ? row?.d1 : row?.d7) ?? 0 };
  };

  const rows: AdminMetricsDay[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(window.today, -i);
    rows.push({
      day,
      newPlayers: cohortOf.get(day)?.accounts ?? 0,
      newWalletLinked: cohortOf.get(day)?.wallet_linked ?? 0,
      activePlayers: activityOf.get(day)?.players ?? 0,
      d1: retention(day, 1),
      d7: retention(day, 7),
      matchesVsBot: matchesOf.get(day)?.vs_bot ?? 0,
      matchesHuman: matchesOf.get(day)?.human ?? 0,
      dailyPlays: dailyOf.get(day)?.plays ?? 0,
      activeClubs: activityOf.get(day)?.clubs ?? 0,
      plazaPosts: plazaOf.get(day)?.posts ?? 0,
      plazaReplies: plazaOf.get(day)?.replies ?? 0,
      referralsJoined: referralsOf.get(day)?.joined ?? 0,
      referralsQualified: referralsOf.get(day)?.qualified ?? 0,
    });
  }

  const sum = (key: keyof Totals): number => rows.reduce((total, row) => total + row[key], 0);
  const totals: Totals = {
    newPlayers: sum("newPlayers"),
    newWalletLinked: sum("newWalletLinked"),
    activePlayers: activityOf.get(null)?.players ?? 0,
    matchesVsBot: sum("matchesVsBot"),
    matchesHuman: sum("matchesHuman"),
    dailyPlays: sum("dailyPlays"),
    activeClubs: activityOf.get(null)?.clubs ?? 0,
    plazaPosts: sum("plazaPosts"),
    plazaReplies: sum("plazaReplies"),
    referralsJoined: sum("referralsJoined"),
    referralsQualified: sum("referralsQualified"),
  };

  const summary = (n: 1 | 7): AdminRetentionSummary => {
    const range = retentionCohorts(window, n);
    const cells = cohorts.rows
      .filter((row) => row.day >= range.fromDay && row.day <= range.toDay)
      .map((row) => ({ cohort: row.accounts, retained: n === 1 ? row.d1 : row.d7 }));
    return { ...range, ...pooled(cells) };
  };

  const o = overall.rows[0]!;
  return {
    days,
    from: window.from,
    to: window.today,
    rows,
    totals,
    retention: { d1: summary(1), d7: summary(7) },
    overall: {
      accounts: o.accounts,
      walletLinked: o.wallet_linked,
      referralsJoined: o.referrals_joined,
      referralsQualified: o.referrals_qualified,
    },
    excluded: { accounts: o.excluded_accounts, entries: o.exclusion_entries },
  };
}

// -- exclusion list -------------------------------------------------------------------

export async function listExclusions(pool: Pool): Promise<AdminExclusionListResponse> {
  const { rows } = await pool.query<{
    id: string;
    wallet: string | null;
    account_id: string | null;
    label: string;
    added_by: string;
    created_at: Date;
    player_id: string | null;
    nickname: string | null;
  }>(
    `SELECT e.id::text AS id, e.wallet, e.account_id, e.label, e.added_by, e.created_at,
            coalesce(pa.id, pw.id) AS player_id, coalesce(pa.nickname, pw.nickname) AS nickname
     FROM metrics_exclusions e
     LEFT JOIN players pa ON pa.id = e.account_id
     LEFT JOIN players pw ON pw.wallet = e.wallet
     ORDER BY e.id DESC`,
  );
  return {
    exclusions: rows.map((row) => ({
      id: row.id,
      wallet: row.wallet,
      accountId: row.account_id,
      label: row.label,
      addedBy: row.added_by,
      createdAt: row.created_at.toISOString(),
      account: row.player_id === null ? null : { id: row.player_id, nickname: row.nickname },
    })),
  };
}

/** Inserts the keys not listed yet; `added` + `skipped` = keys.length. */
export async function insertExclusions(
  client: PoolClient,
  admin: string,
  keys: readonly ExclusionKey[],
  now: Date,
): Promise<AdminExclusionAddResponse> {
  const inserted = await client.query(
    `INSERT INTO metrics_exclusions (wallet, account_id, label, added_by, created_at)
     SELECT k.wallet, k.account_id, k.label, $4, $5
     FROM unnest($1::text[], $2::uuid[], $3::text[]) AS k(wallet, account_id, label)
     ON CONFLICT DO NOTHING`,
    [keys.map((k) => k.wallet), keys.map((k) => k.accountId), keys.map((k) => k.label), admin, now],
  );
  const added = inserted.rowCount ?? 0;
  return { added, skipped: keys.length - added };
}

/** The removed row's key and label, or undefined when no row has this id. */
export async function deleteExclusion(
  client: PoolClient,
  id: string,
): Promise<{ wallet: string | null; accountId: string | null; label: string } | undefined> {
  const { rows } = await client.query<{ wallet: string | null; account_id: string | null; label: string }>(
    `DELETE FROM metrics_exclusions WHERE id = $1 RETURNING wallet, account_id, label`,
    [id],
  );
  const row = rows[0];
  return row ? { wallet: row.wallet, accountId: row.account_id, label: row.label } : undefined;
}
