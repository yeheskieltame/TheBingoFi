/**
 * What the board's centre should show for a skill being played
 * (components/match/SkillCastCard.tsx), derived from the juice queue.
 *
 * Pure on purpose: "which card is on the board, and did it land or get
 * smashed?" is the one thing the flight animation must never get wrong, and
 * the inputs (two independent event streams plus one view flag) are exactly
 * the kind of thing that is easier to reason about in a test than in a
 * component. The component keeps only its timers.
 *
 * The whole module rests on one server guarantee: a room can hold at most ONE
 * pending skill at a time (realtime/server.ts - "useSkill/respondToSkill both
 * reject while one already is"), so "the newest pending" and "the newest
 * resolution" always describe the same cast, and no pairing by id is needed.
 */

/** A queued `skill_pending` event, reduced to what the card renders. */
export interface PendingCastEvent {
  readonly id: number;
  readonly effectType: string;
  readonly playerId: string;
  readonly byMe: boolean;
}

/** A queued `skill_resolved` event, reduced to what the card renders. */
export interface ResolvedCastEvent {
  readonly id: number;
  readonly effectType: string;
  readonly playerId: string;
  readonly byMe: boolean;
  readonly nullified: boolean;
}

/**
 * `pending` - the card is on the board and the Nullify window is open;
 * `resolved` - the skill went through; `nullified` - an opponent smashed it.
 */
export type SkillCastOutcome = "pending" | "resolved" | "nullified";

export interface SkillCast {
  /** Every juice event this card stands for - all of them are consumed together once it leaves. */
  readonly ids: readonly number[];
  readonly effectType: string;
  readonly playerId: string;
  readonly byMe: boolean;
  readonly outcome: SkillCastOutcome;
}

/**
 * The card the board should be showing right now, or `null` for none.
 *
 * `stillPending` is `Boolean(view.pendingSkill)` - the VIEW's own answer, not
 * an event. It exists for one case: a Nullify window that closes without this
 * client ever receiving the matching `skill:resolved` (a dropped socket
 * message, a reconnect mid-window). Without it the card would sit on the
 * board forever waiting for a resolution that is never coming; with it, the
 * view closing the window is enough to send the card away as `resolved` -
 * the honest reading, since the board change (if any) has already arrived
 * with that same view.
 *
 * The rules, in order:
 *  - a resolution present decides the outcome, whether or not a window was
 *    ever opened (CELL_SWAP and "no Nullify-capable opponent" resolve with no
 *    `pendingSkill` at all, and still deserve their card);
 *  - the pending event wins for identity when both are present: it is the
 *    event that named the caster while the window was open;
 *  - a pending event with the window already closed is the orphan case above.
 */
export function skillCastFrom(
  pending: readonly PendingCastEvent[],
  resolved: readonly ResolvedCastEvent[],
  stillPending: boolean,
): SkillCast | null {
  const cast = pending.at(-1) ?? null;
  const newest = resolved.at(-1) ?? null;
  // A resolution older than the pending event belongs to the PREVIOUS cast
  // (its card has not been retired yet - the queue only retires it ~640ms
  // after its outcome is known) - never to this one (review I2).
  const resolution = newest && cast && newest.id < cast.id ? null : newest;
  if (!cast && !resolution) return null;

  const ids = [cast?.id, resolution?.id].filter((id): id is number => id !== undefined);
  const identity = cast ?? resolution!;
  if (resolution) {
    return {
      ids,
      effectType: identity.effectType,
      playerId: identity.playerId,
      byMe: identity.byMe,
      outcome: resolution.nullified ? "nullified" : "resolved",
    };
  }

  return {
    ids,
    effectType: identity.effectType,
    playerId: identity.playerId,
    byMe: identity.byMe,
    outcome: stillPending ? "pending" : "resolved",
  };
}

/**
 * The identity a component remounts on: the FIRST of the cast's event ids -
 * the pending one when a window was opened, the resolution's otherwise.
 *
 * Deliberately not the whole `ids` list and not the outcome: `ids` grows by
 * one when the resolution lands, and the outcome changes at that same moment,
 * so keying on either would remount (and re-fly) the card at exactly the
 * instant it is supposed to be leaving. Two casts of the same skill by the
 * same player (theoretical - charges are 1 per match) still get different
 * keys, because juice ids are never reused.
 */
export function skillCastKey(cast: SkillCast): string {
  return String(cast.ids[0]);
}
