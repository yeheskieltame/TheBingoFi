/**
 * Player progression as served by GET /progression/:playerId (the URL
 * segment is the stable accountId, same convention as /quests/progress).
 * Level fields are derived server-side from engine progression's levelForXp
 * so every client renders the same curve.
 */
export interface ProgressionView {
  readonly xp: number;
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForNextLevel: number;
  readonly seasonPoints: number;
  readonly wins: number;
  readonly matchesPlayed: number;
}
