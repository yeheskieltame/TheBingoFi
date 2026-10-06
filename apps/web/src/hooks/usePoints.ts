"use client";

import { useEffect, useState } from "react";
import type { PointsLeaderboardResponse, PointsSummaryResponse } from "@thebingofi/protocol";

import type { UiError } from "@/i18n/errors";
import { getPointsLeaderboard, getPointsMe } from "@/lib/api";
import { activeSessionToken } from "@/lib/sessionToken";

/** The session's Bingo Points and the season leaderboard. Re-reads when the active account changes. */
export function usePoints(accountId: string | null) {
  const [summary, setSummary] = useState<PointsSummaryResponse | null>(null);
  const [leaderboard, setLeaderboard] = useState<PointsLeaderboardResponse | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [board, token] = await Promise.all([getPointsLeaderboard(), activeSessionToken()]);
      if (cancelled) return;
      if (board.ok) setLeaderboard(board.data);
      if (!token) return;
      const me = await getPointsMe(token);
      if (cancelled) return;
      if (me.ok) setSummary(me.data);
      else setError({ message: me.error, code: me.code });
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  return { summary, leaderboard, error };
}
