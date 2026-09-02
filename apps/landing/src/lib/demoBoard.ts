/**
 * Rules for the landing hero's playable board - a deterministic 5x5 bingo
 * script the visitor advances by scrolling.
 *
 * Deliberately NOT an import from @thebingofi/engine: the landing app depends
 * only on @thebingofi/{ui,i18n,chain}, and the hero needs nothing more than
 * the 12-line table plus a seeded board and call order. The table is built the
 * same way and in the same order as packages/engine/src/engine/lines.ts
 * (5 rows, 5 columns, main diagonal, anti diagonal), so the animation shows
 * the game's real geometry and line indices stay comparable across the two.
 *
 * Pure and relative-import only, so `node --test` runs it without a loader.
 */

/** A board is 5x5, stored flat and row-major: index = row * BOARD_DIM + col. */
export const BOARD_DIM = 5;

const BOARD_SIZE = BOARD_DIM * BOARD_DIM;

/** Five completed lines is BINGO - the same win condition as a real match. */
const LINES_TO_WIN = 5;

/** The numbers every board and every call order permutes: 1-25. */
const NUMBERS: readonly number[] = Array.from({ length: BOARD_SIZE }, (_, index) => index + 1);

/** All 12 winning lines, each 5 board indices (0-24). Order matches the engine. */
export const LINES: readonly (readonly number[])[] = buildLines();

function buildLines(): readonly (readonly number[])[] {
  const rows: number[][] = [];
  const columns: number[][] = [];
  const diagonalMain: number[] = [];
  const diagonalAnti: number[] = [];

  for (let i = 0; i < BOARD_DIM; i++) {
    rows.push(Array.from({ length: BOARD_DIM }, (_, col) => i * BOARD_DIM + col));
    columns.push(Array.from({ length: BOARD_DIM }, (_, row) => row * BOARD_DIM + i));
    diagonalMain.push(i * BOARD_DIM + i);
    diagonalAnti.push(i * BOARD_DIM + (BOARD_DIM - 1 - i));
  }

  return [...rows, ...columns, diagonalMain, diagonalAnti];
}

/** One scripted demo match: where the numbers sit, and the order they are called in. */
export interface DemoScript {
  /** 25 numbers, 1-25, row-major - the drafted board. */
  readonly board: readonly number[];
  /** The same 25 numbers in the order they are called. */
  readonly calls: readonly number[];
}

/** mulberry32 - a 32-bit PRNG small enough to inline and stable across engines. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    let t = (state += 0x6d2b79f5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates driven by mulberry32: same seed, same permutation, input untouched. */
export function seededShuffle(values: readonly number[], seed: number): number[] {
  const random = mulberry32(seed);
  const shuffled = [...values];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled;
}

/** Board and call order from one seed, offset by the golden ratio so the two streams differ. */
export function buildDemoScript(seed: number): DemoScript {
  return { board: seededShuffle(NUMBERS, seed), calls: seededShuffle(NUMBERS, seed ^ 0x9e3779b9) };
}

/** One flag per cell: is that cell's number among the first `callCount` calls? */
export function markedAfter(script: DemoScript, callCount: number): readonly boolean[] {
  const called = new Set(script.calls.slice(0, callCount));
  return script.board.map((value) => called.has(value));
}

/** How many of the 12 lines are fully marked (0-12). */
export function completedLines(marked: readonly boolean[]): number {
  return LINES.filter((line) => line.every((index) => marked[index])).length;
}

/** The first call count at which the script reaches five lines. */
export function callsToWin(script: DemoScript): number {
  for (let count = 1; count < script.calls.length; count++) {
    if (completedLines(markedAfter(script, count)) >= LINES_TO_WIN) return count;
  }
  // Unreachable in practice: every number is called by the last step, which
  // completes all 12 lines. Kept so the function is total.
  return script.calls.length;
}

/**
 * The seed the hero plays. It is chosen for its PACING, not for its speed: the
 * five lines complete on calls 6, 11, 13, 16 and 18, so every B-I-N-G-O letter
 * lights on a turn of its own, the first one lights about a third of the way
 * down the scroll, and the last three arrive as a crescendo. A faster seed is
 * not a better one - the fastest win a 5x5 board admits is 16 calls (see the
 * 16-marked-cells floor in demoBoard.test.ts), but such seeds daub in silence
 * for a dozen turns and then light all five letters at the end, which reads as
 * a stall followed by a flash.
 *
 * Picked by scanning seeds 1-3_000_000 in a throwaway script (not shipped),
 * scoring each five-line schedule against evenly spread letter-lighting turns
 * and rejecting any that wins later than call 19 or lights two letters on one
 * turn. demoBoard.test.ts pins the schedule, so a change of seed or of the
 * shuffle cannot quietly re-pace the hero.
 */
export const DEMO_SEED = 438411;
