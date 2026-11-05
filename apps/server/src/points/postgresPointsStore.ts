/**
 * The Postgres points backend (migration 003). Every write runs in one
 * transaction holding a per-account advisory lock, so the daily-cap read and
 * the ledger append can't interleave with another award for the same account.
 * Eligibility (players.wallet, players.banned_at) is read inside that
 * transaction - never from a cache - so a ban stops BP at once.
 */
import type { Pool, PoolClient } from "pg";

import {
  awardsForMatch,
  dailyChallengeAward,
  type FlagStats,
  flagsFor,
  type MatchAward,
  pairKey,
  type PointsConfig,
  questAward,
} from "@thebingofi/engine/points";
import type { PointsKind } from "@thebingofi/protocol";
import {
  awardedWin,
  awardSeason,
  busiestPair,
  DAY_MS,
  dailySourceId,
  displayName,
  displaySeason,
  farmedWins,
  flagDetail,
  LEADERBOARD_SIZE,
  matchSourceId,
  type PointsStore,
  questSourceId,
  rankEntries,
  type RaisedFlag,
  repeatPairAccounts,
  type ReviewFlagKind,
  type Season,
  utcDay,
} from "./model.ts";

type Queryable = Pick<PoolClient, "query">;

interface Standing {
  readonly walletLinked: boolean;
  readonly banned: boolean;
  readonly earnedToday: number;
  readonly botEarnedToday: number;
}

interface LedgerInsert {
  readonly accountId: string;
  readonly seasonId: string;
  readonly delta: number;
  readonly kind: PointsKind;
  readonly sourceId: string;
  readonly createdAt: Date;
}

async function loadSeasons(q: Queryable): Promise<Season[]> {
  const { rows } = await q.query<{
    id: string;
    name: string;
    starts_at: Date;
    ends_at: Date | null;
    snapshot_at: Date | null;
  }>(`SELECT id, name, starts_at, ends_at, snapshot_at FROM seasons`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    snapshotAt: r.snapshot_at,
  }));
}

/**
 * Eligibility plus today's earnings (UTC day of `at`, admin adjustments
 * excluded). The bot share joins match rows to their match through the
 * source id (`match:<id>:...`); the CASE keeps the uuid cast off other kinds.
 */
async function standing(q: Queryable, accountId: string, at: Date): Promise<Standing> {
  const { start, end } = utcDay(at);
  const { rows } = await q.query<{
    wallet: string | null;
    banned: boolean;
    earned_today: number;
    bot_earned_today: number;
  }>(
    `SELECT p.wallet, p.banned_at IS NOT NULL AS banned,
       COALESCE((SELECT SUM(l.delta) FROM points_ledger l
                 WHERE l.account_id = p.id AND l.kind <> 'admin_adjust'
                   AND l.created_at >= $2 AND l.created_at < $3), 0)::int AS earned_today,
       COALESCE((SELECT SUM(l.delta) FROM points_ledger l
                 JOIN match_results m ON m.id = CASE WHEN l.kind IN ('match_played', 'match_won')
                                                     THEN split_part(l.source_id, ':', 2)::uuid END
                 WHERE l.account_id = p.id AND l.kind IN ('match_played', 'match_won')
                   AND m.bot_level IS NOT NULL
                   AND l.created_at >= $2 AND l.created_at < $3), 0)::int AS bot_earned_today
     FROM players p WHERE p.id = $1`,
    [accountId, start, end],
  );
  const row = rows[0];
  if (!row) return { walletLinked: false, banned: false, earnedToday: 0, botEarnedToday: 0 };
  return {
    walletLinked: row.wallet !== null,
    banned: row.banned,
    earnedToday: row.earned_today,
    botEarnedToday: row.bot_earned_today,
  };
}

