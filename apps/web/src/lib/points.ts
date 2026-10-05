import type { PointsSummaryResponse } from "@thebingofi/protocol";

/** Share of today's BP cap already earned, 0..100. */
export function dailyCapPercent(summary: Pick<PointsSummaryResponse, "earnedToday" | "dailyCap">): number {
  if (summary.dailyCap <= 0) return 0;
  return Math.min(100, Math.round((summary.earnedToday / summary.dailyCap) * 100));
}

/** "0x1234…abcd" for leaderboard rows. */
export function shortWallet(wallet: string): string {
  return wallet.length > 12 ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : wallet;
}
