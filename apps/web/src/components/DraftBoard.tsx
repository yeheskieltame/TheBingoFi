"use client";

import { useState, type DragEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { LuSparkle } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import type { BoardSkin } from "@/lib/boardSkins";
import { draftCascadeDelaySeconds, isShuffleChange } from "@/lib/draftMotion";

export interface DraftBoardProps {
  /** 25 numbers, row-major (same layout as engine's Board) - the board being arranged. */
  readonly numbers: readonly number[];
  readonly selectedIndex: number | null;
  readonly onSelectCell: (index: number) => void;
  /** Swap two cells directly (drag & drop path; click path goes through onSelectCell). */
  readonly onSwapCells: (a: number, b: number) => void;
  readonly onShuffle: () => void;
  readonly valid: boolean;
  readonly validationError?: string;
  /** Board-number -> owned-skill artwork (hooks/useBoardSkins.ts), empty when no skill is owned/wallet isn't connected - cosmetic only, see lib/boardSkins.ts. */
  readonly skins?: ReadonlyMap<number, BoardSkin>;
}

/** See MatchBoard.tsx's identical constant - keeps skinned-cell numbers legible over arbitrary artwork. */
const SKIN_TEXT_SHADOW = "[text-shadow:0_1px_2px_rgba(0,0,0,0.85),0_0_6px_rgba(0,0,0,0.6)]";

/** The plan's motion vocabulary spring, shared with the skill hand. */
const CELL_SPRING = { type: "spring", stiffness: 120, damping: 20 } as const;

/**
 * Dumb: 5x5 board editor. Two ways to swap numbers:
 * - click a cell, then click a second cell (works everywhere incl. touch)
 * - drag a cell onto another (HTML5 native DnD - desktop; touch falls back
 *   to click-to-swap, no extra dependency)
 * State lives in hooks/useDraftBoard.ts; only dragOverIndex (pure visual
 * hint) and the "was that a swap or a shuffle?" flag below are local. Reused
 * by /play/match's draft phase and /daily.
 *
 * Renders the grid only - the section heading belongs to the caller, since
 * /daily makes the board its hero (own big title) while /play/match labels it as
 * one phase among several.
 *
 * MOTION. Every cell is keyed by its NUMBER rather than by its grid index, so
 * a swap moves two existing DOM nodes between grid slots instead of
 * re-labelling two nodes that never moved - which is exactly the condition
 * `motion`'s `layout` needs to animate the trade (FLIP). The board is fluid
 * (`aspect-square` cells in a `grid-cols-5`), so measured FLIP is also the
 * only correct approach: there are no fixed pixel positions to interpolate
 * between. Numbers are unique 1..25 by construction (engine's validateBoard),
 * so they are safe React keys.
 *
 * The motion element is a WRAPPER around each button, not the button itself:
 * `motion.button` claims `onDragStart`/`onDragEnd` for its own pan gestures,
 * which collides with the native HTML5 drag & drop this board has always used
 * (and which is the whole desktop swap interaction). Wrapping keeps the
 * button - and therefore every handler, `aria-pressed`, and the disabled/focus
 * behaviour - byte-identical to before.
 */
export default function DraftBoard({
  numbers,
  selectedIndex,
  onSelectCell,
  onSwapCells,
  onShuffle,
  valid,
  validationError,
  skins,
}: DraftBoardProps) {
  const locale = useLocale();
  const t = strings[locale].play.draft;
  const reduceMotion = useReducedMotion();
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // "Adjust state during render" (react.dev's "You Might Not Need an Effect"):
  // a shuffle cascades, a swap does not, and the difference has to be known in
  // the SAME commit the new board renders in - an effect would land one frame
  // late, after the layout animation has already started with no delays.
  const [prevNumbers, setPrevNumbers] = useState(numbers);
  const [cascading, setCascading] = useState(false);
  if (prevNumbers !== numbers) {
    setCascading(isShuffleChange(prevNumbers, numbers));
    setPrevNumbers(numbers);
  }

  return (
    <div className="flex w-full flex-col items-center gap-3.5">
      {/* Dark glass panel: makes the board stand out and stay legible over
          background art (/daily), without getting in the way of a plain
          background (/play/match). Its width follows available space (cells are
          `aspect-square`) so the board doesn't exceed small phone screens. */}
      <div className="w-full max-w-[20rem] rounded-3xl bg-night/40 p-2 backdrop-blur-md sm:max-w-[21rem] sm:p-2.5">
        <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
          {numbers.map((number, index) => {
            const skin = skins?.get(number);
            const selected = selectedIndex === index;
            const draggedOver = dragOverIndex === index;
            const dragHandlers = {
              draggable: true,
              onDragStart: (e: DragEvent<HTMLButtonElement>) => {
                e.dataTransfer.setData("text/plain", String(index));
                e.dataTransfer.effectAllowed = "move";
              },
              onDragOver: (e: DragEvent<HTMLButtonElement>) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDragOverIndex(index);
              },
              onDragLeave: () => setDragOverIndex((prev) => (prev === index ? null : prev)),
              onDragEnd: () => setDragOverIndex(null),
              onDrop: (e: DragEvent<HTMLButtonElement>) => {
                e.preventDefault();
                setDragOverIndex(null);
                const from = Number(e.dataTransfer.getData("text/plain"));
                if (Number.isInteger(from)) onSwapCells(from, index);
              },
            };

            // The selected cell lifts out of the grid; the layout transition
            // is what carries a swapped cell to its new slot. Reduced motion
            // switches both off - `layout={false}` makes a swap an instant
            // re-render, which is the honest "no motion" behaviour, not a
            // slower one.
            const motionProps = {
              layout: reduceMotion ? (false as const) : (true as const),
              initial: false as const,
              animate: reduceMotion ? { scale: 1, y: 0 } : { scale: selected ? 1.06 : 1, y: selected ? -3 : 0 },
              // The plain hover lift the CSS `hover:-translate-y-0.5` used to
              // do; it has to move here because `animate` now owns `y`.
              whileHover: reduceMotion ? undefined : { y: selected ? -5 : -2 },
              whileTap: reduceMotion ? undefined : { scale: 0.97 },
              transition: reduceMotion
                ? { duration: 0 }
                : {
                    ...CELL_SPRING,
                    // The stagger belongs to the LAYOUT animation (the FLIP
                    // move a shuffle/swap triggers) ONLY - `transition` is
                    // also the default for `animate`/`whileHover`/`whileTap`
                    // on this same element, and `cascading` only changes on
                    // the next swap/shuffle, so a top-level `delay` would
                    // leave every hover/tap/select lifted this cell makes
                    // between now and then waiting out the cascade offset
                    // too (review I1). Scoping it under `layout` keeps those
                    // interactions on the plain `CELL_SPRING`.
                    layout: {
                      ...CELL_SPRING,
                      // Only a shuffle cascades. A two-cell swap trades places
                      // at once - staggering it would read as one cell chasing
                      // the other.
                      delay: cascading ? draftCascadeDelaySeconds(index, numbers.length) : 0,
                    },
                  },
              // The selected cell rides above its neighbours while it is lifted.
              className: selected ? "relative z-10" : "relative",
            };

            if (skin) {
              return (
                <motion.div key={number} {...motionProps}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectCell(index)}
                    title={`${t.skinLabel}: ${skin.skillName}`}
                    {...dragHandlers}
                    className={`group relative block aspect-square w-full cursor-grab overflow-hidden rounded-xl font-display text-base font-bold transition-colors active:cursor-grabbing sm:text-lg ${
                      selected
                        ? "shadow-lg shadow-frost/25 ring-2 ring-frost"
                        : draggedOver
                          ? "ring-2 ring-frost/60"
                          : "ring-1 ring-white/20 hover:ring-white/40"
                    }`}
                  >
                    <Image src={skin.imageUrl} alt="" fill sizes="80px" className="object-cover" />
                    <span
                      aria-hidden
                      className={`absolute inset-0 transition-colors ${
                        selected ? "bg-frost/65" : draggedOver ? "bg-white/35" : "bg-black/45 group-hover:bg-black/30"
                      }`}
                    />
                    <LuSparkle
                      aria-hidden
                      className="absolute right-1 top-1 z-20 size-2.5 text-white/85 drop-shadow sm:size-3"
                    />
                    <span
                      className={`relative z-10 ${SKIN_TEXT_SHADOW} ${selected ? "text-glacier-ink" : "text-frost"}`}
                    >
                      {number}
                    </span>
                  </button>
                </motion.div>
              );
            }

            return (
              <motion.div key={number} {...motionProps}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectCell(index)}
                  {...dragHandlers}
                  className={`block aspect-square w-full cursor-grab rounded-xl font-display text-base font-bold transition-colors active:cursor-grabbing sm:text-lg ${
                    selected
                      ? "bg-frost text-glacier-ink shadow-lg shadow-frost/25 ring-2 ring-frost"
                      : draggedOver
                        ? "bg-white/20 text-frost ring-2 ring-frost/60"
                        : "bg-white/8 text-frost ring-1 ring-white/12 backdrop-blur-sm hover:bg-white/16 hover:ring-white/30"
                  }`}
                >
                  {number}
                </button>
              </motion.div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <p className="text-xs text-ice/55">{t.instructions}</p>
        <button
          type="button"
          onClick={onShuffle}
          className="rounded-full border border-white/15 px-3 py-1 font-display text-xs font-semibold text-ice transition-colors hover:border-white/30 hover:text-frost"
        >
          {t.shuffle}
        </button>
      </div>

      {!valid && validationError && (
        <p role="alert" className="text-sm text-red-400">
          {validationError}
        </p>
      )}
    </div>
  );
}
