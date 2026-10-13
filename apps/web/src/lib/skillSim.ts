/**
 * Scripted mini-matches for the skill codex pages: a few frames per skill
 * showing the situation, the card being played and what changes on the
 * board. Pure data (captions are i18n keys, see `skillSim` in i18n), so each
 * story is testable and the component only animates between frames.
 */

export type SimCaption = "s1" | "s2" | "s3" | "s4";

export interface SimBoard {
  /** Row-major numbers, 25 cells. */
  readonly numbers: readonly number[];
  /** Cell indexes shown gold (marked). */
  readonly marked: readonly number[];
  /** Cell indexes being pointed at this frame. */
  readonly focus?: readonly number[];
  /** Cell indexes of a line that just completed (glows). */
  readonly line?: readonly number[];
  /** Cells drawn as "would have been marked, but the skill stopped it". */
  readonly ghost?: readonly number[];
  /** Cells marked by Wild Daub (stamped, since their number was never called). */
  readonly daubed?: readonly number[];
}

export interface SimFrame {
  readonly caption: SimCaption;
  /** Numbers called publicly so far, in order - what makes the board readable. */
  readonly called: readonly number[];
  readonly you: SimBoard;
  /** Only the skills that touch a rival show their board. */
  readonly rival?: SimBoard;
  /** The skill card: in hand, or played this frame. */
  readonly card: "hand" | "played";
  /** Set when the RIVAL plays a card this frame (Nullify's story). */
  readonly rivalCard?: string;
}

const PLAIN = Array.from({ length: 25 }, (_, i) => i + 1);
const TOP_ROW = [0, 1, 2, 3, 4];
const SECOND_ROW = [5, 6, 7, 8, 9];
const MIDDLE_ROW = [10, 11, 12, 13, 14];

/** Index of `n` on the plain 1-25 board. */
const at = (n: number) => n - 1;

/** Cells of `numbers` whose number has been called (plus any marked by position). */
function marks(numbers: readonly number[], called: readonly number[], extra: readonly number[] = []): number[] {
  return numbers.flatMap((n, i) => (called.includes(n) || extra.includes(i) ? [i] : []));
}

const BOTTOM_ROW = [20, 21, 22, 23, 24];

// Wild Daub's card number is 7: the second row waits on it.
const DAUB_CALLED = [6, 1, 8, 2, 9, 10];

const WILD_DAUB: readonly SimFrame[] = [
  {
    caption: "s1",
    called: DAUB_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DAUB_CALLED), focus: [at(7)] },
    card: "hand",
  },
  {
    caption: "s2",
    called: DAUB_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DAUB_CALLED), focus: [at(7)] },
    card: "played",
  },
  {
    caption: "s3",
    called: DAUB_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DAUB_CALLED, [at(7)]), daubed: [at(7)], line: SECOND_ROW },
    card: "played",
  },
];

// Double Call's card number is 22: the bottom row waits on it, the top row on 3.
const DOUBLE_CALLED = [21, 1, 23, 2, 24, 4, 25, 5];

const DOUBLE_CALL: readonly SimFrame[] = [
  {
    caption: "s1",
    called: DOUBLE_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DOUBLE_CALLED), focus: [at(22), at(3)] },
    card: "hand",
  },
  {
    caption: "s2",
    called: DOUBLE_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DOUBLE_CALLED), focus: [at(22), at(3)] },
    card: "played",
  },
  {
    caption: "s3",
    called: [...DOUBLE_CALLED, 22],
    you: { numbers: PLAIN, marked: marks(PLAIN, [...DOUBLE_CALLED, 22]), line: BOTTOM_ROW, focus: [at(3)] },
    card: "played",
  },
  {
    caption: "s4",
    called: [...DOUBLE_CALLED, 22, 3],
    you: { numbers: PLAIN, marked: marks(PLAIN, [...DOUBLE_CALLED, 22, 3]), line: [...TOP_ROW, ...BOTTOM_ROW] },
    card: "played",
  },
];