/** Appends one ledger row and its balance unless the source was already paid; returns the delta written. */
async function append(q: Queryable, row: LedgerInsert): Promise<number> {
  if (row.delta <= 0) return 0;
  const inserted = await q.query(
    `INSERT INTO points_ledger (account_id, season_id, delta, kind, source_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (source_id) DO NOTHING`,
    [row.accountId, row.seasonId, row.delta, row.kind, row.sourceId, row.createdAt],
  );
  if (inserted.rowCount !== 1) return 0;
  await q.query(
    `INSERT INTO points_balances (account_id, season_id, balance) VALUES ($1, $2, $3)
     ON CONFLICT (account_id, season_id) DO UPDATE SET balance = points_balances.balance + EXCLUDED.balance`,
    [row.accountId, row.seasonId, row.delta],
  );
  return row.delta;
}

const BOT_WINS_24H = `SELECT count(*)::int AS n FROM match_participants mp
  JOIN match_results m ON m.id = mp.match_id
  WHERE mp.account_id = $1 AND m.ended_at > $2 AND m.bot_level IS NOT NULL AND mp.won`;

const FORFEITS_24H = `SELECT count(*)::int AS n FROM match_participants mp
  JOIN match_results m ON m.id = mp.match_id
  WHERE mp.account_id = $1 AND m.ended_at > $2 AND mp.forfeited`;

/** $1 account, $2 the UTC day's start: its human wins that day, split by whether they counted (farmedWins). */
const HUMAN_WINS_TODAY = `SELECT count(*) FILTER (WHERE NOT mp.win_counted)::int AS uncounted,
    count(*) FILTER (WHERE mp.win_counted)::int AS counted
  FROM match_participants mp JOIN match_results m ON m.id = mp.match_id
  WHERE mp.account_id = $1 AND m.ended_at >= $2 AND m.bot_level IS NULL AND mp.won`;

async function count(q: Queryable, sql: string, accountId: string, since: Date): Promise<number> {
  const { rows } = await q.query<{ n: number }>(sql, [accountId, since]);
  return rows[0]?.n ?? 0;
}

