"use client";

import { useContext, useEffect } from "react";

import { ProgressionContext } from "@/components/ProgressionProvider";
import { resolveProgression } from "@/lib/progression";

/**
 * One account's progression, read from the single app-wide fetch that
 * components/ProgressionProvider.tsx owns (mounted in components/
 * Providers.tsx). Every consumer on a page shares that one GET - the shell's
 * two PlayerChips and Home's PlayerBanner included.
 *
 * No accountId (a guest who has never joined a room) is a normal state, not
 * an error: `progression` is the zeroed level-1 view lib/progression.ts
 * builds from the engine's own curve and no request is made. `progression` is
 * null only in the gap between knowing an accountId and its response landing -
 * callers render no level in that window rather than guessing one.
 *
 * `enabled` (same idea as hooks/useSkillCatalog.ts's) lets a caller that only
 * needs the identity opt out of the fetch entirely: it is what SUBSCRIBES to
 * the provider, and the provider requests nothing while no consumer has. The
 * shell's compact chip prints no level, so it passes false; if it were the
 * only thing on screen, the page would issue no progression request at all.
 */
export function useProgression(enabled = true) {
  const context = useContext(ProgressionContext);
  const subscribe = context?.subscribe;

  useEffect(() => {
    if (!enabled || !subscribe) return;
    return subscribe();
  }, [enabled, subscribe]);

  if (!context)
    throw new Error("useProgression must be used inside <ProgressionProvider> (see components/Providers.tsx)");

  return {
    progression: resolveProgression(context.progression, context.accountId),
    accountId: context.accountId,
    error: context.error,
  };
}
