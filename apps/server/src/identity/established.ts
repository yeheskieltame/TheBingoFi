/**
 * An "established" account (BIN-68) is one a farmer can't mint on demand: at
 * least a day old, past a few counted matches, or wallet-linked. Guests are
 * free to create, so anything that rewards beating or outvoting other people
 * asks for an established one somewhere:
 *  - a human-vs-human win counts (match_won BP, win quests, Club Battle) only
 *    when an opponent at the table was established when the match started
 *    (realtime/server.ts);
 *  - only established reporters count toward hiding a Plaza post.
 */

/** Account age that makes an account established. */
export const ESTABLISHED_AGE_MS = 24 * 60 * 60_000;
/** Finished counted matches (progression.matchesPlayed) that make an account established. */
export const ESTABLISHED_MATCHES = 3;

export interface EstablishedFacts {
  readonly walletLinked: boolean;
  /** players.created_at; undefined for an unknown account. */
  readonly createdAt: Date | undefined;
  readonly matchesPlayed: number;
}

export function isEstablished(facts: EstablishedFacts, now: number = Date.now()): boolean {
  return (
    facts.walletLinked ||
    facts.matchesPlayed >= ESTABLISHED_MATCHES ||
    (facts.createdAt !== undefined && now - facts.createdAt.getTime() >= ESTABLISHED_AGE_MS)
  );
}
