import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

import { C, FONT, alpha } from "../theme";

/**
 * Board 5x5 seperti di `web/src/components/MatchBoard.tsx`, termasuk warnanya
 * yang gampang terbalik kalau ditebak: sel TER-MARK itu putih salju, sel yang
 * belum dipanggil justru biru gletser. Bukan sebaliknya.
 */

/** Board asli dari screenshot dokumentasi, supaya video tidak memakai angka karangan. */
export const DEMO_BOARD: readonly number[] = [
  22, 10, 8, 23, 17,
  20, 16, 15, 11, 2,
  4, 24, 7, 13, 3,
  12, 25, 14, 19, 18,
  6, 9, 21, 1, 5,
];

export const CELL = 100;
export const GAP = 14;
export const PAD = 26;
/** Lebar/tinggi total board termasuk padding panelnya. */
export const BOARD_SIZE = CELL * 5 + GAP * 4 + PAD * 2;

/** Titik tengah sel ke-`i`, relatif terhadap sudut kiri-atas board. */
export const cellCenter = (i: number) => ({
  x: PAD + (i % 5) * (CELL + GAP) + CELL / 2,
  y: PAD + Math.floor(i / 5) * (CELL + GAP) + CELL / 2,
});

/** Durasi animasi "daub" dalam frame, setara 0.45s di `globals.css`. */
const POP = 14;

interface BoardProps {
  readonly numbers: readonly number[];
  /** index sel -> frame lokal saat sel itu ter-mark. Sel memantul sendiri. */
  readonly markedAt: ReadonlyMap<number, number>;
  /** index sel yang sedang disorot kursor (halo, belum ter-mark). */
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

        /* Kurva daub-pop dari globals.css: mengecil dulu, lewati 1, lalu diam. */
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

/** Deret B-I-N-G-O, satu huruf per garis selesai (`BingoLetters.tsx` di web). */
export const BingoLetters: React.FC<{
  /** Berapa huruf menyala, dan sejak frame lokal berapa (untuk pantulannya). */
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
        /* letter-pop: 0.5x + miring, lewati 1.25x, mendarat lurus di 1x. */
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
