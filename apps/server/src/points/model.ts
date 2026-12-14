/**
 * Types and small pure helpers shared by both points backends
 * (./pointsStore.ts in-memory, ./postgresPointsStore.ts), so they agree on
 * source ids, days, seasons, ranking and flag details.
 */
import { type FlagKind, type FlagStats, type MatchAward, pairKey } from "@thebingofi/engine/points";
import type {
  PointsKind,
  PointsLeaderboardEntry,
  PointsLeaderboardResponse,
  PointsSummaryResponse,
  RoomMode,
} from "@thebingofi/protocol";

export interface MatchParticipantRecord {
  readonly accountId: string;
  /** The nickname used in this match; becomes the account's display name unless the back office renamed it. */
  readonly nickname: string;
  readonly won: boolean;
  readonly forfeited: boolean;
  /**
   * False for a win over no established opponent (realtime/server.ts's
   * winCounts): recorded as a win, but no match_won BP, and it feeds the
   * farmed_wins review flag. Absent means it counts.
   */
  readonly winCounted?: boolean;
}

/** One finished match, as realtime/matchEnd.ts's finishMatch reports it. */
export interface MatchRecord {
  readonly matchId: string;
  readonly roomCode: string;
  readonly mode: RoomMode;
  /** Set for a VS Bot match. */
  readonly botLevel: number | null;
  /** Numbers called (ghost calls included). */
  readonly calls: number;
  readonly endReason: "bingo" | "forfeit";
  readonly startedAt: Date;
  readonly endedAt: Date;
  /** Human seats only; bot seats have no account. */
  readonly participants: readonly MatchParticipantRecord[];
}

/** The engine's flags plus farmed_wins (see farmedWins). */
export type ReviewFlagKind = FlagKind | "farmed_wins";

export interface RaisedFlag {
  readonly accountId: string;
  readonly kind: ReviewFlagKind;
  readonly detail: Readonly<Record<string, unknown>>;
}

/** Uncounted human wins (winCounted false) in a UTC day before farmed_wins can be raised. */
export const FLAG_UNCOUNTED_WINS = 5;

/**
 * BIN-68 review flag: an account whose human wins today are mostly over
 * opponents that aren't established - the throwaway-guest farm. Those wins
 * already paid nothing; the flag puts the account in the back office's
 * review queue. Never a ban.
 */
export function farmedWins(uncountedToday: number, countedToday: number): boolean {
  return uncountedToday >= FLAG_UNCOUNTED_WINS && uncountedToday > countedToday;
}

/** The won flag awardsForMatch sees: a win that doesn't count earns the played BP only. */
export function awardedWin(p: MatchParticipantRecord): boolean {
  return p.won && p.winCounted !== false;
}

export interface MatchRecordResult {
  /** False when this match id was already recorded (a replay): nothing was written. */
  readonly recorded: boolean;
  readonly awards: readonly MatchAward[];
  readonly flags: readonly RaisedFlag[];
  /**
   * Accounts that had already played repeatPairLimit human matches with an
   * opponent at this table in the last 24h: no match BP, and their win
   * doesn't count for the Club Battle either (realtime/server.ts).
   */
  readonly repeatPair: readonly string[];
}

/** The participants of a human match that hit the repeat-pair limit (engine points' awardsForMatch dampening). */
export function repeatPairAccounts(
  participants: readonly MatchParticipantRecord[],
  earlierPairMatches: Readonly<Record<string, number>>,
  limit: number,
): string[] {
  return participants
    .filter((p) =>
      participants.some(
        (other) =>
          other.accountId !== p.accountId && (earlierPairMatches[pairKey(p.accountId, other.accountId)] ?? 0) >= limit,
      ),
    )
    .map((p) => p.accountId);
}

export interface QuestAwardInput {
  readonly accountId: string;
  readonly questId: string;
  /** The quest window's period key (quest.ts's periodKeyFor), so each period pays once. */
  readonly periodKey: string;
  readonly seasonPoints: number;
  readonly at?: Date;
}

export interface DailyAwardInput {
  readonly accountId: string;
  /** The server's UTC day, "YYYY-MM-DD". */
  readonly date: string;
  readonly score: number;
  /** The name played under; becomes the account's display name if it has none yet (a match's name replaces it). */
  readonly nickname?: string;
  readonly at?: Date;
}

