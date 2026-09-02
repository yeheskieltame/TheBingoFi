import { BOARD_DIM, LINES } from "@thebingofi/engine";

/**
 * Where a completed line lives on the 5x5 board, as CSS a component can drop
 * straight onto an absolutely-positioned overlay.
 *
 * Percentages, never pixels: the board is fluid (cells are `aspect-square` in
 * a `grid-cols-5`, the whole grid is `w-full max-w-[21rem]/[24rem]`), so the
 * only stable description of "the middle of row 2" is a fraction of the grid
 * box. The 4px/6px `gap` between cells is deliberately ignored - it shifts a
 * cell centre by under 2% of the board, which is invisible under a bar that
 * is 18% thick (LINE_BAR_THICKNESS_PERCENT below) and on screen for 0.65s.
 *
 * Index order is the engine's `LINES`: 0-4 rows, 5-9 columns, 10 the main
 * diagonal (top-left -> bottom-right), 11 the anti-diagonal.
 */

/** One absolutely-positioned bar, relative to a container that is exactly the grid box. */
export interface LineBarStyle {
  readonly left: string;
  readonly top: string;
  readonly width: string;
  readonly height: string;
  readonly transform: string;
}

/** Bar thickness as a percentage of the board; a cell is 20%, so this covers most of one without touching its neighbours. */
export const LINE_BAR_THICKNESS_PERCENT = 18;

/** One cell as a percentage of the board (20% for the 5x5 board). */
const CELL_PERCENT = 100 / BOARD_DIM;

/** A diagonal of a square is sqrt(2) times its side - the bar has to be that long to reach both corners. */
const DIAGONAL_PERCENT = Math.SQRT2 * 100;

/**
 * The bar for one engine LINES index, or null when the index is not a line
 * (the caller renders nothing rather than a bar in a made-up place).
 *
 * Every variant is built the same way: place the bar's CENTRE on the line's
 * centre, then rotate about that centre. `translate(-50%, -50%)` is relative
 * to the bar's own box, and `rotate` keeps its centre fixed, so the order of
 * the two is what puts a rotated bar where its un-rotated twin would have
 * been. The bar's own long axis is always local X, which is what lets the
 * single `line-sweep` keyframe (a translateX) travel along a row, a column
 * and both diagonals unchanged.
 */
export function lineBarStyle(lineIndex: number): LineBarStyle | null {
  if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= LINES.length) return null;
  const height = `${LINE_BAR_THICKNESS_PERCENT}%`;

  if (lineIndex < BOARD_DIM) {
    const row = lineIndex;
    return { left: "0%", top: centrePercent(row), width: "100%", height, transform: "translateY(-50%)" };
  }

  if (lineIndex < BOARD_DIM * 2) {
    const column = lineIndex - BOARD_DIM;
    // A full-width bar turned a quarter turn: the board is square (5 square
    // cells + 4 equal gaps each way), so its length still spans exactly the
    // column it covers.
    return {
      left: centrePercent(column),
      top: "50%",
      width: "100%",
      height,
      transform: "translate(-50%, -50%) rotate(90deg)",
    };
  }

  // Screen coordinates put +y downwards, so the clockwise 45deg is the main
  // diagonal (top-left -> bottom-right) and -45deg is the anti-diagonal.
  const degrees = lineIndex === BOARD_DIM * 2 ? 45 : -45;
  return {
    left: "50%",
    top: "50%",
    width: `${DIAGONAL_PERCENT}%`,
    height,
    transform: `translate(-50%, -50%) rotate(${degrees}deg)`,
  };
}

/** The centre of row/column `n` as a percentage of the board. */
function centrePercent(n: number): string {
  return `${(n + 0.5) * CELL_PERCENT}%`;
}
