"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

import { useHydrated } from "@/components/motion/useHydrated";
import { LINES, markedAfter, type DemoScript } from "@/lib/demoBoard";
import { lineBarStyle } from "@/lib/stageGeometry";

/** Draft, call, win - the three steps the copy beside this board describes. */
const STEP_COUNT = 3;
const DRAFT = 0;
const CALL = 1;
const WIN = 2;

/** How long one step holds before the board moves on. */
const STEP_MS = 2400;

/** Board indices 0-9 are rows and columns, 10 and 11 the two diagonals. */
const FIRST_DIAGONAL_LINE = 10;

/**
 * The two cells the draft step is shown swapping. Any pair reads as a swap;
 * these two are far enough apart to be seen as one gesture across the board.
 */
const DRAFT_PAIR: readonly number[] = [6, 18];

/**
 * How far into the scripted match the call step is. Five calls in, the demo
 * seed has marked five cells and completed no line yet (`demoBoard.ts` pins
 * the first line to call 6), so the frame shows a call in progress rather than
 * a half-finished win.
 */
const CALL_COUNT = 5;

export interface StepBoardProps {
  /** The same scripted match the hero deals, built on the server. */
  readonly script: DemoScript;
  /** The call count that completes the fifth line - the board's last frame. */
  readonly winAt: number;
}

interface Frame {
  readonly marked: readonly boolean[];
  /** Indices into `LINES` for the bars this frame draws. */
  readonly lines: readonly number[];
  /** The cell that daubs on this frame, or -1. */
  readonly daubed: number;
}

/**
 * A small 5x5 board that plays the three how-to-play steps on a loop: the
 * draft swapping two cells, one number being called, and the five completed
 * lines that end the match (CLAUDE.md, Core Rules - five lines is BINGO). It
 * is the illustration, not the explanation - the numbered copy beside it
 * carries every word - so the whole thing is `aria-hidden` and the pips
 * underneath are the only tie back to the list.
 *
 * The loop only runs while the board is on screen (`IntersectionObserver`) and
 * not at all under `prefers-reduced-motion: reduce`, where the board holds its
 * last frame: the won board.
 */
export function StepBoard({ script, winAt }: StepBoardProps) {
  const prefersReducedMotion = useReducedMotion();
  const hydrated = useHydrated();
  const [step, setStep] = useState(DRAFT);
  const ref = useRef<HTMLDivElement>(null);

  const frames = useMemo<readonly Frame[]>(() => buildFrames(script, winAt), [script, winAt]);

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
  const shown = hydrated && prefersReducedMotion ? WIN : step;
  const frame = frames[shown] ?? frames[DRAFT]!;

  return (
    <div ref={ref} aria-hidden>
      <div className="step-board relative grid grid-cols-5">
        {frame.lines.map((line) => (
          <div
            key={line}
            className={`pointer-events-none absolute bg-lantern/15 ring-1 ring-lantern/45 ${
              line < FIRST_DIAGONAL_LINE ? "rounded-lg" : "step-line-diagonal rounded-full"
            }`}
            style={lineBarStyle(line)}
          />
        ))}
        {script.board.map((number, index) => {
          const marked = frame.marked[index] === true;
          const daubed = index === frame.daubed;
          const swapping = shown === DRAFT && DRAFT_PAIR.includes(index);
          // Exactly one ring-colour utility per cell: Tailwind's emission
          // order can make a losing utility win when two share a property
          // (`--tw-ring-color`), so the branch must be exclusive rather than
          // additive.
          const ring = swapping
            ? "ring-2 ring-frost"
            : daubed
              ? "ring-2 ring-lantern"
              : marked
                ? "ring-1 ring-frost"
                : "ring-1 ring-white/12";
          return (
            <span
              key={index}
              className={`relative flex aspect-square items-center justify-center rounded-md font-display text-[0.8125rem] font-bold tabular-nums transition-colors duration-500 ${
                marked ? "bg-frost text-glacier-ink" : "bg-white/8 text-ice"
              } ${ring} ${daubed ? "animate-daub" : ""}`}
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

/**
 * The three frames, derived from the same pure script the hero plays. Nothing
 * here is hand-drawn: the win frame is the real board at the real winning call,
 * so the five bars it shows are five lines the demo actually completes.
 */
function buildFrames(script: DemoScript, winAt: number): readonly Frame[] {
  const empty = script.board.map(() => false);
  const called = markedAfter(script, CALL_COUNT);
  const won = markedAfter(script, winAt);
  const lastCall = script.calls[CALL_COUNT - 1];

  const frames: Frame[] = [];
  frames[DRAFT] = { marked: empty, lines: [], daubed: -1 };
  frames[CALL] = { marked: called, lines: [], daubed: lastCall === undefined ? -1 : script.board.indexOf(lastCall) };
  frames[WIN] = { marked: won, lines: completedLineIndices(won), daubed: -1 };
  return frames;
}

/** Which of the 12 lines are fully marked, in `LINES` order. */
function completedLineIndices(marked: readonly boolean[]): readonly number[] {
  return LINES.reduce<number[]>((found, line, index) => {
    if (line.every((cell) => marked[cell])) found.push(index);
    return found;
  }, []);
}
