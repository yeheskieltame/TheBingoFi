"use client";

import { useState, type DragEvent } from "react";
import { motion, useReducedMotion } from "motion/react";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import type { BoardSkin } from "@/lib/boardSkins";
import { draftCascadeDelaySeconds, isShuffleChange } from "@/lib/draftMotion";
import Tile3D from "@/components/match/Tile3D";
import Tilt3D from "@/components/Tilt3D";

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
      {/* The same 3D tray as the match (components/Tilt3D.tsx), so the board
          the player arranges here is the board they play on. Width follows
          available space (cells are `aspect-square`). */}
      <Tilt3D
        baseX={16}
        maxY={6}
        maxX={4}
        depth={12}
        radius="rounded-[1.6rem]"
        className="w-full max-w-[20rem] sm:max-w-[22rem]"
      >
        <div className="rounded-[1.6rem] bg-card p-2.5 shadow-[inset_0_1px_0_rgb(239_217_160/0.25),inset_0_0_0_1.5px_rgb(198_160_84/0.55),0_40px_60px_-30px_rgb(0_0_0/0.9)] [transform-style:preserve-3d]">
          <div className="grid grid-cols-5 gap-1.5 [transform-style:preserve-3d] sm:gap-2">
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
                className: `[transform-style:preserve-3d] ${selected ? "relative z-10" : "relative"}`,
              };

              return (
                <motion.div key={number} {...motionProps}>
                  <Tile3D
                    number={number}
                    skin={skin}
                    title={skin ? `${t.skinLabel}: ${skin.skillName}` : undefined}
                    tone={selected ? "picked" : draggedOver ? "target" : "live"}
                    aria-pressed={selected}
                    onClick={() => onSelectCell(index)}
                    {...dragHandlers}
                    className="cursor-grab active:cursor-grabbing"
                  />
                </motion.div>
              );
            })}
          </div>
        </div>
      </Tilt3D>

      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <p className="text-xs text-ice/55">{t.instructions}</p>
        <button
          type="button"
          onClick={onShuffle}
          className="rounded-full border border-white/15 px-4 py-2 font-display text-xs font-semibold text-ice transition-colors hover:border-white/30 hover:text-frost"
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
