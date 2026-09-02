/**
 * The hero stage's pure arithmetic: scroll position to turn number, line index
 * to the geometry of the bar drawn behind it, and dictionary template to a
 * finished sentence. None of it touches React, the DOM or the clock, so it
 * lives here next to demoBoard.ts where `node --test` can cover it directly
 * and HeroStage.tsx is left with nothing but rendering.
 *
 * Pure and relative-import only, so `node --test` runs it without a loader.
 */

/** The halo a completed line's bar draws around the cells it crosses. */
const LINE_BLEED = "0.375rem";

/** Board indices 0-4 are rows, 5-9 columns, 10 and 11 the two diagonals. */
const FIRST_COLUMN_LINE = 5;
const FIRST_DIAGONAL_LINE = 10;
const MAIN_DIAGONAL_LINE = 10;

/**
 * Absolute-position geometry for one line bar, as a `style` object. Only the
 * properties a bar needs, so the result stays assignable to React's
 * `CSSProperties` without importing React's types into a `node --test` module.
 */
export interface LineBarStyle {
  readonly top?: string;
  readonly left?: string;
  readonly width?: string;
  readonly height?: string;
  readonly transform?: string;
}

/**
 * Which turn a scroll position is showing. `progress` is 0-1 across the
 * stage's scroll span; the match is played over the first `playFraction` of
 * it, so the remainder holds the winning frame long enough to be seen.
 *
 * Total by construction: clamped to 0 at the top, never past `winAt` at the
 * bottom, and monotone in between.
 */
export function turnFor(progress: number, winAt: number, playFraction: number): number {
  const played = Math.min(1, Math.max(0, progress) / playFraction);
  return Math.round(played * winAt);
}

/**
 * Geometry for the bar drawn behind a finished line. `--cell` and `--cell-gap`
 * come from the board that hosts the bar (`.stage-board` or `.step-board`,
 * both in globals.css), so the bars track the board at any size without
 * measuring anything. LINES' order is fixed by demoBoard.ts: 0-4 rows, 5-9
 * columns, 10 the main diagonal, 11 the anti diagonal.
 */
export function lineBarStyle(line: number): LineBarStyle {
  const track = "calc(var(--cell) + var(--cell-gap))";
  if (line < FIRST_COLUMN_LINE) {
    return {
      top: `calc(${line} * ${track} - ${LINE_BLEED})`,
      left: `calc(-1 * ${LINE_BLEED})`,
      width: `calc(100% + 2 * ${LINE_BLEED})`,
      height: `calc(var(--cell) + 2 * ${LINE_BLEED})`,
    };
  }
  if (line < FIRST_DIAGONAL_LINE) {
    return {
      left: `calc(${line - FIRST_COLUMN_LINE} * ${track} - ${LINE_BLEED})`,
      top: `calc(-1 * ${LINE_BLEED})`,
      height: `calc(100% + 2 * ${LINE_BLEED})`,
      width: `calc(var(--cell) + 2 * ${LINE_BLEED})`,
    };
  }
  // A capsule laid corner to corner; `.stage-line-diagonal` gives it the length.
  return {
    left: "50%",
    top: "50%",
    transform: `translate(-50%, -50%) rotate(${line === MAIN_DIAGONAL_LINE ? 45 : -45}deg)`,
  };
}

/** Substitute `{name}` placeholders in a dictionary string. Unknown names stay put. */
export function fillTemplate(template: string, values: Readonly<Record<string, string | number>>): string {
  return Object.entries(values).reduce(
    (filled, [name, value]) => filled.replaceAll(`{${name}}`, String(value)),
    template,
  );
}
