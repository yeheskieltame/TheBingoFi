/**
 * Bingo Points (BP): the season score. Pure rules, no I/O - the server's
 * points store reads an account's standing from its ledger, asks these
 * functions what to award, and appends exactly that.
 *
 * BP are a leaderboard score, never money: never staked, pooled, won from
 * another player, or transferred (CLAUDE.md non-negotiables). Every award
 * here is granted by the platform for playing; nobody else loses anything.
 */

export interface PointsConfig {
  /** Every eligible player who finishes a match without forfeiting. */
  readonly matchPlayed: number;
  /** Winning a match against humans. */
  readonly winVsHuman: number;
  /** Winning against a bot, indexed by level - 1 (levels 1-10). */
  readonly winVsBot: readonly number[];
  /** Max BP per UTC day from bot matches (played + won). */
  readonly botDailyCap: number;
  /** Max BP per UTC day from matches and the daily challenge; quest BP count toward it but are never cut (see questAward). */
  readonly dailyCap: number;
  /** A match with fewer calls than this earns nothing at all (quick throwaway matches) - see matchCounts. */
  readonly minCalls: number;
  /** A pair that already played this many human matches together in the last 24h earns no match BP from another. */
  readonly repeatPairLimit: number;
  /**
   * Daily challenge: floor(score / divisor), at most dailyChallengeMax. The
   * best possible score is 1000 (BINGO on call 16), so 100 maps it to 10.
   */
  readonly dailyChallengeDivisor: number;
  readonly dailyChallengeMax: number;
  /** Review flags, counted over the last 24h with the current match included. */
  readonly flagBotWins: number;
  readonly flagForfeits: number;
  readonly flagPairMatches: number;
}

export const POINTS_CONFIG: PointsConfig = {
  matchPlayed: 2,
  winVsHuman: 10,
  winVsBot: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
  botDailyCap: 50,
  dailyCap: 300,
  minCalls: 8,
  repeatPairLimit: 3,
  dailyChallengeDivisor: 100,
  dailyChallengeMax: 10,
  flagBotWins: 30,
  flagForfeits: 10,
  flagPairMatches: 10,
};

/** Where match BP came from - the ledger's `kind` for a match award. */
export type MatchAwardKind = "match_played" | "match_won";

/** What the ledger says about an account right now. */
export interface AccountStanding {
  /** BP accrue only to accounts with a linked wallet. */
  readonly walletLinked: boolean;
  readonly banned?: boolean;
  /** BP already earned this UTC day (admin adjustments excluded). */
  readonly earnedToday: number;
}

export interface MatchAwardParticipant extends AccountStanding {
  readonly accountId: string;
  readonly won: boolean;
  readonly forfeited: boolean;
  /** The part of earnedToday that came from bot matches. */
  readonly botEarnedToday: number;
}

export interface MatchAwardInput {
  /** Human seats only; a bot seat has no account. */
  readonly participants: readonly MatchAwardParticipant[];
  /** Set for a VS Bot match. */
  readonly botLevel: number | null;
  /** Numbers called in the match (ghost calls included). */
  readonly calls: number;
  /** Human matches each pair already played together in the last 24h (this one excluded), keyed by pairKey. */
  readonly pairMatchesLast24h?: Readonly<Record<string, number>>;
}

export interface MatchAward {
  readonly accountId: string;
  readonly kind: MatchAwardKind;
  /** Always > 0: a capped-out award is left out rather than written as zero. */
  readonly delta: number;
}

/** Order-independent key for two accounts. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function isEligible(account: Pick<AccountStanding, "walletLinked" | "banned">): boolean {
  return account.walletLinked && account.banned !== true;
}

/** The part of `raw` that still fits under `cap` after `earned`; never negative. */
export function clampToCap(raw: number, earned: number, cap: number): number {
  return Math.max(0, Math.min(raw, cap - earned));
}

/**
 * Whether a finished match counts at all. Under minCalls calls (ghost calls
 * included) it is history only: no match BP here, and the realtime layer
 * credits no XP, played/won tally, quest progress, referral or club win
 * either - a quick forfeit is not a played match.
 */
