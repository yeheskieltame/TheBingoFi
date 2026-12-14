/** Read-only dashboards (overview, points, referrals, metrics) and metrics exclusions. */
import type { AdminPointsOverviewResponse } from "@thebingofi/protocol";

import { deleteExclusion, insertExclusions, listExclusions, metricsWindow, readMetrics } from "./metrics.ts";
import { readOnchainMetrics } from "./onchainMetrics.ts";
import type { AdminStore } from "./store.ts";
import { DAY_MS, notFound, iso, runningSeason, type StoreBase } from "./storeShared.ts";

export function metricsOps({
  pool,
  clock,
  write,
  onchain,
}: StoreBase): Pick<
  AdminStore,
  "overview" | "pointsOverview" | "listReferrals" | "metrics" | "listExclusions" | "addExclusions" | "removeExclusion"
> {
  return {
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
