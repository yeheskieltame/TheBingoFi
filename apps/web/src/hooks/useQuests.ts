"use client";

import { useEffect, useState } from "react";

import { getQuestProgress, getQuests, type QuestDef, type QuestProgress } from "@/lib/api";
import type { UiError } from "@/i18n/errors";
import { useSession } from "@/components/SessionProvider";

/**
 * Loads the quest catalog (GET /quests) and, if the ACTIVE session has a
 * stable accountId (components/SessionProvider.tsx - Phase 17: the guest
 * slot's, or the connected wallet's), that account's progress (GET
 * /quests/progress/:playerId - the URL segment is still literally named
 * `:playerId` server-side but MEANS accountId, see server/API.md's "Identity
 * (stable account)" section) - server/API.md section 2.
 *
 * No accountId (a fresh guest, or a wallet-bound browser whose wallet is
 * disconnected) is a normal, non-error state: `quests` still loads and
 * `progress` just stays `null`, which QuestList already renders as "no
 * progress yet" for every quest. The fetched rows are tagged with the
 * account they belong to and handed out ONLY while that account is still the
 * active one, so an account switch (wallet disconnect -> guest) never shows
 * the previous account's progress (the user ruling 2026-09-05).
 */
export function useQuests() {
  const [quests, setQuests] = useState<readonly QuestDef[] | null>(null);
  const [fetched, setFetched] = useState<{
    readonly accountId: string;
    readonly rows: readonly QuestProgress[];
  } | null>(null);
  // `{ message, code }`, not a rendered sentence - localized at render time
  // by i18n/errors.ts's `errorMessage` (see hooks/useRoom.ts).
  const [error, setError] = useState<UiError | null>(null);
  const { accountId } = useSession();

  useEffect(() => {
    (async () => {
      const res = await getQuests();
      if (res.ok) setQuests(res.data);
      else setError({ message: res.error, code: res.code });
    })();
  }, []);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    (async () => {
      const res = await getQuestProgress(accountId);
      if (cancelled) return;
      if (res.ok) setFetched({ accountId, rows: res.data });
      else setError({ message: res.error, code: res.code });
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // Ownership rule: never hand out rows fetched for a different account.
  const progress = fetched !== null && fetched.accountId === accountId ? fetched.rows : null;

  return { quests, progress, accountId, error };
}
