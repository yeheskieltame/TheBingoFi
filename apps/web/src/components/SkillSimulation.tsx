"use client";

import { useEffect, useState } from "react";
import { LuLightbulb, LuRotateCcw } from "react-icons/lu";
import { SkillArt } from "@thebingofi/ui";

import Tile3D from "@/components/match/Tile3D";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { SKILL_SIMS, type SimBoard } from "@/lib/skillSim";

const STEP_MS = 2600;
const END_PAUSE_MS = 3600;

function MiniBoard({
  board,
  label,
  dim,
}: {
  readonly board: SimBoard;
  readonly label: string;
  readonly dim?: boolean;
}) {
  return (
    <div className={`w-56 space-y-2 transition-opacity sm:w-60 ${dim ? "opacity-80" : ""}`}>
      <p className="text-center font-display text-xs font-bold text-cream-muted">{label}</p>
      <div aria-hidden className="grid w-full grid-cols-5 gap-1 [transform-style:preserve-3d]">
        {board.numbers.map((number, index) => {
          const focus = board.focus?.includes(index);
          const line = board.line?.includes(index);
          const ghost = board.ghost?.includes(index);
          const daubed = board.daubed?.includes(index);
          return (
            <div key={index} className="relative">
              <Tile3D
                number={number}
                tone="idle"
                marked={board.marked.includes(index)}
                disabled
                tabIndex={-1}
                className={`text-sm! ${line ? "rounded-lg shadow-[0_0_14px_rgb(243_205_115/0.85)]" : ""}`}
              />
              {focus && (
                <span className="pointer-events-none absolute -inset-0.5 animate-pulse rounded-lg ring-2 ring-gold-bright" />
              )}
              {daubed && (
                <span className="pointer-events-none absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-[#7a3cff] text-[0.6rem] text-white ring-1 ring-white/70">
                  ★
                </span>
              )}
              {ghost && (
                <span className="pointer-events-none absolute inset-0 grid place-items-center rounded-lg bg-[#2a0d14]/70 font-game text-lg text-[#ff8a8a] ring-2 ring-[#ff8a8a]/70">
                  ✕
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The codex page's "see it in a match" panel: a scripted mini-match for one
 * effect (lib/skillSim.ts) that plays on a loop - the situation, the card
 * being played, what changes on the board - plus when the skill pays off.
 * Step dots let a reader stop on any moment; reduced motion never autoplays.
 */
export default function SkillSimulation({ effectType }: { readonly effectType: string }) {
  const t = strings[useLocale()].market.codex.sim;
  const frames = SKILL_SIMS[effectType];
  const copy = t.entries[effectType];
  const skillNames: Record<string, string> = strings[useLocale()].play.skills.effectNames;
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(!reduced);

  useEffect(() => {
    if (!auto || !frames) return;
    const last = step === frames.length - 1;
    const timer = setTimeout(() => setStep(last ? 0 : step + 1), last ? END_PAUSE_MS : STEP_MS);
    return () => clearTimeout(timer);
  }, [auto, step, frames]);

  if (!frames || !copy) return null;
  const frame = frames[step]!;
  const played = frame.card === "played";

  return (
    <div className="relative space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5" role="tablist" aria-label={t.title}>
          {frames.map((_, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={index === step}
              aria-label={`${index + 1}`}
              onClick={() => {
                setAuto(false);
                setStep(index);
              }}
              className={`h-2 rounded-full transition-all ${index === step ? "w-6 bg-gold-bright" : "w-2 bg-cream-muted/40 hover:bg-cream-muted"}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setStep(0);
            setAuto(true);
          }}
          className="flex items-center gap-1.5 rounded-full border border-gold/40 px-3 py-1 font-display text-xs font-bold text-gold-bright transition-colors hover:border-gold hover:bg-gold/10"
        >
          <LuRotateCcw aria-hidden className="size-3.5" />
          {t.replay}
        </button>
      </div>

      <p aria-live="polite" className="min-h-[3rem] font-display text-base font-bold leading-snug text-cream">
        <span className="mr-2 font-game text-gold-bright">{step + 1}.</span>
        {copy[frame.caption]}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 font-display text-[0.7rem] font-bold uppercase tracking-wider text-cream-muted">
          {t.called}
        </span>
        {frame.called.map((n, index) => (
          <span
            key={n}
            className={`gold-coin grid size-7 place-items-center rounded-full font-game text-xs text-[#5a3409] ${
              index >= (frames[step - 1]?.called.length ?? frame.called.length) ? "animate-call-drop" : ""
            }`}
          >
            {n}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-6">
        <div className="flex flex-col items-center gap-2">
          <div
            className={`relative size-24 overflow-hidden rounded-xl ring-1 transition-all duration-500 ${
              played
                ? "-translate-y-2 scale-110 ring-gold-bright shadow-[0_0_28px_rgb(243_205_115/0.7)]"
                : "ring-gold/30 opacity-90"
            }`}
          >
            <SkillArt effectType={effectType} size={96} className="size-full object-cover" />
          </div>
          <span className="font-display text-xs font-bold text-gold-bright">
            {skillNames[effectType] ?? effectType}
          </span>
          <span className="font-display text-[0.65rem] font-bold uppercase tracking-wider text-cream-muted">
            {played ? t.played : t.yourCard}
          </span>
        </div>

        <MiniBoard board={frame.you} label={t.you} />

        {frame.rival && (
          <div className="relative">
            {frame.rivalCard && (
              <div className="absolute -top-3 right-0 z-10 flex items-center gap-1.5 rounded-full bg-[#2a0d14] px-2 py-0.5 ring-1 ring-[#ff8a8a]/60">
                <span className="size-5 overflow-hidden rounded">
                  <SkillArt effectType={frame.rivalCard} size={20} className="size-full object-cover" />
                </span>
                <span className="font-display text-[0.65rem] font-bold text-[#ffb4b4]">{t.rivalPlays}</span>
              </div>
            )}
            <MiniBoard board={frame.rival} label={t.rival} dim />
          </div>
        )}
      </div>

      <div className="flex gap-3 rounded-2xl bg-hall-deep px-4 py-3">
        <LuLightbulb aria-hidden className="mt-0.5 size-5 shrink-0 text-gold-bright" />
        <div>
          <h3 className="font-display text-xs font-bold uppercase tracking-wider text-gold">{t.whenTitle}</h3>
          <p className="mt-1 text-sm leading-relaxed text-cream">{copy.when}</p>
        </div>
      </div>
    </div>
  );
}
