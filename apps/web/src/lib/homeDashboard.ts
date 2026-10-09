import type { QuestDef, QuestProgress } from "@thebingofi/protocol";

/**
 * Everything the Home dashboard DERIVES, as plain functions - the cards in
 * components/home/ only render what these return (this app has no DOM test
 * harness; see web/README.md's "Division of work": pure logic belongs in
 * lib/, components just render).
 *
 * Honesty (CLAUDE.md - the server is authoritative): nothing here invents a
 * figure. A card whose data has not landed reports "loading" and renders a
 * skeleton, never a plausible-looking placeholder.
 */

/** How many quests the Home snapshot shows; the full list lives on /quests. */
const QUEST_SNAPSHOT_SIZE = 3;

export interface QuestSnapshotEntry {
  readonly quest: QuestDef;
  /** Matching events recorded so far - 0 for a guest with no progress row at all. */
  readonly count: number;
  readonly target: number;
  /** How full the mini bar is, 0-100. */
  readonly percent: number;
}

/**
 * The quests worth showing on Home: incomplete ones, closest to complete
 * first (count/target descending), capped at three. Ties keep catalog order
 * (Array.prototype.sort is stable), so the row never reshuffles between two
 * equally-advanced quests.
 *
 * `progress` is null for a player who has never handshaken an accountId (see
 * hooks/useQuests.ts) - that is a normal state, not an error: every quest
 * simply sits at 0. A quest is done when the server says so OR its count has
 * reached the target, so a zero-target definition can never divide by zero.
 */
export function questSnapshot(
  quests: readonly QuestDef[] | null,
  progress: readonly QuestProgress[] | null,
  limit: number = QUEST_SNAPSHOT_SIZE,
): readonly QuestSnapshotEntry[] {
  if (!quests) return [];

  return quests
    .map((quest) => {
      const entry = progress?.find((row) => row.questId === quest.id);
      const count = entry?.count ?? 0;
      const done = entry?.completed === true || count >= quest.target;
      const percent = quest.target > 0 ? Math.round(Math.min(1, count / quest.target) * 100) : 100;
      return { quest, count, target: quest.target, percent, done };
    })
    .filter((row) => !row.done)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, limit)
    .map(({ quest, count, target, percent }) => ({ quest, count, target, percent }));
}

/**
 * What one dashboard card should render right now. Data first: a card that
 * HAS its data keeps rendering it even when a sibling fetch on the same hook
 * failed, which is the whole isolation rule - a failed fetch shows a compact
 * error in the card that is actually missing data and never blanks the
 * others.
 */
export type HomeCardState = "loading" | "error" | "ready";

export function homeCardState(data: unknown, error: unknown): HomeCardState {
  if (data !== null && data !== undefined) return "ready";
  return error ? "error" : "loading";
}

/**
 * This browser's Daily Challenge streak (lib/storage.ts's
 * `getStoredDailyRecord`).
 *
 * Deliberately LOCAL: the server tracks daily scores but not streaks yet
 * (docs/social-growth.mdx's 3/7/30-day streaks are not built), so rather than invent
 * a number the dashboard reports what this browser itself watched happen. The
 * `date` is always the server's own challenge date (GET /daily/today), never
 * a client clock reading, so a wrong device clock cannot fake a streak. Move
 * this to the server the moment it keeps streaks.
 */
export interface DailyPlayRecord {
  /** ISO date (YYYY-MM-DD) of the last challenge this browser completed. */
  readonly date: string;
  readonly streak: number;
}

/**
 * The record to store after finishing `todayDate`'s challenge.
 *
 * Cross-reference: packages/engine/src/daily/streak.ts is the server-side
 * source of truth for an account's streak (see hooks/useDailyChallenge.ts's
 * `streak` / lib/dailyStreakSource.ts's `resolveStreak`); the day-advance
 * logic here (and in `dailyStreakStatus`/`previousDay` below) is the guest
 * fallback only.
 */
export function advanceDailyStreak(record: DailyPlayRecord | null, todayDate: string): DailyPlayRecord {
  if (record?.date === todayDate) return record;
  const continued = record !== null && record.date === previousDay(todayDate);
  return { date: todayDate, streak: continued ? record.streak + 1 : 1 };
}

/** What the Daily card prints: played-today, and the streak that is still alive. */
export function dailyStreakStatus(
  record: DailyPlayRecord | null,
  todayDate: string,
): { readonly playedToday: boolean; readonly streak: number } {
  if (!record) return { playedToday: false, streak: 0 };
  if (record.date === todayDate) return { playedToday: true, streak: record.streak };
  // Yesterday's play still counts - the streak is only broken once a whole
  // day has passed without one.
  if (record.date === previousDay(todayDate)) return { playedToday: false, streak: record.streak };
  return { playedToday: false, streak: 0 };
}

/** The ISO date one day before `date`, in UTC (the same calendar the daily seed uses). */
function previousDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/** The daily streak milestones the lobby counts toward (CONCEPT.md's 3/7/30), then every further 30 days. */
const STREAK_MILESTONES = [3, 7, 30] as const;

/** The next streak milestone strictly above `streak`. */
export function nextStreakGoal(streak: number): number {
  for (const goal of STREAK_MILESTONES) if (streak < goal) return goal;
  return (Math.floor(streak / 30) + 1) * 30;
}
