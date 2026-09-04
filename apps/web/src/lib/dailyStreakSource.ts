import type { DailyStreakResponse } from "@thebingofi/protocol";

/**
 * Which daily-streak figure `hooks/useDailyChallenge.ts` should surface,
 * merged from two sources - the server's per-account record (`GET
 * /daily/streak/:playerId`, see server/API.md) and this browser's local
 * record (`lib/homeDashboard.ts`'s `dailyStreakStatus`, backed by
 * `lib/storage.ts`'s `getStoredDailyRecord`). See engineering/specs/
 * 2026-09-04-backend-integrity-design.md §1.
 */
export interface ResolvedDailyStreak {
  readonly playedToday: boolean;
  readonly streak: number;
  readonly source: "server" | "local";
}

/**
 * PREFERS the server value whenever one was fetched - a real server zero
 * (an account that has genuinely never played) beats a local guess, since
 * the server is authoritative (CLAUDE.md). `server` is null exactly when
 * there is no accountId to ask for (a guest, who keeps the local record
 * unchanged) or the fetch hasn't landed/failed yet - never "the server said
 * zero", which is instead a real `{ playedToday: false, streak: 0 }`.
 */
export function resolveStreak(
  server: DailyStreakResponse | null,
  local: { readonly playedToday: boolean; readonly streak: number },
): ResolvedDailyStreak {
  if (server) return { playedToday: server.playedToday, streak: server.streak, source: "server" };
  return { playedToday: local.playedToday, streak: local.streak, source: "local" };
}
