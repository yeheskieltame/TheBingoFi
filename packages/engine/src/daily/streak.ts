/**
 * Daily-streak semantics, server-side source of truth (spec 2026-09-04 §1).
 * Mirrors the client's original lib/homeDashboard.ts rules: UTC calendar
 * (the daily seed's calendar), yesterday's play keeps a streak alive, a
 * full missed day resets it. Pure - the caller supplies the played dates
 * and today's ISO date.
 */
export interface DailyStreakStatus {
  readonly playedToday: boolean;
  readonly streak: number;
}

/** The ISO date one day before `date`, in UTC. */
function previousDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export function streakFromDates(playedDates: readonly string[], todayISO: string): DailyStreakStatus {
  const played = new Set(playedDates);
  const playedToday = played.has(todayISO);
  // The chain is anchored at today (if played) or yesterday (grace day) -
  // anything older than an unplayed yesterday is a broken streak.
  let cursor = playedToday ? todayISO : previousDay(todayISO);
  let streak = 0;
  while (played.has(cursor)) {
    streak += 1;
    cursor = previousDay(cursor);
  }
  return { playedToday, streak };
}
