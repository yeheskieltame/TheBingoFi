/**
 * Bingo Points (BP) ledger, match records, review flags and activity days.
 *
 * Every BP award goes through here: the realtime layer records each finished
 * match once (realtime/matchEnd.ts's finishMatch) and reports completed quests;
 * the HTTP layer reports the day's first daily-challenge play. The rules -
 * who is eligible, how much, the caps - are engine/points's pure functions;
 * a store only reads an account's standing, asks them, and appends the
 * answer. Every ledger row carries a unique source id, so replaying an award
 * is a no-op.
 *
 * Two backends behind one interface (./model.ts's PointsStore), picked by
 * db/pool.ts's `pool` like every other store: in-memory below (resets on
 * restart; dev and tests) and Postgres (./postgresPointsStore.ts).
 */
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import type { IdentityStore } from "../identity/identity.ts";
import {
  awardsForMatch,
  dailyChallengeAward,
  type FlagStats,
  flagsFor,
  isEligible,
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
  type MatchRecord,
  matchSourceId,
  type PointsStore,
  questSourceId,
  rankEntries,
  type RaisedFlag,
  repeatPairAccounts,
  type Season,
  utcDay,
} from "./model.ts";
import { getPointsConfig } from "../liveops/liveOps.ts";
import { createPostgresPointsStore } from "./postgresPointsStore.ts";

export type * from "./model.ts";

/** What the in-memory backend needs from the identity store; Postgres reads `players` itself. */
export type AccountLookup = Pick<IdentityStore, "walletOf" | "isBanned">;

export interface PointsStoreOptions {
  readonly config?: PointsConfig;
  /** In-memory only: the season table (default: one running "S1"). Postgres reads `seasons`. */
  readonly seasons?: readonly Season[];
}

interface LedgerRow {
  readonly accountId: string;
  readonly seasonId: string;
  readonly delta: number;
  readonly kind: PointsKind;
  readonly sourceId: string;
  readonly createdAt: Date;
  /** Match rows only: whether that match was against a bot (the bot cap reads it). */
  readonly vsBot?: boolean;
}

interface Facts {
  readonly wallet: string | null;
  readonly walletLinked: boolean;
  readonly banned: boolean;
}

