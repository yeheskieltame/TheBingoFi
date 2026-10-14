import type { MatchEndReason } from "@thebingofi/protocol";

/** The `play.result` keys a match-end reason can render as. */
export type ResultReasonKey = "reasonForfeitWon" | "reasonForfeitLost" | "reasonForfeit";

/**
 * The line under the result headline for a match that ended without a BINGO.
 * A forfeit only ends a match once one player is left, so the winner reads
 * "won by forfeit" and every other seat was the one that forfeited - "won by
 * forfeit" under DEFEAT would be wrong for them. Without a known viewer the
 * line stays neutral. A BINGO finish (no reason) gets no line.
 */
export function resultReasonKey(
  reason: MatchEndReason | undefined,
  winnerId: string | null,
  viewerPlayerId: string | null | undefined,
): ResultReasonKey | undefined {
  if (reason !== "forfeit") return undefined;
  if (viewerPlayerId == null || winnerId === null) return "reasonForfeit";
  return winnerId === viewerPlayerId ? "reasonForfeitWon" : "reasonForfeitLost";
}
