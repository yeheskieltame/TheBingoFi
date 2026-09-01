/** One row of GET /daily/leaderboard — best score for a nickname on a given day. */
export interface LeaderboardEntry {
  readonly nickname: string;
  readonly score: number;
  readonly callsToBingo: number;
}
