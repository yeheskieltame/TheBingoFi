/**
 * Player progression as served by GET /progression/:playerId (the URL
 * segment is the stable accountId, same convention as /quests/progress).
 * Level fields are derived server-side from engine progression's levelForXp
 * so every client renders the same curve.
 */
export interface ProgressionView {
  readonly xp: number;
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForNextLevel: number;
  readonly seasonPoints: number;
  readonly wins: number;
  readonly matchesPlayed: number;
}

/**
 * GET /profile/:address - another player's public card, looked up by the
 * wallet they linked (guests have no public profile). Never carries the
 * account id.
 */
export interface PublicProfileResponse extends ProgressionView {
  /** The name they last played under; null before their first match. */
  readonly nickname: string | null;
  /** 1-based season rank by Bingo Points; absent while their balance is zero. */
  readonly seasonRank?: number;
  /** Consecutive days of Daily Challenge play. */
  readonly dailyStreak: number;
  /** Cosmetic ids earned from quests (a quest reward's cosmeticId, e.g. "badge_bot_lv10_slayer"), oldest first. */
  readonly cosmetics: readonly string[];
}
