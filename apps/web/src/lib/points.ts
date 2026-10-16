import type { PointsSummaryResponse } from "@thebingofi/protocol";

/** Share of today's BP cap already earned, 0..100. */
export function dailyCapPercent(summary: Pick<PointsSummaryResponse, "earnedToday" | "dailyCap">): number {
  if (summary.dailyCap <= 0) return 0;
  return Math.min(100, Math.round((summary.earnedToday / summary.dailyCap) * 100));
}

/**
 * Today's BP as the "{earned}/{cap} BP today" line shows it: never past the
 * cap. Quest BP are paid on top of it (and counted in earnedToday), so the raw
 * number can read 545/300.
 */
export function dailyEarnedShown(summary: Pick<PointsSummaryResponse, "earnedToday" | "dailyCap">): number {
  return Math.max(0, Math.min(summary.earnedToday, summary.dailyCap));
}

/** "0x1234…abcd" for leaderboard rows. */
export function shortWallet(wallet: string): string {
  return wallet.length > 12 ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : wallet;
}
