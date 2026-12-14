"use client";

import { LuDoorOpen, LuVolume2, LuVolumeX } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

/** The /play/match title row: the sound toggle and, in draft or a live match, Leave. */
export default function MatchHeader({
  muted,
  onToggleMute,
  canLeaveMatch,
  onLeave,
}: {
  readonly muted: boolean;
  readonly onToggleMute: () => void;
  readonly canLeaveMatch: boolean;
  /** Opens the Leave confirm; leaving itself happens there. */
  readonly onLeave: () => void;
}) {
  const locale = useLocale();
  const t = strings[locale].play;

  return (
    <div className="flex items-center justify-center gap-3">
      <h1 className="text-center font-regal text-2xl font-bold uppercase tracking-[0.08em] text-gilt">{t.title}</h1>
      {/*
       * Sound is on by default and only this button turns it off (reduced
       * motion deliberately does not - motion and audio are separate
       * choices). `aria-pressed` carries the state, and the preference is
       * persisted by lib/sfx.ts.
       *
       * M5 (Task 2 review round 1): no `aria-label` here on purpose - an
       * override would replace the accessible name outright, and
       * `sound.aria` ("Toggle sound") does not contain the visible label
       * text (WCAG 2.5.3 Label in Name). The two spans below are mutually
       * exclusive by breakpoint (`sm:inline` / `sm:hidden`), so exactly one
       * is ever in the accessibility tree and it always matches what's on
       * screen, visible or not.
       */}
      <button
        type="button"
        aria-pressed={!muted}
        onClick={onToggleMute}
        className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-night/50 px-3 py-1.5 font-display text-xs font-semibold text-ice/70 transition-colors hover:bg-white/10 hover:text-frost focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frost"
      >
        {muted ? <LuVolumeX aria-hidden className="size-4" /> : <LuVolume2 aria-hidden className="size-4" />}
        <span className="hidden sm:inline">{muted ? strings[locale].sound.off : strings[locale].sound.on}</span>
        <span className="sr-only sm:hidden">{muted ? strings[locale].sound.off : strings[locale].sound.on}</span>
      </button>
      {canLeaveMatch && (
        // Same label-in-name rule as the sound button above: no aria-label, one visible span per breakpoint.
        <button
          type="button"
          onClick={onLeave}
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-night/50 px-3 py-1.5 font-display text-xs font-semibold text-ice/70 transition-colors hover:border-red-400/50 hover:bg-red-950/40 hover:text-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frost"
        >
          <LuDoorOpen aria-hidden className="size-4" />
          <span className="hidden sm:inline">{t.leaveMatch}</span>
          <span className="sr-only sm:hidden">{t.leaveMatch}</span>
        </button>
      )}
    </div>
  );
}
