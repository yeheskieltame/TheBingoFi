/**
 * The geometry of the in-match skill hand (components/match/SkillHand.tsx):
 * where each card sits on the shallow arc a held hand of cards makes.
 *
 * Pure and DOM-free so the shape of the fan can be pinned by a test rather
 * than eyeballed in the browser - the numbers matter (a fan that leans the
 * wrong way, or that rotates a single card, reads as a bug, not a flourish).
 *
 * A loadout is at most 2 cards today (CLAUDE.md: "at most 2 skills per
 * loadout"), but nothing here assumes that: the arc is parameterised by
 * `count`, so a future 3-card loadout fans correctly with no change.
 */

/** Rotation of the outermost card, in degrees. The plan's motion vocabulary: "slight rotation +/-4deg". */
export const HAND_FAN_MAX_DEGREES = 4;

/**
 * How far below the middle of the arc the outermost card sits, in px. Small
 * on purpose: the cards must still line up along one readable baseline, and
 * a bigger drop starts to look like a broken flex row rather than a hand.
 */
export const HAND_FAN_MAX_DROP_PX = 5;

/** Where one card sits on the arc. `rotation` in degrees (negative = leaning left), `drop` in px (positive = lower). */
export interface HandCardTransform {
  readonly rotation: number;
  readonly drop: number;
}

/**
 * The transform for card `index` of a hand of `count`.
 *
 * The hand is symmetric around its middle: the leftmost card leans
 * `-HAND_FAN_MAX_DEGREES`, the rightmost `+HAND_FAN_MAX_DEGREES`, and the
 * drop follows the square of that position, so the arc dips at the edges
 * instead of sloping in one direction. A single card is never rotated at all
 * - one tilted card is an accident, two are a fan.
 *
 * Values are rounded to 2 decimals: they end up in a style attribute, and a
 * float tail there is noise in the DOM and in the tests alike.
 */
export function handCardTransform(index: number, count: number): HandCardTransform {
  if (count <= 1) return { rotation: 0, drop: 0 };
  // -1 at the left edge, +1 at the right, clamped so an out-of-range index
  // (a caller mid-update) can never throw the card outside the arc.
  const position = clamp((index / (count - 1)) * 2 - 1, -1, 1);
  return {
    rotation: round2(position * HAND_FAN_MAX_DEGREES),
    drop: round2(position * position * HAND_FAN_MAX_DROP_PX),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
