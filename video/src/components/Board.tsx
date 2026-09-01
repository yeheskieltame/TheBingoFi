import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { C, FONT, alpha } from "../theme";

/**
 * 5x5 board like in `web/src/components/MatchBoard.tsx`, including the
 * coloring, which is easy to get backwards if you guess: a MARKED cell is
 * snow white, an unmarked cell is glacier blue. Not the other way around.
 */

/** Real board from the documentation screenshot, so the video doesn't use made-up numbers. */
export const DEMO_BOARD: readonly number[] = [
  22, 10, 8, 23, 17, 20, 16, 15, 11, 2, 4, 24, 7, 13, 3, 12, 25, 14, 19, 18, 6, 9, 21, 1, 5,
];

export const CELL = 100;
export const GAP = 14;
export const PAD = 26;
/** Total board width/height including its panel padding. */
export const BOARD_SIZE = CELL * 5 + GAP * 4 + PAD * 2;

/** Center point of cell `i`, relative to the board's top-left corner. */
export const cellCenter = (i: number) => ({
  x: PAD + (i % 5) * (CELL + GAP) + CELL / 2,
  y: PAD + Math.floor(i / 5) * (CELL + GAP) + CELL / 2,
});

/** Duration of the "daub" animation in frames, equivalent to 0.45s in `globals.css`. */
const POP = 14;

interface BoardProps {
  readonly numbers: readonly number[];
  /** cell index -> local frame when that cell got marked. Each cell bounces on its own. */
  readonly markedAt: ReadonlyMap<number, number>;
  /** index of the cell currently highlighted by the cursor (halo, not yet marked). */
  readonly hovered?: number | null;
}

export const Board: React.FC<BoardProps> = ({ numbers, markedAt, hovered = null }) => {
  const frame = useCurrentFrame();

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(5, ${CELL}px)`,
        gap: GAP,
        padding: PAD,
        borderRadius: 32,
        background: alpha(C.glacierInk, 0.55),
        border: `1.5px solid ${alpha(C.frost, 0.12)}`,
        boxShadow: `0 50px 120px ${alpha(C.night, 0.8)}, inset 0 1px 0 ${alpha(C.frost, 0.08)}`,
      }}
    >
      {numbers.map((n, i) => {
        const at = markedAt.get(i);
        const marked = at !== undefined && frame >= at;
        const pop = marked ? interpolate(frame - at, [0, POP], [0, 1], { extrapolateRight: "clamp" }) : 1;

        /* Daub-pop curve from globals.css: shrink first, overshoot past 1, then settle. */
        const scale = marked ? interpolate(pop, [0, 0.55, 1], [0.82, 1.12, 1]) : 1;
        const ring = marked ? interpolate(pop, [0, 1], [0, 14]) : 0;
        const isHover = hovered === i && !marked;

        return (
          <div
            key={i}
            style={{
              width: CELL,
              height: CELL,
              borderRadius: 18,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: FONT.display,
              fontWeight: 800,
              fontSize: 40,
              transform: `scale(${scale}) translateY(${isHover ? -5 : 0}px)`,
              background: marked ? C.frost : isHover ? C.glacier : C.glacierDeep,
              color: marked ? C.glacierInk : C.frost,
              border: `1.5px solid ${marked ? C.frost : C.glacier}`,
              boxShadow: marked
                ? `0 12px 34px ${alpha(C.frost, 0.22)}, 0 0 0 ${ring}px ${alpha(C.frost, (1 - pop) * 0.6)}`
                : isHover
                  ? `0 14px 34px ${alpha(C.glacier, 0.45)}`
                  : "none",
            }}
          >
            {n}
          </div>
        );
      })}
    </div>
  );
};

/** The B-I-N-G-O row, one letter per completed line (`BingoLetters.tsx` in web). */
export const BingoLetters: React.FC<{
  /** How many letters are lit, and since which local frame (for the bounce). */
  readonly litAt: readonly number[];
  readonly size?: number;
}> = ({ litAt, size = 84 }) => {
  const frame = useCurrentFrame();

  return (
    <div style={{ display: "flex", gap: 14 }}>
      {(["B", "I", "N", "G", "O"] as const).map((letter, i) => {
        const at = litAt[i];
        const lit = at !== undefined && frame >= at;
        const t = lit ? interpolate(frame - at, [0, 15], [0, 1], { extrapolateRight: "clamp" }) : 0;
        /* letter-pop: 0.5x + tilted, overshoot to 1.25x, land straight at 1x. */
        const scale = lit ? interpolate(t, [0, 0.6, 1], [0.5, 1.25, 1]) : 1;
        const rot = lit ? interpolate(t, [0, 0.6, 1], [-8, 3, 0]) : 0;

        return (
          <div
            key={letter}
            style={{
              width: size,
              height: size,
              borderRadius: size * 0.2,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: FONT.display,
              fontWeight: 800,
              fontSize: size * 0.5,
              transform: `scale(${scale}) rotate(${rot}deg)`,
              background: lit ? C.frost : alpha(C.frost, 0.05),
              color: lit ? C.glacierInk : alpha(C.ice, 0.25),
              border: `1.5px solid ${lit ? C.frost : alpha(C.frost, 0.1)}`,
              boxShadow: lit ? `0 14px 40px ${alpha(C.frost, 0.3)}` : "none",
            }}
          >
            {letter}
          </div>
        );
      })}
    </div>
  );
};
