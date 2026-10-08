import type { QuestProgress } from "@thebingofi/protocol";

/**
 * What the own-account profile (app/profile/page.tsx) DERIVES, as plain
 * functions - the page only renders what these return (this app has no DOM
 * test harness; see web/README.md's "Division of work": pure logic belongs in
 * lib/, components just render, the same split lib/homeDashboard.ts uses for
 * Home).
 *
 * Honesty (CLAUDE.md - the server is authoritative): nothing here invents a
 * figure. "No data yet" and "the server says zero" are deliberately
 * different return values, so the page can print a dash for the first and a
 * real 0 for the second.
 */

export interface QuestSummary {
  /** Quests the SERVER has marked completed for the active period. */
  readonly completed: number;
  /** Progress rows the server holds for this account in that period. */
  readonly total: number;
}

/**
 * The one-line "quests: n/m" the profile shows above its link to /quests.
 *
 * `null` in, `null` out: hooks/useQuests.ts leaves `progress` null both for a
 * player who has never handshaken an accountId and while a known account's
 * GET is still in flight. Neither is "0 of 0" - the page renders a dash for
 * them rather than a zero that would read as a real, earned figure.
 *
 * An EMPTY array is the opposite case and returns a genuine `{0, 0}`: the
 * server answered and holds no rows for this period.
 *
 * Completion is read off the server's `completed` flag alone, never
 * recomputed from `count` against a target - the quest evaluator on the
 * server owns that rule (packages/engine's quest engine), and the catalog
 * this page has may not even be the one a stored row was earned against.
 */
export function questSummary(progress: readonly QuestProgress[] | null): QuestSummary | null {
  if (!progress) return null;
  return {
    completed: progress.filter((row) => row.completed).length,
    total: progress.length,
  };
}

/** Wins as a whole percent of matches played; null before the first match (a dash, never a fake 0%). */
export function winRatePercent(wins: number, played: number): number | null {
  if (played <= 0) return null;
  return Math.round((Math.min(wins, played) / played) * 100);
}