export function matchCounts(calls: number, config: PointsConfig = POINTS_CONFIG): boolean {
  return calls >= config.minCalls;
}

/** BP for beating a bot of `level`; 0 for a level outside the table. */
export function botWinPoints(level: number, config: PointsConfig = POINTS_CONFIG): number {
  return Number.isInteger(level) ? (config.winVsBot[level - 1] ?? 0) : 0;
}

function isDampened(accountId: string, input: MatchAwardInput, config: PointsConfig): boolean {
  const counts = input.pairMatchesLast24h ?? {};
  return input.participants.some(
    (other) =>
      other.accountId !== accountId && (counts[pairKey(accountId, other.accountId)] ?? 0) >= config.repeatPairLimit,
  );
}

/**
 * Per-account match awards, already capped. Nothing for: a match under
 * minCalls, an ineligible or forfeited seat, or (human matches) a seat whose
 * pairing with any opponent has hit repeatPairLimit in the last 24h. Bot-match
 * BP count against both the bot cap and the daily cap; played is granted
 * before won, so a cap trims the win first.
 */
export function awardsForMatch(input: MatchAwardInput, config: PointsConfig = POINTS_CONFIG): MatchAward[] {
  if (!matchCounts(input.calls, config)) return [];
  const vsBot = input.botLevel !== null;
  const winPoints = vsBot ? botWinPoints(input.botLevel!, config) : config.winVsHuman;
  const awards: MatchAward[] = [];

  for (const p of input.participants) {
    if (!isEligible(p) || p.forfeited) continue;
    if (!vsBot && isDampened(p.accountId, input, config)) continue;

    let earned = p.earnedToday;
    let botEarned = p.botEarnedToday;
    const raw: [MatchAwardKind, number][] = [["match_played", config.matchPlayed]];
    if (p.won) raw.push(["match_won", winPoints]);

    for (const [kind, amount] of raw) {
      let delta = clampToCap(amount, earned, config.dailyCap);
      if (vsBot) delta = clampToCap(delta, botEarned, config.botDailyCap);
      if (delta <= 0) continue;
      awards.push({ accountId: p.accountId, kind, delta });
      earned += delta;
      if (vsBot) botEarned += delta;
    }
  }
  return awards;
}

/**
 * A completed quest's reward.seasonPoints as BP; 0 when ineligible. Paid in
 * full even past the daily cap: a quest completes once per period, so the
 * catalog already bounds it, and clamping it would lose it for good (the
 * quest is completed and never pays again). It still counts toward the day's
 * earnings, so later match BP only fill what is left under the cap.
 */
export function questAward(seasonPoints: number, account: AccountStanding): number {
  if (!isEligible(account)) return 0;
  return Math.max(0, Math.floor(seasonPoints));
}

/** BP for the day's first daily-challenge play, capped; 0 when ineligible. */
export function dailyChallengeAward(
  score: number,
  account: AccountStanding,
  config: PointsConfig = POINTS_CONFIG,
): number {
  if (!isEligible(account)) return 0;
  const raw = Math.min(config.dailyChallengeMax, Math.floor(Math.max(0, score) / config.dailyChallengeDivisor));
  return clampToCap(raw, account.earnedToday, config.dailyCap);
}

export type FlagKind = "bot_farm" | "forfeit_rate" | "repeat_opponent";

/** One account's last-24h counts, the current match included. */
export interface FlagStats {
  readonly botWins24h: number;
  readonly forfeits24h: number;
  /** The most human matches this account played with any single opponent. */
  readonly maxPairMatches24h: number;
}

/** Which review flags an account's recent play warrants. */
export function flagsFor(stats: FlagStats, config: PointsConfig = POINTS_CONFIG): FlagKind[] {
  const kinds: FlagKind[] = [];
  if (stats.botWins24h >= config.flagBotWins) kinds.push("bot_farm");
  if (stats.forfeits24h >= config.flagForfeits) kinds.push("forfeit_rate");
  if (stats.maxPairMatches24h >= config.flagPairMatches) kinds.push("repeat_opponent");
  return kinds;
}
