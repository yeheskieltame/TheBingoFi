"use client";

import { useEffect, useState } from "react";

import { getPlazaRecent, type PlazaRecentItem } from "@/lib/api";
import type { UiError } from "@/i18n/errors";

/**
 * Loads the newest top-level Clubhouse posts (GET /plaza/recent,
 * server/API.md "GET /plaza/recent") once on mount, for the shell right rail's summary
 * module. Same shape as hooks/useQuests.ts: the data slice plus an
 * `{ message, code }` error the caller localizes at render time through
 * i18n/errors.ts's `errorMessage`.
 *
 * Deliberately NOT hooks/usePlaza.ts: that one opens the socket and holds
 * the whole live feed with its composer/reply state, which is far too much
 * machinery (and traffic) for a three-line peek that sits on every page.
 * An empty feed is a normal state, not an error - `posts` is simply `[]`.
 *
 * `refreshKey` refetches whenever it changes (the rail passes the pathname);
 * the posts already on screen stay up while the new ones load.
 */
export function usePlazaRecent(limit = 3, refreshKey?: string) {
  const [posts, setPosts] = useState<readonly PlazaRecentItem[] | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getPlazaRecent(limit);
      if (cancelled) return;
      if (res.ok) {
        setPosts(res.data);
        setError(null);
      } else setError({ message: res.error, code: res.code });
    })();
    return () => {
      cancelled = true;
    };
  }, [limit, refreshKey]);

  return { posts, error };
}
