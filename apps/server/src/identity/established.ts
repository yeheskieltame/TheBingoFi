/**
 * An "established" account (BIN-68, tightened in BIN-96) is one a farmer can't
 * mint on demand: at least a day old AND past a few qualifying matches - counted
 * matches it finished against an established human or Bot Lv5+
 * (players.established_matches, realtime/matchEnd.ts). Guests and wallets are
 * both free to create, so neither alone is enough. Anything that rewards
 * beating, outvoting or bringing in other people asks for an established one:
 *  - a human-vs-human win counts (match_won BP, win quests, Club Battle) only
 *    when an opponent at the table was established when the match started
 *    (realtime/progress.ts);
 *  - only established reporters count toward hiding a Plaza post;
 *  - friend_invited and friend_referred count only an established friend;
 *  - only an established account skips the Daily guest-play cap (api/dailyRoutes.ts).
 */
import type { IdentityStore } from "./identity.ts";

/** Account age an established account needs. */
export const ESTABLISHED_AGE_MS = 24 * 60 * 60_000;
/** Qualifying matches (players.established_matches) an established account needs. */
export const ESTABLISHED_MATCHES = 3;
/** The lowest bot level whose matches qualify. */
export const ESTABLISHED_BOT_LEVEL = 5;

export interface EstablishedFacts {
  /** players.created_at; undefined for an unknown account. */
  readonly createdAt: Date | undefined;
  readonly establishedMatches: number;
}

export function isEstablished(facts: EstablishedFacts, now: number = Date.now()): boolean {
  return (
    facts.createdAt !== undefined &&
    now - facts.createdAt.getTime() >= ESTABLISHED_AGE_MS &&
    facts.establishedMatches >= ESTABLISHED_MATCHES
  );
}

/** isEstablished for an account, read from the identity store. */
export async function accountEstablished(
  identity: Pick<IdentityStore, "createdAt" | "establishedMatches">,
  accountId: string,
): Promise<boolean> {
  const createdAt = await identity.createdAt(accountId);
  // The age read alone rules out most throwaway accounts.
  if (!isEstablished({ createdAt, establishedMatches: ESTABLISHED_MATCHES })) return false;
  return isEstablished({ createdAt, establishedMatches: await identity.establishedMatches(accountId) });
}
