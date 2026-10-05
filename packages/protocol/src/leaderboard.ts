/** One row of GET /daily/leaderboard — one account's first (and only scored) play of the day. */
export interface LeaderboardEntry {
  readonly nickname: string;
  readonly score: number;
  readonly callsToBingo: number;
}
