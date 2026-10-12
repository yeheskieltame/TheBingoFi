/**
 * The /learn page's scripted match: two fixed boards, turns alternating, each
 * caller picking the number that best builds THEIR OWN lines (the one tactic
 * the page teaches). Pure and deterministic, so the animation replays the
 * same game every time and the frames are testable.
 */
import { LINES, countCompletedLines } from "@thebingofi/engine";

export type DemoSide = "you" | "rival";

export interface DemoFrame {
  /** Every number called so far, in order (the last one is this frame's call). */
  readonly called: readonly number[];
  readonly caller: DemoSide;
  readonly lines: Readonly<Record<DemoSide, number>>;
}

/** Row-major boards. Yours is plain 1-25; the rival's is a fixed shuffle. */
export const DEMO_BOARDS: Readonly<Record<DemoSide, readonly number[]>> = {
  you: Array.from({ length: 25 }, (_, i) => i + 1),
  rival: [14, 3, 22, 9, 17, 6, 25, 11, 1, 20, 18, 8, 13, 24, 4, 2, 21, 5, 16, 10, 23, 12, 19, 7, 15],
};

const WIN_LINES = 5;

/** The uncalled number whose cell sits on the caller's most-marked lines; ties go to the smaller number. */
function bestCall(board: readonly number[], called: ReadonlySet<number>): number {
  let best = 0;
  let bestScore = -1;
  for (let index = 0; index < board.length; index++) {
    const number = board[index]!;
    if (called.has(number)) continue;
    let score = 0;
    for (const line of LINES) {
      if (!line.includes(index)) continue;
      score += line.filter((cell) => called.has(board[cell]!)).length;
    }
    if (score > bestScore || (score === bestScore && number < best)) {
      best = number;
      bestScore = score;
    }
  }
  return best;
}

/** Turn by turn until someone completes 5 lines (BINGO). */
export function demoFrames(): DemoFrame[] {
  const frames: DemoFrame[] = [];
  const called: number[] = [];
  const calledSet = new Set<number>();
  let caller: DemoSide = "you";
  while (called.length < 25) {
    const number = bestCall(DEMO_BOARDS[caller], calledSet);
    called.push(number);
    calledSet.add(number);
    const lines = {
      you: countCompletedLines([...DEMO_BOARDS.you], calledSet),
      rival: countCompletedLines([...DEMO_BOARDS.rival], calledSet),
    };
    frames.push({ called: [...called], caller, lines });
    if (lines.you >= WIN_LINES || lines.rival >= WIN_LINES) break;
    caller = caller === "you" ? "rival" : "you";
  }
  return frames;
}
