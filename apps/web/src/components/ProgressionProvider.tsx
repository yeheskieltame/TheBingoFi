"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useEffect, useState } from "react";

import type { ProgressionView } from "@thebingofi/protocol";

import { useSession } from "@/components/SessionProvider";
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
 * The accountId comes from the SESSION (components/SessionProvider.tsx,
 * Phase 17) - not raw storage - so a wallet-bound account's numbers exist
 * here only while its wallet is connected. Three rules keep the promise
 * honest:
 *  - DEMAND: it fetches only while at least one consumer has subscribed
 *    (hooks/useProgression.ts's `enabled` flag is what subscribes), so a page
 *    that prints no level - the compact chip alone, or a live match, which
 *    renders no chrome at all - still makes no request.
 *  - FRESHNESS: it refetches on a pathname change, so arriving at Home right
 *    after a match shows the XP that match earned. One page view, one GET.
 *  - OWNERSHIP: the fetched view is tagged with the accountId it belongs to
 *    and rendered ONLY while that account is still the active one - an
 *    account switch (wallet disconnect -> guest) never shows the previous
 *    account's numbers for even one frame (the user ruling 2026-09-05).
 */
export interface ProgressionContextValue {
  /** Exactly what the server served FOR THE ACTIVE ACCOUNT, or null while a known account's fetch is in flight. */
  readonly progression: ProgressionView | null;
  readonly accountId: string | null;
  readonly error: UiError | null;
  /** Registers demand for the fetch; the returned function drops it again (an effect cleanup). */
  readonly subscribe: () => () => void;
}

export const ProgressionContext = createContext<ProgressionContextValue | null>(null);

/** A fetch outcome pinned to the account it was made for - see the OWNERSHIP rule above. */
interface FetchedProgression {
  readonly accountId: string;
  readonly view: ProgressionView | null;
  readonly error: UiError | null;
}

export default function ProgressionProvider({ children }: { readonly children: React.ReactNode }) {
  const { accountId } = useSession();
  const pathname = usePathname();
  const [fetched, setFetched] = useState<FetchedProgression | null>(null);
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
        setFetched({ accountId, view: res.data, error: null });
      } else {
        // The last good view stays on screen - but only if it belongs to
        // this same account; the error rides alongside it, localized at
        // render time by i18n/errors.ts (see hooks/useRoom.ts).
        setFetched((prev) => ({
          accountId,
          view: prev !== null && prev.accountId === accountId ? prev.view : null,
          error: { message: res.error, code: res.code },
        }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchKey, accountId]);

  // OWNERSHIP: never hand out numbers fetched for a different account.
  const current = fetched !== null && fetched.accountId === accountId ? fetched : null;

  return (
    <ProgressionContext.Provider
      value={{ progression: current?.view ?? null, accountId, error: current?.error ?? null, subscribe }}
    >
      {children}
    </ProgressionContext.Provider>
  );
}
