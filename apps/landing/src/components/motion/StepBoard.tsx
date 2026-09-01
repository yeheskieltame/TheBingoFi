"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";

/** Draft, call, line - the three steps the copy beside this board describes. */
const STEP_COUNT = 3;
const DRAFT = 0;
const CALL = 1;
const LINE = 2;

/** How long one step holds before the board moves on. */
const STEP_MS = 2400;

/** The two cells the draft step is shown placing, and the number it calls. */
const DRAFT_PAIR: readonly number[] = [6, 18];
const CALLED_CELL = 12;
/** The winning step completes the top row - the bar in `.step-line` covers it. */
const LINE_CELLS: readonly number[] = [0, 1, 2, 3, 4];

/** The hydration flag - the same server/client snapshot pair HeroStage uses. */
const neverChanges = () => () => {};
const isHydrated = () => true;
const isNotHydrated = () => false;

export interface StepBoardProps {
  /** 25 numbers, row-major - the same demo board the hero deals. */
  readonly numbers: readonly number[];
}

/**
 * A small 5x5 board that plays the three how-to-play steps on a loop: the
 * draft placing two cells, one number being called, and the top row closing
 * into a line. It is the illustration, not the explanation - the numbered copy
 * beside it carries every word - so the whole thing is `aria-hidden` and the
 * pips underneath are the only tie back to the list.
 *
 * The loop only runs while the board is on screen (`IntersectionObserver`) and
 * not at all under `prefers-reduced-motion: reduce`, where the board holds its
 * last frame: the completed line.
 */
export function StepBoard({ numbers }: StepBoardProps) {
  const prefersReducedMotion = useReducedMotion();
  const hydrated = useSyncExternalStore(neverChanges, isHydrated, isNotHydrated);
  const [step, setStep] = useState(DRAFT);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const element = ref.current;
    if (!element) return;

    let timer: ReturnType<typeof setInterval> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        timer ??= setInterval(() => setStep((current) => (current + 1) % STEP_COUNT), STEP_MS);
      } else if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      if (timer) clearInterval(timer);
    };
  }, [prefersReducedMotion]);

  // The server renders the draft frame; the reduced-motion final frame only
  // replaces it after hydration, so the first client render matches the HTML.
  const shown = hydrated && prefersReducedMotion ? LINE : step;

  return (
    <div ref={ref} aria-hidden>
      <div className="step-board relative grid grid-cols-5">
        {shown === LINE && <span className="step-line rounded-lg bg-lantern/15 ring-1 ring-lantern/45" />}
        {numbers.map((number, index) => {
          const marked = (shown === CALL && index === CALLED_CELL) || (shown === LINE && isLineCell(index));
          const placing = shown === DRAFT && DRAFT_PAIR.includes(index);
          return (
            <span
              key={index}
              className={`relative flex aspect-square items-center justify-center rounded-md font-display text-[0.625rem] font-bold tabular-nums transition-colors duration-500 ${
                marked ? "bg-frost text-glacier-ink" : "bg-white/6 text-ice"
              } ${placing ? "ring-2 ring-glacier" : "ring-1 ring-white/10"} ${
                shown === CALL && index === CALLED_CELL ? "ring-2 ring-lantern" : ""
              }`}
            >
              {number}
            </span>
          );
        })}
      </div>

      <div className="mt-5 flex items-center justify-center gap-2">
        {Array.from({ length: STEP_COUNT }, (_, index) => (
          <span
            key={index}
            className={`flex size-5 items-center justify-center rounded-full font-display text-[0.625rem] font-bold transition-colors duration-500 ${
              index === shown ? "bg-frost text-glacier-ink" : "bg-white/10 text-ice"
            }`}
          >
            {index + 1}
          </span>
        ))}
      </div>
    </div>
  );
}

function isLineCell(index: number): boolean {
  return index === CALLED_CELL || LINE_CELLS.includes(index);
}
