"use client";

import { useEffect, useState } from "react";

import { levelForXp } from "@thebingofi/engine/progression";

import { getProgression, type ProgressionView } from "@/lib/api";
import type { UiError } from "@/i18n/errors";
import { useStoredAccountId } from "@/hooks/useStoredAccountId";

/**
 * The zeroed view a player who has never handshaken an accountId genuinely
 * has: no matches, no xp, level 1. Derived from the engine's own curve rather
 * than typed out, so a LEVEL_XP change cannot leave the guest chip showing a
 * bar sized against a stale constant. Honest, not invented - the server would
 * return exactly this for a brand-new account.
 */
const GUEST_PROGRESSION: ProgressionView = {
  xp: 0,
  ...levelForXp(0),
  seasonPoints: 0,
  wins: 0,
  matchesPlayed: 0,
};

/**
 * One account's progression (GET /progression/:playerId - the URL segment is
 * named `:playerId` server-side but MEANS accountId, see server/API.md's
 * "Identity (stable account)" section), fetched once per accountId. Same
 * shape and error discipline as hooks/useQuests.ts: `error` keeps BOTH the
 * server's stable `code` and its English diagnostic, localized at render time
 * by i18n/errors.ts.
 *
 * No accountId (a guest who has never joined a room) is a normal state, not
 * an error: `progression` is the zeroed level-1 view above and no request is
 * made. `progression` is null only in the gap between knowing an accountId
 * and its response landing - callers render no level in that window rather
 * than guessing one.
 *
 * `enabled` (same idea as hooks/useSkillCatalog.ts's) lets a caller that only
 * needs the identity make no request at all: the shell mounts PlayerChip
 * twice (the sidebar's and the mobile bar's, one hidden per breakpoint) and
 * only the full one prints a level, so the compact one opts out instead of
 * firing a second identical GET on every page load.
 */
export function useProgression(enabled = true) {
  const accountId = useStoredAccountId();
  const [fetched, setFetched] = useState<ProgressionView | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  useEffect(() => {
    if (!enabled || !accountId) return;
    (async () => {
      const res = await getProgression(accountId);
      if (res.ok) setFetched(res.data);
      else setError({ message: res.error, code: res.code });
    })();
  }, [enabled, accountId]);

  return { progression: accountId ? fetched : GUEST_PROGRESSION, accountId, error };
}
