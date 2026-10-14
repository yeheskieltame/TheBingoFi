"use client";

import { useEffect, useState } from "react";

import Tile3D from "@/components/match/Tile3D";
import Tilt3D from "@/components/Tilt3D";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

export interface DailyReplayProps {
  /** The board the challenge was played with, row-major. */
  readonly numbers: readonly number[];
  /** The cells of the complete lines at BINGO (calls off those lines are never revealed). */
  readonly marked: readonly boolean[];
  /** Calls it took to reach BINGO - the counter's end. */
  readonly calls: number;
  /** Replay the calls one by one (a result that just came in); false shows the finished board at once. */
  readonly animate: boolean;
  /** Fired when the last call has landed (immediately when not animating). */
  readonly onDone: () => void;
}

/** One call per beat: 25 calls at most is about three seconds. */
const STEP_MS = 120;

/**
 * Dumb: the Daily Challenge's "what just happened" - the player's own board
 * on the 3D tray, its winning lines' cells turning gold under a live call
 * counter, one call per beat. The server never reveals the day's call ORDER,
 * so the flips run in board order, spread over the calls; which cells end up
 * gold, and how many calls it took, are the real result.
 */
export default function DailyReplay({ numbers, marked, calls: total, animate, onDone }: DailyReplayProps) {
  const t = strings[useLocale()].daily;
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const play = animate && !reduced;
  const [step, setStep] = useState(play ? 0 : total);

  useEffect(() => {
    if (!play) {
      onDone();
      return;
    }
    let k = 0;
    const timer = setInterval(() => {
      k += 1;
      setStep(k);
      if (k >= total) {
        clearInterval(timer);
        onDone();
      }
    }, STEP_MS);
    return () => clearInterval(timer);
    // Runs once per result: `onDone` is the page's setter, `total` fixed for this result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The beat each marked cell flips on: board order, spread so the last lands on the last call.
  const count = marked.filter(Boolean).length;
  let order = 0;
  const flipAt = marked.map((m) => (m ? Math.ceil((++order * total) / count) : 0));

  return (
    <div className="flex flex-col items-center gap-3">
      <p aria-live="polite" className="font-game text-sm tracking-wide text-gold-bright">
        {step < total
          ? t.calling.replace("{k}", String(step)).replace("{n}", String(total))
          : t.bingoIn.replace("{n}", String(total))}
      </p>
      <div aria-hidden className="w-full max-w-[17rem] sm:max-w-[19rem]">
        <Tilt3D baseX={16} maxY={8} maxX={6} depth={10} radius="rounded-[1.3rem]">
          <div className="rounded-[1.3rem] bg-card p-2 shadow-[inset_0_1px_0_rgb(239_217_160/0.25),inset_0_0_0_1.5px_rgb(198_160_84/0.55),0_40px_60px_-30px_rgb(0_0_0/0.9)] [transform-style:preserve-3d]">
            <div className="grid grid-cols-5 gap-1 text-sm [transform-style:preserve-3d] sm:gap-1.5">
              {numbers.map((number, index) => (
                <Tile3D
                  key={index}
                  number={number}
                  tone="idle"
                  marked={flipAt[index]! > 0 && flipAt[index]! <= step}
                  disabled
                  tabIndex={-1}
                  className="text-sm!"
                />
              ))}
            </div>
          </div>
        </Tilt3D>
      </div>
    </div>
  );
}
