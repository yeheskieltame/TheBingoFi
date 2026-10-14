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
import { useSession } from "@/components/SessionProvider";
import { advanceDailyStreak, dailyStreakStatus } from "@/lib/homeDashboard";
import { resolveStreak, type ResolvedDailyStreak } from "@/lib/dailyStreakSource";
import { getSessionSnapshot } from "@/lib/sessionStore";
import { activeSessionToken } from "@/lib/sessionToken";
import {
  getStoredAccountId,
  getStoredDailyRecord,
  getStoredDailyResult,
  setStoredDailyRecord,
  setStoredDailyResult,
} from "@/lib/storage";

/** localStorage has no same-tab change event; this browser's own writes (below, in `play`) trigger a re-render some other way (`setResult`), so a no-op subscribe is enough. */
function subscribeNoop(): () => void {
  return () => {};
}

/** The SSR / first-hydration-pass snapshot: always null, so this never disagrees with the server-rendered markup. */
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
 * `play` authenticates as the ACTIVE session (components/SessionProvider.tsx -
 * Phase 17): the guest slot's, or the connected wallet's, via its identity
 * token (see lib/sessionToken.ts). A fresh guest gets one from the socket handshake,
 * so guest play still works fully (CLAUDE.md). One scored play per account
 * per day: a repeat returns the first result with `alreadyPlayed`.
 *
 * `streak` (Phase 13 §1) is that same accountId used a second way: whenever
 * one is active, this fetches the server's per-account streak (GET
 * /daily/streak/:playerId) and PREFERS it over this browser's local record
 * once it lands - lib/dailyStreakSource.ts's `resolveStreak` is the pure
 * merge rule, a real server zero included (an account is not a guest, so
 * its zero is genuine, not a local guess). The fetched streak is tagged with
 * its account and used ONLY while that account is still active, so a wallet
 * disconnect never leaves the wallet account's streak on a guest's Daily
 * card (the user ruling 2026-09-05). A guest (no accountId, so the fetch is
 * skipped) or a failed/in-flight fetch falls back to the local record
 * exactly as before - the local record itself keeps advancing on every
 * accepted play either way, since it is the guest fallback and harms nothing
 * (Phase 13 spec §1); it stays deliberately browser-global, not
 * account-scoped (see lib/storage.ts's DailyPlayRecord note).
 */
export function useDailyChallenge() {
  const [today, setToday] = useState<DailyToday | null>(null);
  const [result, setResult] = useState<DailyPlayResult | null>(null);
  /** The board `result` was played with, when this browser knows it - the result replays on it. */
  const [playedBoard, setPlayedBoard] = useState<readonly number[] | null>(null);
  /** True only for a result that just came back from Play this visit: the page animates that one, never a restored one. */
  const [fresh, setFresh] = useState(false);
  const [leaderboard, setLeaderboard] = useState<readonly DailyLeaderboardEntry[] | null>(null);
  // `{ message, code }`, not a rendered sentence: the page localizes it at
  // render time via i18n/errors.ts's `errorMessage` (see hooks/useRoom.ts).
  const [error, setError] = useState<UiError | null>(null);
  const [pending, setPending] = useState(false);
  const { accountId, nickname } = useSession();
  // This browser's local streak record, read straight from lib/storage.ts on
  // every render via useSyncExternalStore (not a plain useState, which would
  // read the real value during hydration and disagree with the null the
  // server rendered) - so `play` below only has to WRITE it, this hook
  // always sees the fresh value on its next render.
  const localRecord = useSyncExternalStore(subscribeNoop, getStoredDailyRecord, getServerDailyRecordSnapshot);
  // Tagged with the account it was fetched for - see the ownership rule in
  // the doc comment above.
  const [serverStreak, setServerStreak] = useState<{
    readonly accountId: string;
    readonly data: DailyStreakResponse;
  } | null>(null);

  /** `token` tags the viewer's own row (`me`); without one the board is anonymous. */
  const loadLeaderboard = useCallback(async (token: string | undefined) => {
    const res = await getDailyLeaderboard(token);
    if (res.ok) setLeaderboard(res.data);
    else setError({ message: res.error, code: res.code });
  }, []);

  useEffect(() => {
    (async () => {
      const res = await getDailyToday();
      if (res.ok) setToday(res.data);
      else setError({ message: res.error, code: res.code });
    })();
  }, []);

  // Refetched per ACTIVE account, with its stored token (never minting one just to read):
  // a wallet connect/disconnect moves the "You" row with it. `play` reloads it below.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getDailyLeaderboard(getSessionSnapshot().active.slot?.token);
      if (cancelled) return;
      if (res.ok) setLeaderboard(res.data);
      else setError({ message: res.error, code: res.code });
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // Opportunistic, same as `play` below: no accountId is a normal guest
  // state, not an error, so the fetch is simply skipped and `serverStreak`
  // stays untagged for it - resolveStreak() then falls back to the local
  // record. A failed fetch is treated the same way (this is a supplementary
  // read, not one of the page's primary error surfaces). Keyed on the
  // ACTIVE accountId, so a session switch (wallet connect/disconnect)
  // fetches the right account's streak.
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    (async () => {
      const res = await getDailyStreak(accountId);
      if (!cancelled && res.ok) setServerStreak({ accountId, data: res.data });
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // A reload must show today's result, never a board that looks replayable:
  // first from this browser's own copy, else - when the server says this
  // account already played - by asking for it. A repeat POST /daily/play
  // returns the stored first result untouched, so the board sent is moot.
  const playedToday = serverStreak !== null && serverStreak.accountId === accountId && serverStreak.data.playedToday;
  // `today` only arrives client-side, so this localStorage read never runs during SSR.
  const restored = today && !result ? getStoredDailyResult(today.date, accountId) : null;
  useEffect(() => {
    if (!today || result || restored || !playedToday || !nickname.trim()) return;
    let cancelled = false;
    (async () => {
      const board = Array.from({ length: 25 }, (_, i) => i + 1);
      const res = await postDailyPlay({ nickname: nickname.trim(), board }, await activeSessionToken());
      if (!cancelled && res.ok) setResult(res.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [today, result, restored, playedToday, nickname]);

  const play = useCallback(
    async (nickname: string, board: readonly number[]) => {
      setPending(true);
      setError(null);
      const token = await activeSessionToken();
      const res = await postDailyPlay({ nickname, board }, token);
      setPending(false);
      if (!res.ok) {
        setError({ message: res.error, code: res.code });
        return;
      }
      setResult(res.data);
      setPlayedBoard(board);
      setFresh(!res.data.alreadyPlayed);
      // A brand-new guest only gets its accountId from the token fetched for this
      // very play, after this callback was created - read it back from the guest slot.
      if (today)
        setStoredDailyResult({
          date: today.date,
          accountId: accountId ?? getStoredAccountId(),
          board,
          result: res.data,
        });
      // Streak bookkeeping for the Home dashboard's Daily card, keyed on the
      // SERVER's challenge date (never a client clock reading) - see
      // lib/homeDashboard.ts's `DailyPlayRecord` for why this is local.
      // `setResult` above already forces a re-render, which is enough for
      // `localRecord`'s useSyncExternalStore to pick this write up.
      if (today) setStoredDailyRecord(advanceDailyStreak(getStoredDailyRecord(), today.date));
      await loadLeaderboard(token);
    },
    [loadLeaderboard, today, accountId],
  );

  // The resolved figure the Daily card actually renders: null until `today`
  // (the streak's date anchor) has loaded, exactly like every other
  // today-derived value on this hook. The server streak counts only while
  // it belongs to the account that is STILL active.
  const activeServerStreak = serverStreak !== null && serverStreak.accountId === accountId ? serverStreak.data : null;
  const streak: ResolvedDailyStreak | null = today
    ? resolveStreak(activeServerStreak, dailyStreakStatus(localRecord, today.date))
    : null;

  return {
    today,
    result: result ?? restored?.result ?? null,
    playedBoard: result ? playedBoard : (restored?.board ?? null),
    fresh,
    leaderboard,
    error,
    pending,
    play,
    streak,
  };
}
