"use client";

import { useState } from "react";

const LETTERS = ["B", "I", "N", "G", "O"] as const;

export interface BingoLettersProps {
  /** Completed line count; the first `count` letters light up (5 = full BINGO). */
  readonly count: number;
  /** Small variant for table rows / player lists. */
  readonly compact?: boolean;
  /**
   * The match stage's giant backdrop word (the 3D Collectible Hero reference's
   * ghost text): unlit letters are a whisper of ivory, lit ones turn gilt.
   * Decorative - it is aria-hidden, the player list carries the readable count.
   */
  readonly ghost?: boolean;
}

/**
 * Dumb: line progress as B-I-N-G-O letters — 1 line = B, 5 lines = BINGO.
 * Lit letters use snow white + glow, unlit ones stay dark glass:
 * the contrast is deliberately sharp because this is a "how close to winning"
 * indicator that gets read at a glance mid-match.
 */
export default function BingoLetters({ count, compact = false, ghost = false }: BingoLettersProps) {
  const lit = Math.min(count, LETTERS.length);

  // "Storing information from previous renders" (react.dev, useState): the
  // letters that just lit up are animated once, without an effect - so the
  // whole row doesn't bounce on every unrelated re-render.
  //
  // `poppedFrom` has to be STATE, not a value derived from `prevLit` on the
  // fly. Adjusting state during render makes React re-run this component
  // immediately with the new state and throw the in-progress output away, so
  // by the time anything is committed `prevLit === lit` and a derived
  // `prevLit < lit ? prevLit : lit` is always just `lit` - the range
  // `[from, lit)` is empty and `animate-letter` never reaches the DOM (the
  // bug this replaces). Written into state alongside `prevLit`, the
  // pre-adjustment value survives into the committed render.
  const [prevLit, setPrevLit] = useState(lit);
  const [poppedFrom, setPoppedFrom] = useState(lit);
  if (prevLit !== lit) {
    setPrevLit(lit);
    setPoppedFrom(Math.min(prevLit, lit));
  }
  if (ghost)
    return (
      <span
        aria-hidden
        className="pointer-events-none flex select-none whitespace-nowrap font-regal font-black uppercase leading-none tracking-[-0.02em]"
        // `--ghost-size` lets a page set its own scale (the result card runs it smaller).
        style={{ fontSize: "var(--ghost-size, clamp(84px, 19vw, 300px))" }}
      >
        {LETTERS.map((letter, i) => (
          <span
            key={letter}
            className={`transition-colors duration-[650ms] ${i < lit ? "text-gilt text-gilt-bloom" : "text-cream/[0.045]"} ${
              i >= poppedFrom && i < lit ? "animate-letter" : ""
            }`}
          >
            {letter}
          </span>
        ))}
      </span>
    );
  return (
    <span className={`inline-flex ${compact ? "gap-0.5" : "gap-1.5"}`} aria-label={`${lit}/5 BINGO`}>
      {LETTERS.map((letter, i) => (
        <span
          key={letter}
          className={`flex items-center justify-center rounded-lg font-display font-bold transition-all ${
            compact ? "size-5 text-[10px]" : "size-9 text-lg sm:size-10 sm:text-xl"
          } ${
            i < lit
              ? "bg-[image:var(--gradient-gilt)] text-hall-deep shadow-[0_0_10px_-2px_rgb(198_160_84/0.65)]"
              : "bg-hall-deep text-cream-muted/35 ring-1 ring-gold/20"
          } ${!compact && i >= poppedFrom && i < lit ? "animate-letter" : ""}`}
        >
          {letter}
        </span>
      ))}
    </span>
  );
}
