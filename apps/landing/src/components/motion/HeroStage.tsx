"use client";

import { useCallback, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";

import { StackedLetters } from "@/components/motion/StackedLetters";
import { completedLines, LINES, markedAfter, type DemoScript } from "@/lib/demoBoard";

/** Five completed lines is BINGO - and there are five letters to light. */
const LINES_TO_WIN = 5;

/**
 * The share of the wrapper's scroll span that plays the match. The remaining
 * ~8 % holds the winning frame, so the burst, the lit word and the Replay
 * button are actually seen before the next section scrolls in.
 */
const PLAY_FRACTION = 0.92;

/** Side-word travel: word i starts (60 + i*40) px off-axis and slides home. */
const SIDE_WORD_BASE = 60;
const SIDE_WORD_STEP = 40;

/** Scroll-linked spring - the plan's motion vocabulary, used verbatim. */
const SPRING = { stiffness: 120, damping: 20 } as const;

/** The halo a completed line draws around its cells. */
const LINE_BLEED = "0.375rem";

/**
 * Two external stores read through `useSyncExternalStore`, which is the one
 * hook with a separate server snapshot: both start at the server's answer, so
 * React's hydration render matches the HTML exactly, and both settle on the
 * real answer immediately afterwards - no `useEffect` + `setState` cascade.
 */
const neverChanges = () => () => {};
const isHydrated = () => true;
const isNotHydrated = () => false;

/** Above this width the side words travel further before they settle. */
const WIDE_VIEWPORT = "(min-width: 1024px)";

const subscribeToWidth = (onChange: () => void) => {
  const query = window.matchMedia(WIDE_VIEWPORT);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const isWideViewport = () => window.matchMedia(WIDE_VIEWPORT).matches;

/** Side-word travel multiplier: a shove on a laptop, a nudge on a phone. */
const TRAVEL_WIDE = 1.15;
const TRAVEL_NARROW = 0.7;

export interface HeroStageLabels {
  readonly eyebrowScroll: string;
  readonly tickerIdle: string;
  readonly tickerCall: string;
  readonly status: string;
  readonly bingo: string;
  readonly replay: string;
  readonly reducedMotionNote: string;
}

export interface HeroStageProps {
  /** The scripted match, built once on the server from the pinned demo seed. */
  readonly script: DemoScript;
  /** The call count that completes the fifth line - the stage's last turn. */
  readonly winAt: number;
  readonly labels: HeroStageLabels;
  /** Four glossary words each, sliding in from the left and right gutters. */
  readonly sideWordsLeft: readonly string[];
  readonly sideWordsRight: readonly string[];
  /** Server-rendered marketing copy: eyebrow, `<h1>`, subheadline, CTAs, facts. */
  readonly children: ReactNode;
}

/**
 * The landing's signature: the visitor plays a scripted match by scrolling.
 * The wrapper is two-and-a-bit screens tall and its only child is pinned to
 * the viewport, so the page's scroll position drives one variable - the turn
 * number - and everything else is derived from it: which cells are daubed,
 * which lines are finished, how many B-I-N-G-O letters are lit.
 *
 * Everything that carries meaning is server-rendered: the strings arrive as
 * props (never the locale store) and the marketing copy is `children`, so the
 * `<h1>` and the Launch App CTA exist in the HTML with or without this island.
 * Without JS the stage shows turn 0; with `prefers-reduced-motion` it shows
 * the finished board and stops binding to the scroll altogether.
 */
export function HeroStage({ script, winAt, labels, sideWordsLeft, sideWordsRight, children }: HeroStageProps) {
  const prefersReducedMotion = useReducedMotion();
  // The server renders turn 0. The reduced-motion final frame only replaces it
  // after hydration, so React's first client render still matches the HTML.
  const hydrated = useSyncExternalStore(neverChanges, isHydrated, isNotHydrated);
  const finalFrame = hydrated && prefersReducedMotion === true;

  const stageRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: stageRef, offset: ["start start", "end end"] });
  const smoothProgress = useSpring(scrollYProgress, SPRING);

  // The board is discrete (a turn is a turn), so it lives in React state and
  // only re-renders when the turn actually changes; the side words stay on the
  // continuous spring above and never re-render at all.
  const [turn, setTurn] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (progress) => {
    const played = Math.min(1, Math.max(0, progress) / PLAY_FRACTION);
    setTurn(Math.round(played * winAt));
  });

  // `useTransform` captures the travel multiplier in a closure it only re-runs
  // when the scroll moves, so the columns below are keyed on the multiplier -
  // it takes one of two values, so a resize past the breakpoint remounts eight
  // spans once and nothing else.
  const travel = useSyncExternalStore(subscribeToWidth, isWideViewport, isNotHydrated) ? TRAVEL_WIDE : TRAVEL_NARROW;

  const shownTurn = finalFrame ? winAt : turn;
  const marked = markedAfter(script, shownTurn);
  const lines = Math.min(completedLines(marked), LINES_TO_WIN);
  const won = shownTurn >= winAt;
  const calledNumber = shownTurn > 0 ? script.calls[shownTurn - 1] : undefined;
  // The cell that daubs on this turn - the only one that pops. Suppressed on
  // the reduced-motion frame, which is a still life, not a moment.
  const daubedCell = calledNumber === undefined || finalFrame ? -1 : script.board.indexOf(calledNumber);
  const finishedLines = LINES.reduce<number[]>(
    (found, line, index) => (line.every((cell) => marked[cell]) ? [...found, index] : found),
    [],
  );

  const status = labels.status.replace("{lines}", String(lines)).replace("{called}", String(shownTurn));
  const ticker = won
    ? labels.bingo
    : shownTurn === 0
      ? labels.tickerIdle
      : labels.tickerCall.replace("{n}", String(shownTurn)).replace("{value}", String(calledNumber));

  const replay = useCallback(() => {
    stageRef.current?.scrollIntoView({ block: "start", behavior: prefersReducedMotion ? "auto" : "smooth" });
  }, [prefersReducedMotion]);

  return (
    // `-mt-15` slides the stage under the sticky header (60 px: `py-3` plus a
    // 36 px control row) so the pinned viewport is a full screen tall from the
    // very first frame; the playfield pads the same amount back in.
    <div ref={stageRef} className={`relative -mt-15 ${finalFrame ? "h-auto" : "h-[200vh] md:h-[240vh]"}`}>
      <div className="sticky top-0 flex h-screen flex-col overflow-hidden">
        {/* The playfield. Paint order is DOM order: the side words sit behind
            the column, which stacks sign, readout, board and prompt. */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pt-15">
          <SideWordColumn
            key={`left-${travel}`}
            words={sideWordsLeft}
            direction={-1}
            progress={smoothProgress}
            travel={travel}
            frozen={finalFrame}
          />
          <SideWordColumn
            key={`right-${travel}`}
            words={sideWordsRight}
            direction={1}
            progress={smoothProgress}
            travel={travel}
            frozen={finalFrame}
          />

          <div className="stage-column relative flex w-full flex-col items-center">
            {/* The sign, the readout and the board are stacked in flow rather
                than layered: every letter stays legible at every width, which
                is the whole point of lighting one per completed line. */}
            <StackedLetters
              lit={lines}
              className="stage-sign pointer-events-none w-screen shrink-0 pb-[calc(var(--stack-step)*3)]"
            />

            {/* The call readout - a solid pill, so it reads over the vignette. */}
            <p
              aria-hidden
              className={`relative z-20 mt-3 rounded-full px-4 py-1.5 font-mono text-xs tabular-nums ring-1 transition-colors sm:mt-4 sm:text-sm ${
                won ? "bg-lantern/15 font-semibold text-lantern ring-lantern/40" : "bg-night/85 text-ice ring-white/10"
              }`}
            >
              {ticker}
            </p>

            <div className="stage-board-frame relative mt-3 sm:mt-4">
              {/* A pool of night under the board: it lifts the grid off the
                  background art and fogs the base of the sign above it. */}
              <div className="pointer-events-none absolute -inset-[20%] rounded-full bg-[radial-gradient(closest-side,rgba(7,12,20,0.97),rgba(7,12,20,0.78)_45%,transparent)]" />
              {won && !finalFrame && (
                <div className="animate-burst pointer-events-none absolute -inset-[6%] rounded-[2.5rem] ring-4 ring-lantern" />
              )}

              <div role="img" aria-label={status} className="stage-board relative grid grid-cols-5">
                {finishedLines.map((line) => (
                  <div
                    key={line}
                    className={`pointer-events-none absolute bg-lantern/25 ring-1 ring-lantern/40 ${
                      line < 10 ? "rounded-2xl" : "stage-line-diagonal rounded-full"
                    }`}
                    style={lineBarStyle(line)}
                  />
                ))}
                {marked.map((isMarked, index) => (
                  <span
                    key={index}
                    className={`relative flex aspect-square items-center justify-center rounded-xl font-display font-bold tabular-nums ${
                      isMarked
                        ? "bg-frost text-glacier-ink shadow-lg shadow-frost/20 ring-1 ring-frost"
                        : "bg-white/6 text-ice/70 ring-1 ring-white/10"
                    } ${index === daubedCell ? "animate-daub ring-2 ring-lantern" : ""}`}
                  >
                    {script.board[index]}
                  </span>
                ))}
              </div>
            </div>

            {/* One slot, three states: the instruction while the match runs,
                Replay once it is won, the note when the stage never moves. */}
            <div className="relative mt-3 flex min-h-9 items-center justify-center px-4 text-center sm:mt-4">
              {finalFrame ? (
                <p className="max-w-md text-xs text-ice/80 sm:text-sm">{labels.reducedMotionNote}</p>
              ) : won ? (
                <button
                  type="button"
                  onClick={replay}
                  className="rounded-full bg-lantern px-5 py-2 font-display text-sm font-bold text-glacier-ink transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lantern focus-visible:ring-offset-2 focus-visible:ring-offset-night"
                >
                  {labels.replay}
                </button>
              ) : (
                <p className="font-display text-[11px] font-semibold uppercase tracking-[0.22em] text-ice/70 sm:text-xs">
                  {labels.eyebrowScroll}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* The marketing copy, pinned: the `<h1>` and the Launch App CTA are
            on screen at every scroll position of the stage. */}
        <div className="relative z-30 shrink-0 px-3 pb-3 sm:px-6 sm:pb-5">
          <div className="glass mx-auto max-w-4xl px-4 py-4 text-center sm:px-8 sm:py-5">{children}</div>
        </div>
      </div>

      {/* The board's state in words, once per turn - not per cell. */}
      <p aria-live="polite" className="sr-only">
        {status}
      </p>
    </div>
  );
}

/**
 * Geometry for the bar drawn behind a finished line. `--cell` and `--cell-gap`
 * come from `.stage-board` (globals.css), so the bars track the board at any
 * size. LINES' order is fixed by src/lib/demoBoard.ts: 0-4 rows, 5-9 columns,
 * 10 the main diagonal, 11 the anti diagonal.
 */
function lineBarStyle(line: number): CSSProperties {
  const track = "calc(var(--cell) + var(--cell-gap))";
  if (line < 5) {
    return {
      top: `calc(${line} * ${track} - ${LINE_BLEED})`,
      left: `calc(-1 * ${LINE_BLEED})`,
      width: `calc(100% + 2 * ${LINE_BLEED})`,
      height: `calc(var(--cell) + 2 * ${LINE_BLEED})`,
    };
  }
  if (line < 10) {
    return {
      left: `calc(${line - 5} * ${track} - ${LINE_BLEED})`,
      top: `calc(-1 * ${LINE_BLEED})`,
      height: `calc(100% + 2 * ${LINE_BLEED})`,
      width: `calc(var(--cell) + 2 * ${LINE_BLEED})`,
    };
  }
  // A capsule laid corner to corner; `.stage-line-diagonal` gives it the length.
  return { left: "50%", top: "50%", transform: `translate(-50%, -50%) rotate(${line === 10 ? 45 : -45}deg)` };
}

interface SideWordColumnProps {
  readonly words: readonly string[];
  /** -1 for the left gutter (it enters from the left), +1 for the right. */
  readonly direction: -1 | 1;
  readonly progress: MotionValue<number>;
  readonly travel: number;
  readonly frozen: boolean;
}

/** A gutter of glossary words that converge on the board as the match plays. */
function SideWordColumn({ words, direction, progress, travel, frozen }: SideWordColumnProps) {
  return (
    <ul
      aria-hidden
      className={`pointer-events-none absolute inset-y-0 hidden select-none flex-col justify-center gap-[3vh] sm:flex ${
        direction === -1 ? "left-0 items-start pl-3" : "right-0 items-end pr-3"
      }`}
    >
      {words.map((word, index) => (
        <SideWord
          key={word}
          word={word}
          index={index}
          direction={direction}
          progress={progress}
          travel={travel}
          frozen={frozen}
        />
      ))}
    </ul>
  );
}

interface SideWordProps extends Omit<SideWordColumnProps, "words"> {
  readonly word: string;
  readonly index: number;
}

function SideWord({ word, index, direction, progress, travel, frozen }: SideWordProps) {
  const offset = direction * (SIDE_WORD_BASE + index * SIDE_WORD_STEP) * travel;
  const x = useTransform(progress, (value) => offset * (1 - value));
  const opacity = useTransform(progress, (value) => 0.35 + 0.65 * value);
  const className =
    "whitespace-nowrap font-sans font-semibold uppercase leading-none tracking-[0.04em] text-frost/70 [font-size:clamp(1.4rem,5vw,6rem)]";

  if (frozen) return <li className={className}>{word}</li>;
  return (
    <motion.li className={className} style={{ x, opacity }}>
      {word}
    </motion.li>
  );
}