/** `config` is read per award, so a back office change applies to the next match. */
export function createPostgresPointsStore(pg: Pool, config: () => PointsConfig): PointsStore {
  /** BEGIN, lock every account (sorted, so two transactions never wait on each other in a cycle), run, COMMIT. */
  async function inAccountTransaction<T>(accountIds: readonly string[], fn: (client: PoolClient) => Promise<T>) {
    const client = await pg.connect();
    try {
      await client.query("BEGIN");
      for (const id of [...new Set(accountIds)].sort()) {
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1::uuid::text))", [id]);
      }
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackErr) {
        // Rethrow the original below; it explains the failure.
        console.error("[points] ROLLBACK failed:", rollbackErr);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function balanceIn(seasonId: string, accountId: string): Promise<number> {
    const { rows } = await pg.query<{ balance: number }>(
      `SELECT balance FROM points_balances WHERE account_id = $1 AND season_id = $2`,
      [accountId, seasonId],
    );
    return rows[0]?.balance ?? 0;
  }

  function awardOne(
    accountId: string,
    at: Date,
    kind: PointsKind,
    sourceId: string,
    amountFor: (standing: Standing) => number,
  ): Promise<number> {
    return inAccountTransaction([accountId], async (client) => {
      const season = awardSeason(await loadSeasons(client));
      if (!season) return 0;
      const delta = amountFor(await standing(client, accountId, at));
      return append(client, { accountId, seasonId: season.id, delta, kind, sourceId, createdAt: at });
    });
  }

  return {
    recordMatch(record) {
      const ids = record.participants.map((p) => p.accountId);
      return inAccountTransaction(ids, async (client) => {
        const at = record.endedAt;
        const inserted = await client.query(
          `INSERT INTO match_results (id, room_code, mode, bot_level, calls, end_reason, started_at, ended_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
          [
            record.matchId,
            record.roomCode,
            record.mode,
            record.botLevel,
            record.calls,
            record.endReason,
            record.startedAt,
            at,
          ],
        );
        if (inserted.rowCount !== 1) return { recorded: false, awards: [], flags: [], repeatPair: [] };

        const since = new Date(at.getTime() - DAY_MS);
        const vsBot = record.botLevel !== null;
        const earlierPairs: Record<string, number> = {};
        if (!vsBot && ids.length > 1) {
          const { rows } = await client.query<{ a: string; b: string; n: number }>(
            `SELECT x.account_id AS a, y.account_id AS b, count(*)::int AS n
             FROM match_participants x
             JOIN match_participants y ON y.match_id = x.match_id AND x.account_id < y.account_id
             JOIN match_results m ON m.id = x.match_id
             WHERE x.account_id = ANY($1::uuid[]) AND y.account_id = ANY($1::uuid[])
               AND m.bot_level IS NULL AND m.ended_at > $2 AND m.id <> $3
             GROUP BY 1, 2`,
            [ids, since, record.matchId],
          );
          for (const row of rows) earlierPairs[pairKey(row.a, row.b)] = row.n;
        }

        const day = utcDay(at).day;
        for (const p of record.participants) {
          await client.query(
            `INSERT INTO match_participants (match_id, account_id, won, forfeited, win_counted)
             VALUES ($1, $2, $3, $4, $5)`,
            [record.matchId, p.accountId, p.won, p.forfeited, p.winCounted !== false],
          );
          await client.query(`INSERT INTO activity_days (account_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
            p.accountId,
            day,
          ]);
          // The name they last played under, unless a back office rename pinned one (that name sticks).
          // NUL can't be stored; seat names are validated, this just keeps one bad string from voiding the whole record.
          await client.query(
            `UPDATE players SET nickname = $2 WHERE id = $1 AND NOT nickname_pinned AND nickname IS DISTINCT FROM $2`,
            [p.accountId, p.nickname.replaceAll("\0", "")],
          );
        }

        const awards: MatchAward[] = [];
        const season = awardSeason(await loadSeasons(client));
        if (season) {
          const participants = [];
          for (const p of record.participants)
            participants.push({ ...p, won: awardedWin(p), ...(await standing(client, p.accountId, at)) });
          const owed = awardsForMatch(
            { participants, botLevel: record.botLevel, calls: record.calls, pairMatchesLast24h: earlierPairs },
            config(),
          );
          for (const award of owed) {
            const sourceId = matchSourceId(record.matchId, award.kind, award.accountId);
            if ((await append(client, { ...award, seasonId: season.id, sourceId, createdAt: at })) > 0) {
              awards.push(award);
            }
          }
        }

        const flags: RaisedFlag[] = [];
        for (const p of record.participants) {
          const pair = vsBot ? { matches: 0 } : busiestPair(p.accountId, record.participants, earlierPairs);
          const stats: FlagStats = {
            botWins24h: vsBot && p.won ? await count(client, BOT_WINS_24H, p.accountId, since) : 0,
            forfeits24h: p.forfeited ? await count(client, FORFEITS_24H, p.accountId, since) : 0,
            maxPairMatches24h: pair.matches,
          };
          const raised: { kind: ReviewFlagKind; detail: Record<string, unknown> }[] = flagsFor(stats, config()).map(
            (kind) => ({ kind, detail: flagDetail(kind, record.matchId, stats, pair.opponent) }),
          );
          if (p.winCounted === false) {
            const { rows } = await client.query<{ uncounted: number; counted: number }>(HUMAN_WINS_TODAY, [
              p.accountId,
              utcDay(at).start,
            ]);
            const { uncounted, counted } = rows[0]!;
            if (farmedWins(uncounted, counted)) {
              raised.push({ kind: "farmed_wins", detail: { matchId: record.matchId, uncounted, counted } });
            }
          }
          for (const { kind, detail } of raised) {
            // At most one OPEN flag per kind; the account lock makes the check-then-insert safe. A
            // repeat_opponent flag an admin resolved stays quiet for that pair for the next 24h.
            const raised = await client.query(
              `INSERT INTO account_flags (account_id, kind, detail)
               SELECT $1::uuid, $2::text, $3::jsonb
               WHERE NOT EXISTS (
                 SELECT 1 FROM account_flags WHERE account_id = $1::uuid AND kind = $2::text
                   AND (status = 'open'
                        OR ($2::text = 'repeat_opponent' AND resolved_at > $4
                            AND detail->>'opponent' = $3::jsonb->>'opponent'))
               )`,
              [p.accountId, kind, JSON.stringify(detail), since],
            );
            if (raised.rowCount === 1) flags.push({ accountId: p.accountId, kind, detail });
          }
        }

        const repeatPair = repeatPairAccounts(record.participants, earlierPairs, config().repeatPairLimit);
        return { recorded: true, awards, flags, repeatPair };
      });
    },

    awardQuest(input) {
      return awardOne(input.accountId, input.at ?? new Date(), "quest", questSourceId(input), (s) =>
        questAward(input.seasonPoints, s),
      );
    },

    async awardDaily(input) {
      if (input.nickname) {
        // Names an unnamed account, so a Daily-only player isn't a bare wallet; a match's name replaces it.
        await pg.query(`UPDATE players SET nickname = $2 WHERE id = $1 AND nickname IS NULL`, [
          input.accountId,
          input.nickname,
        ]);
      }
      return awardOne(input.accountId, input.at ?? new Date(), "daily", dailySourceId(input), (s) =>
        dailyChallengeAward(input.score, s, config()),
      );
    },

    async touchActivity(accountId, at = new Date()) {
      await pg.query(`INSERT INTO activity_days (account_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
        accountId,
        utcDay(at).day,
      ]);
    },

    async seasonBalance(accountId) {
      const season = displaySeason(await loadSeasons(pg));
      return season ? balanceIn(season.id, accountId) : 0;
    },

    async currentSeasonId() {
      return displaySeason(await loadSeasons(pg))?.id;
    },

    async summary(accountId, at = new Date()) {
      const season = displaySeason(await loadSeasons(pg))!;
      const [s, balance] = await Promise.all([standing(pg, accountId, at), balanceIn(season.id, accountId)]);
      let rank: number | undefined;
      if (balance > 0) {
        const { rows } = await pg.query<{ ahead: number }>(
          `SELECT count(*)::int AS ahead FROM points_balances b JOIN players p ON p.id = b.account_id
           WHERE b.season_id = $1 AND b.balance > $2 AND p.wallet IS NOT NULL AND p.banned_at IS NULL`,
          [season.id, balance],
        );
        rank = rows[0]!.ahead + 1;
      }
      return {
        seasonId: season.id,
        seasonName: season.name,
        balance,
        ...(rank === undefined ? {} : { rank }),
        eligible: s.walletLinked && !s.banned,
        earnedToday: s.earnedToday,
        dailyCap: config().dailyCap,
      };
    },

    async leaderboard() {
      const season = displaySeason(await loadSeasons(pg))!;
      const { rows } = await pg.query<{ nickname: string | null; wallet: string; balance: number }>(
        `SELECT p.nickname, p.wallet, b.balance FROM points_balances b JOIN players p ON p.id = b.account_id
         WHERE b.season_id = $1 AND b.balance > 0 AND p.wallet IS NOT NULL AND p.banned_at IS NULL
         ORDER BY b.balance DESC, b.account_id LIMIT $2`,
        [season.id, LEADERBOARD_SIZE],
      );
      const entries = rankEntries(
        rows.map((r) => ({ nickname: displayName(r.nickname, r.wallet), wallet: r.wallet, balance: r.balance })),
      );
      return { seasonId: season.id, seasonName: season.name, entries };
    },
  };
}
