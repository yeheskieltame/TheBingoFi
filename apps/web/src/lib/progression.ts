import { levelForXp } from "@thebingofi/engine/progression";
import type { ProgressionView } from "@thebingofi/protocol";

/**
 * The two honesty rules around GET /progression, kept as plain data +
 * one pure function so they survive being moved between the hook and the
 * provider that now owns the fetch (see components/ProgressionProvider.tsx).
 */

/**
 * The zeroed view a player who has never handshaken an accountId genuinely
 * has: no matches, no xp, level 1. Derived from the engine's own curve rather
 * than typed out, so a LEVEL_XP change cannot leave the guest chip showing a
 * bar sized against a stale constant. Honest, not invented - the server would
 * return exactly this for a brand-new account.
 */
export const GUEST_PROGRESSION: ProgressionView = {
  xp: 0,
  ...levelForXp(0),
  seasonPoints: 0,
  wins: 0,
  matchesPlayed: 0,
};

/**
 * What a consumer should render: the guest zero state when there is no
 * accountId at all (a normal state, not an error - no request is made for
 * one), the server's view once it lands, and `null` in the gap between
 * knowing an accountId and its response arriving - callers render no level in
 * that window rather than guessing one.
 */
export function resolveProgression(fetched: ProgressionView | null, accountId: string | null): ProgressionView | null {
  return accountId ? fetched : GUEST_PROGRESSION;
}

/**
 * The identity of the ONE fetch a page is allowed to make, or null when it
 * must make none (see components/ProgressionProvider.tsx). It is the
 * provider's effect key, so what it does NOT depend on matters as much as
 * what it does:
 *
 *  - `demand` is read as a boolean, never as a count, so the second and third
 *    consumer mounting on the same page (the shell mounts PlayerChip twice,
 *    and Home adds PlayerBanner) cannot trigger another request;
 *  - no accountId means no request at all - a guest's zero state is built
 *    locally, never asked for;
 *  - `pathname` IS part of it, so arriving at Home right after a match
 *    refetches once and shows the XP that match earned.
 */
export function progressionFetchKey(accountId: string | null, pathname: string, demand: number): string | null {
  if (demand <= 0 || !accountId) return null;
  return `${accountId}@${pathname}`;
}