export interface PointsStore {
  /** Writes the match, its participants, BP awards and review flags at once. Runs once per match id. */
  recordMatch(record: MatchRecord): Promise<MatchRecordResult>;
  /** BP for a completed quest; returns the delta written (0 when ineligible, capped out, or already paid). */
  awardQuest(input: QuestAwardInput): Promise<number>;
  /** BP for the day's first daily-challenge play; same return convention as awardQuest. */
  awardDaily(input: DailyAwardInput): Promise<number>;
  /** Marks the account active on `at`'s UTC day (DAU and retention). */
  touchActivity(accountId: string, at?: Date): Promise<void>;
  /** The account's balance in the current season (the running one, else the latest). */
  seasonBalance(accountId: string): Promise<number>;
  /** The current season's id (the running one, else the latest) - what season-window quests key their period on. */
  currentSeasonId(): Promise<string | undefined>;
  summary(accountId: string, at?: Date): Promise<PointsSummaryResponse>;
  /** Top LEADERBOARD_SIZE wallet-linked, non-banned positive balances of the current season. */
  leaderboard(): Promise<PointsLeaderboardResponse>;
}

export const LEADERBOARD_SIZE = 50;
export const DAY_MS = 86_400_000;

export interface Season {
  readonly id: string;
  readonly name: string;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly snapshotAt: Date | null;
}

export interface UtcDay {
  /** "YYYY-MM-DD". */
  readonly day: string;
  readonly start: Date;
  readonly end: Date;
}

export function utcDay(at: Date): UtcDay {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  return { day: start.toISOString().slice(0, 10), start, end: new Date(start.getTime() + DAY_MS) };
}

export function matchSourceId(matchId: string, kind: PointsKind, accountId: string): string {
  return `match:${matchId}:${kind}:${accountId}`;
}

export function questSourceId(input: QuestAwardInput): string {
  return `quest:${input.questId}:${input.periodKey}:${input.accountId}`;
}

export function dailySourceId(input: DailyAwardInput): string {
  return `daily:${input.date}:${input.accountId}`;
}

/** The leaderboard name of an account that never played a match under a nickname. */
export function displayName(nickname: string | null | undefined, wallet: string): string {
  return nickname ?? `${wallet.slice(0, 6)}...${wallet.slice(-4)}`;
}

/** The season awards go to: the running one (no ends_at, latest start), unless it is frozen. */
export function awardSeason(seasons: readonly Season[]): Season | undefined {
  const running = seasons
    .filter((s) => s.endsAt === null)
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];
  return running && running.snapshotAt === null ? running : undefined;
}

/** The season shown to players: the running one, else the most recent. */
export function displaySeason(seasons: readonly Season[]): Season | undefined {
  return [...seasons].sort(
    (a, b) => Number(a.endsAt !== null) - Number(b.endsAt !== null) || b.startsAt.getTime() - a.startsAt.getTime(),
  )[0];
}

/** Competition ranking (1, 2, 2, 4) over rows already sorted high to low. */
export function rankEntries(
  rows: readonly { readonly nickname: string; readonly wallet: string; readonly balance: number }[],
): PointsLeaderboardEntry[] {
  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || rows[i - 1]!.balance !== row.balance) rank = i + 1;
    return { rank, ...row };
  });
}

/** The opponent in this match `accountId` has played most in 24h, counting this match. */
export function busiestPair(
  accountId: string,
  participants: readonly MatchParticipantRecord[],
  earlierPairMatches: Readonly<Record<string, number>>,
): { readonly opponent?: string; readonly matches: number } {
  let best: { opponent?: string; matches: number } = { matches: 0 };
  for (const other of participants) {
    if (other.accountId === accountId) continue;
    const matches = (earlierPairMatches[pairKey(accountId, other.accountId)] ?? 0) + 1;
    if (matches > best.matches) best = { opponent: other.accountId, matches };
  }
  return best;
}

/** What an admin reviewing a flag sees first: the match that raised it and the count behind it. */
export function flagDetail(
  kind: FlagKind,
  matchId: string,
  stats: FlagStats,
  opponent: string | undefined,
): Record<string, unknown> {
  const count = {
    bot_farm: stats.botWins24h,
    forfeit_rate: stats.forfeits24h,
    repeat_opponent: stats.maxPairMatches24h,
  };
  return { matchId, count24h: count[kind], ...(kind === "repeat_opponent" && opponent ? { opponent } : {}) };
}
