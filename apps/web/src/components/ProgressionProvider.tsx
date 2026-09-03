"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useEffect, useState } from "react";

import type { ProgressionView } from "@thebingofi/protocol";

import { useStoredAccountId } from "@/hooks/useStoredAccountId";
import type { UiError } from "@/i18n/errors";
import { getProgression } from "@/lib/api";
import { progressionFetchKey } from "@/lib/progression";

/**
 * The ONE owner of GET /progression/:playerId (the URL segment is named
 * `:playerId` server-side but MEANS accountId, see server/API.md's "Identity
 * (stable account)" section).
 *
 * It exists because the shell mounts PlayerChip twice (the sidebar's and the
 * mobile bar's, one hidden per breakpoint by CSS, not by React) and Home's
 * PlayerBanner wants the same numbers: three consumers of one account's
 * progression on a single page. With the fetch inside the hook that was two
 * or three identical GETs per page load; here it is exactly one, shared.
 *
 * Two rules keep that promise honest:
 *  - DEMAND: it fetches only while at least one consumer has subscribed
 *    (hooks/useProgression.ts's `enabled` flag is what subscribes), so a page
 *    that prints no level - the compact chip alone, or a live match, which
 *    renders no chrome at all - still makes no request.
 *  - FRESHNESS: it refetches on a pathname change, so arriving at Home right
 *    after a match shows the XP that match earned. One page view, one GET.
 */
export interface ProgressionContextValue {
  /** Exactly what the server served, or null while a known account's fetch is in flight. */
  readonly progression: ProgressionView | null;
  readonly accountId: string | null;
  readonly error: UiError | null;
  /** Registers demand for the fetch; the returned function drops it again (an effect cleanup). */
  readonly subscribe: () => () => void;
}

export const ProgressionContext = createContext<ProgressionContextValue | null>(null);

export default function ProgressionProvider({ children }: { readonly children: React.ReactNode }) {
  const accountId = useStoredAccountId();
  const pathname = usePathname();
  const [fetched, setFetched] = useState<ProgressionView | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  /** How many mounted consumers actually want a level printed right now. */
  const [demand, setDemand] = useState(0);

  const subscribe = useCallback(() => {
    setDemand((count) => count + 1);
    return () => setDemand((count) => count - 1);
  }, []);

  // The effect runs on this KEY, not on `demand` itself: a second or third
  // consumer mounting must not trigger another request, only the first one
  // does - which is the whole point of this provider. lib/progression.ts owns
  // (and unit-tests) that rule.
  const fetchKey = progressionFetchKey(accountId, pathname, demand);

  useEffect(() => {
    if (!fetchKey || !accountId) return;
    let cancelled = false;
    (async () => {
      const res = await getProgression(accountId);
      if (cancelled) return;
      if (res.ok) {
        setFetched(res.data);
        setError(null);
      } else {
        // The last good view stays on screen; the error rides alongside it,
        // localized at render time by i18n/errors.ts (see hooks/useRoom.ts).
        setError({ message: res.error, code: res.code });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchKey, accountId]);

  return (
    <ProgressionContext.Provider value={{ progression: fetched, accountId, error, subscribe }}>
      {children}
    </ProgressionContext.Provider>
  );
}
