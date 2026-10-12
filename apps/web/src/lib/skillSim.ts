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

const DAUB_CALLED = [13, 1, 19, 2, 5, 3];

const WILD_DAUB: readonly SimFrame[] = [
  {
    caption: "s1",
    called: DAUB_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DAUB_CALLED), focus: [at(4)] },
    card: "hand",
  },
  {
    caption: "s2",
    called: DAUB_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DAUB_CALLED), focus: [at(4)] },
    card: "played",
  },
  {
    caption: "s3",
    called: DAUB_CALLED,
    you: { numbers: PLAIN, marked: marks(PLAIN, DAUB_CALLED, [at(4)]), daubed: [at(4)], line: TOP_ROW },
    card: "played",
  },
];

const DOUBLE_CALLED = [1, 6, 4, 9, 2, 7, 5, 10];

const DOUBLE_CALL: readonly SimFrame[] = [
  {
    caption: "s1",
    called: DOUBLE_CALLED,
    you: { numbers: PLAIN, marked: [0, 1, 3, 4, 5, 6, 8, 9], focus: [2, 7] },
    card: "hand",
  },
  {
    caption: "s2",
    called: DOUBLE_CALLED,
    you: { numbers: PLAIN, marked: [0, 1, 3, 4, 5, 6, 8, 9], focus: [2, 7] },
    card: "played",
  },
  {
    caption: "s3",
    called: [...DOUBLE_CALLED, 3],
    you: { numbers: PLAIN, marked: [0, 1, 2, 3, 4, 5, 6, 8, 9], line: TOP_ROW, focus: [7] },
    card: "played",
  },
  {
    caption: "s4",
    called: [...DOUBLE_CALLED, 3, 8],
    you: { numbers: PLAIN, marked: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], line: [...TOP_ROW, ...SECOND_ROW] },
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

/** 18 sits in the top row's gap; 3 (already called) sits alone further down. */
const SWAP_BEFORE = PLAIN.map((n) => (n === 3 ? 18 : n === 18 ? 3 : n));

const SWAP_CALLED = [4, 1, 3, 5, 2];

const CELL_SWAP: readonly SimFrame[] = [
  {
    caption: "s1",
    called: SWAP_CALLED,
    you: { numbers: SWAP_BEFORE, marked: [0, 1, 3, 4, at(18)], focus: [2, at(18)] },
    card: "hand",
  },
  {
    caption: "s2",
    called: SWAP_CALLED,
    you: { numbers: SWAP_BEFORE, marked: [0, 1, 3, 4, at(18)], focus: [2, at(18)] },
    card: "played",
  },
  {
    caption: "s3",
    called: SWAP_CALLED,
    you: { numbers: PLAIN, marked: [0, 1, 2, 3, 4], line: TOP_ROW },
    card: "played",
  },
];

/** The rival's top row is 7, 14, 3, 22, 9 and waits on 22. */
const RIVAL_NULLIFY = [7, 14, 3, 22, 9, 1, 18, 25, 11, 5, 16, 2, 20, 8, 24, 13, 10, 4, 19, 12, 6, 23, 15, 21, 17];
const NULLIFY_CALLED = [7, 14, 3, 9];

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
    you: { numbers: PLAIN, marked: marks(PLAIN, NULLIFY_CALLED) },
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
