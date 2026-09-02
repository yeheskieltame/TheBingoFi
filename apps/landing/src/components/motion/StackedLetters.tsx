"use client";

import { useState } from "react";

/** One giant glyph per line the visitor still has to complete. */
const LETTERS = ["B", "I", "N", "G", "O"] as const;

/**
 * The extrusion behind each glyph, back to front. `step` multiplies the shared
 * `--stack-step` offset, which is in `em` - so the depth is always the same
 * fraction of the glyph and a small sign reads as a small carved word rather
 * than as a smear of layers under a thin letter.
 */
const DEPTH_LAYERS = [
  { step: 3, className: "text-night-soft" },
  { step: 2, className: "text-glacier-ink" },
  { step: 1, className: "text-glacier-deep" },
] as const;

export interface StackedLettersProps {
  /** How many letters are lit (0-5) - one per completed line. */
  readonly lit: number;
  /** Positioning classes from the stage; the component owns everything else. */
  readonly className?: string;
}

/**
 * The stage's backdrop: B-I-N-G-O as five extruded glyphs, each a stack of
 * four copies offset downwards so the word reads as a solid carved object.
 * Only the front face changes state - it is a dim frost ghost until its line
 * completes, then it turns `lantern` and pops once (CONCEPT.md's "one
 * completed line lights one letter").
 *
 * Decorative: the board's `aria-label` and the stage's live region carry the
 * same information in words, so the whole word is `aria-hidden`.
 */
export function StackedLetters({ lit, className = "" }: StackedLettersProps) {
  // "Adjust state during render" (react.dev, "You Might Not Need an Effect"):
  // only the letters that lit up on THIS render pop. Without it every letter
  // would bounce again on every scroll step.
  //
  // The DERIVED value has to live in state too. Calling a setter during render
  // makes React throw away the JSX of that pass and re-render immediately, so
  // the committed render is always one where `previousLit === lit`; a
  // `Math.min(previousLit, lit)` recomputed after the adjustment would be
  // `lit` every time and no letter would ever pop. Keeping `poppedFrom` in
  // state carries the old count into the render that is actually committed.
  const [previousLit, setPreviousLit] = useState(lit);
  const [poppedFrom, setPoppedFrom] = useState(lit);
  if (previousLit !== lit) {
    setPoppedFrom(Math.min(previousLit, lit));
    setPreviousLit(lit);
  }

  return (
    <div
      aria-hidden
      className={`flex select-none items-end justify-center gap-[1.5vw] [--stack-step:0.09em] ${className}`}
    >
      {LETTERS.map((letter, index) => {
        const isLit = index < lit;
        return (
          <span key={letter} className="stack-letter relative inline-block">
            {DEPTH_LAYERS.map(({ step, className: layerClassName }) => (
              <span
                key={step}
                className={`absolute inset-0 ${layerClassName}`}
                style={{ transform: `translateY(calc(var(--stack-step) * ${step}))` }}
              >
                {letter}
              </span>
            ))}
            <span
              className={`relative block transition-colors duration-300 ${
                isLit ? "text-lantern drop-shadow-[0_0_30px_rgba(255,181,71,0.45)]" : "text-frost/45"
              } ${isLit && index >= poppedFrom ? "animate-letter" : ""}`}
            >
              {letter}
            </span>
          </span>
        );
      })}
    </div>
  );
}
