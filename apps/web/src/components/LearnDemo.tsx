"use client";

import { useEffect, useState } from "react";
import { LuRotateCcw } from "react-icons/lu";

import BingoLetters from "@/components/BingoLetters";
import Tile3D from "@/components/match/Tile3D";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { DEMO_BOARDS, demoFrames, type DemoSide } from "@/lib/learnDemo";

/** One call per beat, then a pause on the BINGO before the match replays. */
const STEP_MS = 1100;
const END_PAUSE_MS = 3500;
/** The scripted match is fixed, so it is computed once. */
const frames = demoFrames();

/**
 * The /learn page's animated match (lib/learnDemo.ts): both boards side by
 * side, each call landing on BOTH of them, B-I-N-G-O lighting per board.
 * Reduced motion shows the finished match with a manual replay.
 */
export default function LearnDemo() {
  const t = strings[useLocale()].learn;
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // -1: nothing called yet.
  const [step, setStep] = useState(reduced ? frames.length - 1 : -1);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (reduced) return;
    let k = -1;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      k = k >= frames.length - 1 ? -1 : k + 1;
      setStep(k);
      timer = setTimeout(tick, k === frames.length - 1 ? END_PAUSE_MS : STEP_MS);
    };
    timer = setTimeout(tick, STEP_MS);
    return () => clearTimeout(timer);
  }, [reduced, run]);

  const frame = step >= 0 ? frames[step] : undefined;
  const called = new Set(frame?.called ?? []);
  const last = frame?.called.at(-1);
  const over = step === frames.length - 1;
  const winner: DemoSide | null = over && frame ? (frame.lines.you >= 5 ? "you" : "rival") : null;
  const name = (side: DemoSide) => (side === "you" ? t.you : t.rival);

  const caption = !frame
    ? t.ready
    : winner
      ? winner === "you"
        ? t.youWin
        : t.rivalWin
      : t.calls.replace("{name}", name(frame.caller)).replace("{n}", String(last));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-center gap-4">
        <span
          aria-hidden
          key={last ?? "none"}
          className="gold-coin animate-call-drop grid size-14 place-items-center rounded-full font-game text-2xl text-[#5a3409]"
        >
          {last ?? "?"}
        </span>
        <p
          aria-live="polite"
          className={`font-display text-base font-bold ${winner ? "text-gold-bright" : "text-cream"}`}
        >
          {caption}
        </p>
        <button
          type="button"
          onClick={() => {
            setStep(reduced ? frames.length - 1 : -1);
            setRun((n) => n + 1);
          }}
          className="flex items-center gap-1.5 rounded-full border border-gold/40 px-4 py-2 font-display text-xs font-bold text-gold-bright transition-colors hover:border-gold hover:bg-gold/10"
        >
          <LuRotateCcw aria-hidden className="size-3.5" />
          {t.replay}
        </button>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        {(["you", "rival"] as const).map((side) => (
          <div
            key={side}
            className={`space-y-3 rounded-2xl p-3 ring-1 transition-colors ${
              frame?.caller === side && !winner
                ? "bg-gold/5 ring-gold/50"
                : winner === side
                  ? "bg-gold/10 ring-gold"
                  : "bg-hall-deep/50 ring-white/5"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-cream">{name(side)}</span>
              <BingoLetters count={frame?.lines[side] ?? 0} compact />
            </div>
            <div
              aria-hidden
              className="mx-auto grid max-w-[16rem] grid-cols-5 gap-1 text-sm [transform-style:preserve-3d]"
            >
              {DEMO_BOARDS[side].map((number, index) => (
                <Tile3D
                  key={index}
                  number={number}
                  tone="idle"
                  marked={called.has(number)}
                  disabled
                  tabIndex={-1}
                  className={`text-sm! ${number === last ? "rounded-lg ring-2 ring-gold-bright" : ""}`}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
