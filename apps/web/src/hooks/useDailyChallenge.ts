"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import {
  getDailyLeaderboard,
  getDailyStreak,
  getDailyToday,
  postDailyPlay,
  type DailyLeaderboardEntry,
  type DailyPlayResult,
  type DailyStreakResponse,
  type DailyToday,
} from "@/lib/api";
import type { UiError } from "@/i18n/errors";
import { advanceDailyStreak, dailyStreakStatus } from "@/lib/homeDashboard";
import { resolveStreak, type ResolvedDailyStreak } from "@/lib/dailyStreakSource";
import { getStoredAccountId, getStoredDailyRecord, setStoredDailyRecord } from "@/lib/storage";

/** localStorage has no same-tab change event; this browser's own writes (below, in `play`) trigger a re-render some other way (`setResult`), so a no-op subscribe is enough - same trick as hooks/useStoredAccountId.ts. */
function subscribeNoop(): () => void {
  return () => {};
}

/** The SSR / first-hydration-pass snapshot: always null, so this never disagrees with the server-rendered markup - see hooks/useStoredAccountId.ts's `getServerSnapshot` for the same reasoning. */
function getServerDailyRecordSnapshot(): null {
  return null;
}

/**
 * Loads today's Daily Challenge (GET /daily/today) and its leaderboard
 * (GET /daily/leaderboard) on mount, and exposes `play` to submit a drafted
 * board (POST /daily/play) - see server/API.md section 2. Fetch/state logic
 * only; the page composes this with hooks/useDraftBoard.ts + dumb
 * components.
 *
 * `play` sends the stored accountId (lib/storage.ts), if one exists, so the
 * leaderboard score dedupes per account rather than per nickname (server/
 * API.md's "POST /daily/play" section). This reads localStorage directly
 * rather than going through lib/identity.ts's `ensureIdentity` - /daily
 * doesn't necessarily ever open a socket, and it shouldn't have to just to
 * play the daily challenge; an accountId is used opportunistically if one
 * was already established elsewhere (e.g. a prior /play or /clubhouse visit).
 *
 * `streak` (Phase 13 §1) is that same accountId used a second way: on mount,
 * if one is stored, this also fetches the server's per-account streak (GET
 * /daily/streak/:playerId) and PREFERS it over this browser's local record
 * once it lands - lib/dailyStreakSource.ts's `resolveStreak` is the pure
 * merge rule, a real server zero included (an account is not a guest, so
 * its zero is genuine, not a local guess). A guest (no accountId, so the
 * fetch is skipped) or a failed/in-flight fetch falls back to the local
 * record exactly as before this phase - the local record itself keeps
 * advancing on every accepted play either way, since it is the guest
 * fallback and harms nothing (spec §1).
 */
export function useDailyChallenge() {
  const [today, setToday] = useState<DailyToday | null>(null);
  const [result, setResult] = useState<DailyPlayResult | null>(null);
  const [leaderboard, setLeaderboard] = useState<readonly DailyLeaderboardEntry[] | null>(null);
  // `{ message, code }`, not a rendered sentence: the page localizes it at
  // render time via i18n/errors.ts's `errorMessage` (see hooks/useRoom.ts).
  const [error, setError] = useState<UiError | null>(null);
  const [pending, setPending] = useState(false);
  // This browser's local streak record, read straight from lib/storage.ts on
  // every render via useSyncExternalStore (not a plain useState, which would
  // read the real value during hydration and disagree with the null the
  // server rendered) - so `play` below only has to WRITE it, this hook
  // always sees the fresh value on its next render (same pattern as
  // hooks/useStoredAccountId.ts).
  const localRecord = useSyncExternalStore(subscribeNoop, getStoredDailyRecord, getServerDailyRecordSnapshot);
  const [serverStreak, setServerStreak] = useState<DailyStreakResponse | null>(null);

  const loadLeaderboard = useCallback(async () => {
    const res = await getDailyLeaderboard();
    if (res.ok) setLeaderboard(res.data);
    else setError({ message: res.error, code: res.code });
  }, []);

  // Inlined (rather than calling loadLeaderboard()) so both mount-time
  // fetches run as a single effect body - loadLeaderboard is reused as a
  // plain async function from `play` below, after the challenge is played.
  useEffect(() => {
    (async () => {
      const res = await getDailyToday();
      if (res.ok) setToday(res.data);
      else setError({ message: res.error, code: res.code });
    })();
    (async () => {
      const res = await getDailyLeaderboard();
      if (res.ok) setLeaderboard(res.data);
      else setError({ message: res.error, code: res.code });
    })();
    // Opportunistic, same as `play` below: no accountId yet is a normal
    // guest state, not an error, so the fetch is simply skipped and
    // `serverStreak` stays null - resolveStreak() then falls back to the
    // local record. A failed fetch is treated the same way (this is a
    // supplementary read, not one of the page's primary error surfaces).
    const accountId = getStoredAccountId();
    if (accountId) {
      (async () => {
        const res = await getDailyStreak(accountId);
        if (res.ok) setServerStreak(res.data);
      })();
    }
  }, []);

  const play = useCallback(
    async (nickname: string, board: readonly number[]) => {
      setPending(true);
      setError(null);
      const accountId = getStoredAccountId() ?? undefined;
      const res = await postDailyPlay({ nickname, board, accountId });
      setPending(false);
      if (!res.ok) {
        setError({ message: res.error, code: res.code });
        return;
      }
      setResult(res.data);
      // Streak bookkeeping for the Home dashboard's Daily card, keyed on the
      // SERVER's challenge date (never a client clock reading) - see
      // lib/homeDashboard.ts's `DailyPlayRecord` for why this is local.
      // `setResult` above already forces a re-render, which is enough for
      // `localRecord`'s useSyncExternalStore to pick this write up.
      if (today) setStoredDailyRecord(advanceDailyStreak(getStoredDailyRecord(), today.date));
      await loadLeaderboard();
    },
    [loadLeaderboard, today],
  );

  // The resolved figure the Daily card actually renders: null until `today`
  // (the streak's date anchor) has loaded, exactly like every other
  // today-derived value on this hook.
  const streak: ResolvedDailyStreak | null = today
    ? resolveStreak(serverStreak, dailyStreakStatus(localRecord, today.date))
    : null;

  return { today, result, leaderboard, error, pending, play, streak };
}