/** The rival's middle row holds the same five numbers as yours: you both wait on 13. */
const RIVAL_GHOST = [9, 4, 21, 17, 2, 25, 8, 19, 1, 6, 15, 11, 13, 12, 14, 7, 24, 3, 10, 16, 23, 5, 18, 20, 22];
const GHOST_CALLED = [11, 12, 14, 15, 1, 7];

const GHOST_CALL: readonly SimFrame[] = [
  {
    caption: "s1",
    called: GHOST_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, GHOST_CALLED), focus: [at(13)] },
    rival: { numbers: RIVAL_GHOST, marked: marks(RIVAL_GHOST, GHOST_CALLED), focus: [12] },
    card: "hand",
  },
  {
    caption: "s2",
    called: GHOST_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, GHOST_CALLED), focus: [at(13)] },
    rival: { numbers: RIVAL_GHOST, marked: marks(RIVAL_GHOST, GHOST_CALLED), focus: [12] },
    card: "played",
  },
  {
    caption: "s3",
    // 13 is a ghost call: it never joins the public list.
    called: GHOST_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, [...GHOST_CALLED, 13]), line: MIDDLE_ROW },
    rival: { numbers: RIVAL_GHOST, marked: marks(RIVAL_GHOST, GHOST_CALLED), ghost: [12] },
    card: "played",
  },
];

/** Cell Swap's card number is 12: already called, stranded below the top row's gap (3). */
const SWAP_AFTER = PLAIN.map((n) => (n === 3 ? 12 : n === 12 ? 3 : n));

const SWAP_CALLED = [4, 1, 12, 5, 2];

const CELL_SWAP: readonly SimFrame[] = [
  {
    caption: "s1",
    called: SWAP_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, SWAP_CALLED), focus: [at(3), at(12)] },
    card: "hand",
  },
  {
    caption: "s2",
    called: SWAP_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, SWAP_CALLED), focus: [at(3), at(12)] },
    card: "played",
  },
  {
    caption: "s3",
    called: SWAP_CALLED,
    you: { numbers: SWAP_AFTER, marked: marks(SWAP_AFTER, SWAP_CALLED), line: TOP_ROW },
    card: "played",
  },
];

/** The rival's top row is 22, 14, 3, 7, 9 and waits on 7 - their Wild Daub's number. */
const RIVAL_NULLIFY = [22, 14, 3, 7, 9, 1, 18, 25, 11, 5, 16, 2, 20, 8, 24, 13, 10, 4, 19, 12, 6, 23, 15, 21, 17];
const NULLIFY_CALLED = [22, 14, 3, 9];

const NULLIFY: readonly SimFrame[] = [
  {
    caption: "s1",
    called: NULLIFY_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, NULLIFY_CALLED) },
    rival: { numbers: RIVAL_NULLIFY, marked: marks(RIVAL_NULLIFY, NULLIFY_CALLED), focus: [3] },
    card: "hand",
  },
  {
    caption: "s2",
    called: NULLIFY_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, NULLIFY_CALLED) },
    rival: { numbers: RIVAL_NULLIFY, marked: marks(RIVAL_NULLIFY, NULLIFY_CALLED), focus: [3] },
    card: "hand",
    rivalCard: "WILD_DAUB",
  },
  {
    caption: "s3",
    called: NULLIFY_CALLED,
    // Nullify's card number, 25, lands on your board.
    you: { numbers: PLAIN, marked: marks(PLAIN, NULLIFY_CALLED, [at(25)]), daubed: [at(25)] },
    rival: { numbers: RIVAL_NULLIFY, marked: marks(RIVAL_NULLIFY, NULLIFY_CALLED), ghost: [3] },
    card: "played",
    rivalCard: "WILD_DAUB",
  },
];

export const SKILL_SIMS: Readonly<Record<string, readonly SimFrame[]>> = {
  WILD_DAUB,
  DOUBLE_CALL,
  GHOST_CALL,
  CELL_SWAP,
  NULLIFY,
};