function createInMemoryPointsStore(accounts: AccountLookup, opts: PointsStoreOptions): PointsStore {
  const config = (): PointsConfig => opts.config ?? getPointsConfig();
  const seasons = opts.seasons ?? [
    { id: "S1", name: "Season 1", startsAt: new Date(0), endsAt: null, snapshotAt: null },
  ];
  const matches = new Map<string, MatchRecord>();
  const ledger: LedgerRow[] = [];
  const paidSources = new Set<string>();
  const balances = new Map<string, number>();
  const openFlags = new Set<string>();
  const nicknames = new Map<string, string>();

  const balanceKey = (seasonId: string, accountId: string) => `${seasonId}:${accountId}`;

  async function factsOf(accountId: string): Promise<Facts> {
    const [wallet, banned] = await Promise.all([accounts.walletOf(accountId), accounts.isBanned(accountId)]);
    return { wallet, walletLinked: wallet !== null, banned };
  }

  function earnedToday(accountId: string, at: Date, botOnly = false): number {
    const { start, end } = utcDay(at);
    let sum = 0;
    for (const row of ledger) {
      if (row.accountId !== accountId || row.kind === "admin_adjust") continue;
      if (row.createdAt < start || row.createdAt >= end || (botOnly && row.vsBot !== true)) continue;
      sum += row.delta;
    }
    return sum;
  }

  /** Appends a ledger row unless its source was already paid; returns the delta written. */
  function append(row: LedgerRow): number {
    if (row.delta <= 0 || paidSources.has(row.sourceId)) return 0;
    paidSources.add(row.sourceId);
    ledger.push(row);
    const key = balanceKey(row.seasonId, row.accountId);
    balances.set(key, (balances.get(key) ?? 0) + row.delta);
    return row.delta;
  }

  function matchesSince(accountId: string, since: Date): MatchRecord[] {
    return [...matches.values()].filter(
      (m) => m.endedAt > since && m.participants.some((p) => p.accountId === accountId),
    );
  }

  /** Positive, wallet-linked, non-banned balances of a season, high to low (ties by account id). */
  async function rankedRows(seasonId: string) {
    const prefix = `${seasonId}:`;
    const candidates = [...balances]
      .filter(([key, balance]) => key.startsWith(prefix) && balance > 0)
      .map(([key, balance]) => ({ accountId: key.slice(prefix.length), balance }));
    const rows = await Promise.all(candidates.map(async (c) => ({ ...c, ...(await factsOf(c.accountId)) })));
    return rows
      .filter((row) => isEligible(row))
      .sort((a, b) => b.balance - a.balance || (a.accountId < b.accountId ? -1 : 1))
      .map((row) => ({
        nickname: displayName(nicknames.get(row.accountId), row.wallet!),
        wallet: row.wallet!,
        balance: row.balance,
      }));
  }

  async function awardOne(
    accountId: string,
    at: Date,
    kind: PointsKind,
    sourceId: string,
    amountFor: (standing: Facts & { earnedToday: number }) => number,
  ): Promise<number> {
    const facts = await factsOf(accountId);
    // No await from here on: the cap read and the append are atomic.
    const season = awardSeason(seasons);
    if (!season) return 0;
    const delta = amountFor({ ...facts, earnedToday: earnedToday(accountId, at) });
    return append({ accountId, seasonId: season.id, delta, kind, sourceId, createdAt: at });
  }

  return {
    async recordMatch(record) {
      const facts = new Map<string, Facts>();
      for (const p of record.participants) facts.set(p.accountId, await factsOf(p.accountId));
      // No await from here on: the whole record is atomic, like the Postgres transaction.
      if (matches.has(record.matchId)) return { recorded: false, awards: [], flags: [], repeatPair: [] };

      const at = record.endedAt;
      const since = new Date(at.getTime() - DAY_MS);
      const vsBot = record.botLevel !== null;
      const earlierPairs: Record<string, number> = {};
      if (!vsBot) {
        for (const a of record.participants) {
          for (const b of record.participants) {
            if (a.accountId >= b.accountId) continue;
            earlierPairs[pairKey(a.accountId, b.accountId)] = matchesSince(a.accountId, since).filter(
              (m) => m.botLevel === null && m.participants.some((p) => p.accountId === b.accountId),
            ).length;
          }
        }
      }

      matches.set(record.matchId, record);
      for (const p of record.participants) nicknames.set(p.accountId, p.nickname); // the latest name played under

      const awards: MatchAward[] = [];
      const season = awardSeason(seasons);
      if (season) {
        const owed = awardsForMatch(
          {
            participants: record.participants.map((p) => ({
              ...p,
              won: awardedWin(p),
              ...facts.get(p.accountId)!,
              earnedToday: earnedToday(p.accountId, at),
              botEarnedToday: earnedToday(p.accountId, at, true),
            })),
            botLevel: record.botLevel,
            calls: record.calls,
            pairMatchesLast24h: earlierPairs,
          },
          config(),
        );
        for (const award of owed) {
          const sourceId = matchSourceId(record.matchId, award.kind, award.accountId);
          const row = { ...award, seasonId: season.id, sourceId, createdAt: at, vsBot };
          if (append(row) > 0) awards.push(award);
        }
      }

      const flags: RaisedFlag[] = [];
      for (const p of record.participants) {
        const recent = matchesSince(p.accountId, since);
        const seatOf = (m: MatchRecord) => m.participants.find((q) => q.accountId === p.accountId)!;
        const pair = vsBot ? { matches: 0 } : busiestPair(p.accountId, record.participants, earlierPairs);
        const stats: FlagStats = {
          botWins24h: vsBot && p.won ? recent.filter((m) => m.botLevel !== null && seatOf(m).won).length : 0,
          forfeits24h: p.forfeited ? recent.filter((m) => seatOf(m).forfeited).length : 0,
          maxPairMatches24h: pair.matches,
        };
        const raised: RaisedFlag[] = flagsFor(stats, config()).map((kind) => ({
          accountId: p.accountId,
          kind,
          detail: flagDetail(kind, record.matchId, stats, pair.opponent),
        }));
        if (p.winCounted === false) {
          const humanWins = matchesSince(p.accountId, new Date(utcDay(at).start.getTime() - 1)).filter(
            (m) => m.botLevel === null && seatOf(m).won,
          );
          const uncounted = humanWins.filter((m) => seatOf(m).winCounted === false).length;
          const counted = humanWins.length - uncounted;
          if (farmedWins(uncounted, counted)) {
            raised.push({
              accountId: p.accountId,
              kind: "farmed_wins",
              detail: { matchId: record.matchId, uncounted, counted },
            });
          }
        }
        for (const flag of raised) {
          const key = `${p.accountId}:${flag.kind}`;
          if (openFlags.has(key)) continue;
          openFlags.add(key);
          flags.push(flag);
        }
      }

      const repeatPair = repeatPairAccounts(record.participants, earlierPairs, config().repeatPairLimit);
      return { recorded: true, awards, flags, repeatPair };
    },

    awardQuest(input) {
      return awardOne(input.accountId, input.at ?? new Date(), "quest", questSourceId(input), (standing) =>
        questAward(input.seasonPoints, standing),
      );
    },

    awardDaily(input) {
      if (input.nickname && !nicknames.has(input.accountId)) nicknames.set(input.accountId, input.nickname);
      return awardOne(input.accountId, input.at ?? new Date(), "daily", dailySourceId(input), (standing) =>
        dailyChallengeAward(input.score, standing, config()),
      );
    },

    // Only the back office reads activity days, and it runs on Postgres.
    async touchActivity() {},

    async seasonBalance(accountId) {
      const season = displaySeason(seasons);
      return season ? (balances.get(balanceKey(season.id, accountId)) ?? 0) : 0;
    },

    async currentSeasonId() {
      return displaySeason(seasons)?.id;
    },

    async summary(accountId, at = new Date()) {
      const season = displaySeason(seasons)!;
      const facts = await factsOf(accountId);
      const balance = balances.get(balanceKey(season.id, accountId)) ?? 0;
      const ahead = balance > 0 ? (await rankedRows(season.id)).filter((row) => row.balance > balance).length : 0;
      return {
        seasonId: season.id,
        seasonName: season.name,
        balance,
        ...(balance > 0 ? { rank: ahead + 1 } : {}),
        eligible: isEligible(facts),
        earnedToday: earnedToday(accountId, at),
        dailyCap: config().dailyCap,
      };
    },

    async leaderboard() {
      const season = displaySeason(seasons)!;
      const rows = (await rankedRows(season.id)).slice(0, LEADERBOARD_SIZE);
      return { seasonId: season.id, seasonName: season.name, entries: rankEntries(rows) };
    },
  };
}

/** Postgres when `pg` (default: db/pool.ts's pool) is set, else in-memory backed by `accounts`. */
export function createPointsStore(
  accounts: AccountLookup,
  pg: Pool | undefined = defaultPool,
  opts: PointsStoreOptions = {},
): PointsStore {
  return pg
    ? createPostgresPointsStore(pg, () => opts.config ?? getPointsConfig())
    : createInMemoryPointsStore(accounts, opts);
}
