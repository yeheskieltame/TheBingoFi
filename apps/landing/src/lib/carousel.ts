/**
 * The skill carousel's pure arithmetic: which pose a card takes on the
 * perspective stage given its distance from the active card, how that distance
 * wraps around a ring of cards, and how the visible counter is worded.
 *
 * None of it touches React or the DOM, so `node --test` covers the wrap-around
 * cases directly and SkillCarousel.tsx is left with nothing but rendering.
 *
 * Pure and relative-import only, so `node --test` runs it without a loader.
 */

/**
 * How far from the centre a card is still posed individually. Beyond this it
 * reuses the deepest pose, so the stage looks the same with five cards or
 * fifteen.
 */
export const MAX_DEPTH = 2;

/**
 * One card's place on the stage. `x` is a percentage of the card's own width
 * (so the deck scales with `--card-w`, and `--deck-spread` can narrow the whole
 * fan on a phone without a second table), `z` is in pixels against the stage's
 * `perspective`, and `rotateY` is degrees.
 */
export interface CardPose {
  readonly x: number;
  readonly z: number;
  readonly rotateY: number;
  readonly opacity: number;
  readonly zIndex: number;
}

/**
 * The three poses, by absolute distance from the active card: `z` runs
 * 220 → -60 and `rotateY` 0 → 35°. Only three distances exist on a five-card
 * ring, so the curve is written out as a table rather than evaluated - the
 * easing that matters is the one the card travels along between poses, and
 * that is the CSS transition's cubic-bezier (see `.deck-card`).
 *
 * Opacity barely moves - 1 → 0.95 → 0.85 - and the depth is carried by `z`,
 * the rotation and the shadow instead. Two reasons. A card that fades also
 * stops occluding the card behind it, and the deck then reads as five
 * transparencies stacked on one another rather than as five cards. And the
 * body copy is `text-ice`: at 0.85 it still clears 6:1 on the night
 * background, where a 0.6 card would sit at 5.6:1 and a 0.5 one would fail.
 */
const POSES: readonly CardPose[] = [
  { x: 0, z: 220, rotateY: 0, opacity: 1, zIndex: 30 },
  { x: 82, z: 80, rotateY: 35, opacity: 0.95, zIndex: 20 },
  { x: 158, z: -60, rotateY: 35, opacity: 0.85, zIndex: 10 },
];

/**
 * The signed, shortest distance from the active card to `index` around a ring
 * of `count` cards: 0 for the active card, negative to its left, positive to
 * its right. With five cards the result is always -2…2.
 */
export function circularOffset(index: number, active: number, count: number): number {
  const half = Math.floor(count / 2);
  return ((((index - active) % count) + count + half) % count) - half;
}

/**
 * The pose for a card `offset` steps from the centre. Mirrored around the
 * centre: a card on the left is pushed left and turned to face the middle
 * (positive `rotateY` swings its face rightwards), and vice versa.
 */
export function cardPose(offset: number): CardPose {
  const depth = Math.min(Math.abs(offset), MAX_DEPTH);
  const pose = POSES[depth] ?? POSES[MAX_DEPTH]!;
  // Returned as-is rather than mirrored by a zero `side`: multiplying by 0
  // would hand the caller -0 for both `x` and `rotateY`.
  if (offset === 0) return pose;
  const side = Math.sign(offset);
  return { ...pose, x: pose.x * side, rotateY: -pose.rotateY * side };
}

/** The active index after moving `delta` cards, wrapping at both ends. */
export function stepBy(active: number, delta: number, count: number): number {
  return (((active + delta) % count) + count) % count;
}

/** "Skill {i} of {n}" with the 1-based position filled in. Unknown names stay put. */
export function cardCounter(template: string, active: number, count: number): string {
  return template.replaceAll("{i}", String(active + 1)).replaceAll("{n}", String(count));
}
