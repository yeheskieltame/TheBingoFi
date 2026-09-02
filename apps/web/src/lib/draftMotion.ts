/**
 * Draft-board motion arithmetic (components/DraftBoard.tsx): telling a
 * two-cell SWAP apart from a whole-board SHUFFLE, and spreading the shuffle's
 * 25 cells over a fixed budget.
 *
 * Pure and DOM-free - the component only ever holds the previous `numbers`
 * array, and the "was that a swap or a shuffle?" question has an exact answer
 * that a test can pin. hooks/useDraftBoard.ts is untouched: it stays the
 * owner of the board state and of every validation rule, and this module only
 * reads the arrays it produces.
 */

/** Total time a shuffle cascade may take, in ms - the plan's "shuffle cascades (stagger <= 400ms total)". */
export const DRAFT_SHUFFLE_TOTAL_MS = 380;

/** How many positions hold a different number in `next` than they did in `prev`. Length mismatch counts as fully changed. */
export function movedCellCount(prev: readonly number[], next: readonly number[]): number {
  if (prev.length !== next.length) return next.length;
  let moved = 0;
  for (let i = 0; i < next.length; i++) {
    if (next[i] !== prev[i]) moved++;
  }
  return moved;
}

/**
 * True when a board change was a shuffle rather than a swap.
 *
 * A swap moves EXACTLY two cells (hooks/useDraftBoard.ts's `swapCells` rejects
 * `a === b`, so it can never move fewer), while a fresh Fisher-Yates
 * permutation moves far more. The threshold is therefore "more than two", not
 * a guess: the only way a real shuffle lands on <= 2 moved cells is when it
 * happens to reproduce almost the same board, and then a cascade would have
 * nothing to show anyway.
 */
export function isShuffleChange(prev: readonly number[], next: readonly number[]): boolean {
  return movedCellCount(prev, next) > 2;
}

/**
 * The delay for cell `index` of `count`, in SECONDS (what `motion` wants).
 *
 * Reading order, left to right and top to bottom, so the cascade travels the
 * way the eye already scans the board. The LAST cell starts at the full
 * budget, so the whole cascade is `totalMs` plus one cell's own animation -
 * which is why the budget is 380ms against the plan's 400ms ceiling.
 */
export function draftCascadeDelaySeconds(
  index: number,
  count: number,
  totalMs: number = DRAFT_SHUFFLE_TOTAL_MS,
): number {
  if (count <= 1 || index <= 0) return 0;
  const clamped = Math.min(index, count - 1);
  return (clamped / (count - 1)) * (totalMs / 1000);
}
