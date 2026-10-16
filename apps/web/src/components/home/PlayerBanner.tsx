"use client";

import { useState } from "react";
import type { ProgressionView } from "@thebingofi/protocol";
import { useLocale } from "@thebingofi/i18n/react";

import NicknameField from "@/components/NicknameField";
import GoldCoin from "@/components/home/GoldCoin";
import { CardError } from "@/components/home/HomeCard";
import GiltFrame from "@/components/ornament/GiltFrame";
import GiltRing from "@/components/ornament/GiltRing";
import { strings } from "@/i18n";
import type { UiError } from "@/i18n/errors";
import { xpPercent } from "@/lib/playerChip";

export interface PlayerBannerProps {
  /** GET /progression, or null while a known account's fetch is still in flight. */
  readonly progression: ProgressionView | null;
  readonly error: UiError | null;
  /** The stored nickname; empty means a guest who has not picked one yet. */
  readonly nickname: string;
  readonly onNicknameChange: (value: string) => void;
}

/** Level ring geometry - one dash of circumference, offset by how much of the level is left. */
const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * The jewelled frame around the level ring (spec 2026-09-04 §4's "GiltRing
 * avatar"): the banner's disc is its LEVEL medallion, so that is what wears
 * the ring. One fixed diameter rather than the old `size-16`/`sm:size-20`
 * step, because `GiltRing` sizes in px (the vector stays crisp either way);
 * 80px matches the `sm:` size it used to take and puts the progress ring
 * itself at 78% = 62px inside the band.
 */
const MEDALLION_SIZE = 80;

/**
 * Home's full-width identity banner: the level ring + XP bar, season points
 * and the W/P record - all of it straight off GET /progression
 * (hooks/useProgression.ts), never a client-side guess. The greeting that
 * used to open this banner is now the page's own display row, above it
 * (app/page.tsx + lib/greeting.ts), so the banner is purely the numbers.
 *
 * Honesty (CLAUDE.md - the server is authoritative): while a known account's
 * progression is still loading there is no level, no XP figure and an empty
 * ring; a guest who has never handshaken an accountId gets the genuinely
 * zeroed level-1 view the hook builds from the engine's own curve. A guest
 * without a nickname is prompted for one right here, since every mode needs
 * it before a match can start.
 */
export default function PlayerBanner({ progression, error, nickname, onNicknameChange }: PlayerBannerProps) {
  const locale = useLocale();
  const t = strings[locale];
  const trimmed = nickname.trim();
  // The field stays up while it has focus: hiding it on the first keystroke ate the rest of the name.
  const [editing, setEditing] = useState(false);
  const percent = progression ? xpPercent(progression) : 0;

  return (
    <section className="game-card rise-in p-4 sm:p-5">
      <GiltFrame className="rounded-3xl" />
      <div className="relative flex flex-wrap items-center gap-4 sm:gap-5 xl:flex-nowrap">
        {/* The level emblem: the jewelled ring, its XP arc, and the level in the game face. */}
        <GiltRing size={MEDALLION_SIZE}>
          <span className="relative grid size-full place-items-center rounded-full bg-[radial-gradient(circle_at_50%_30%,#22307a,#0b1036)]">
            <svg viewBox="0 0 72 72" aria-hidden className="absolute inset-0 size-full -rotate-90">
              <circle cx="36" cy="36" r={RING_RADIUS} fill="none" stroke="#0a0f2e" strokeWidth="5" />
              <circle
                cx="36"
                cy="36"
                r={RING_RADIUS}
                fill="none"
                stroke="#ffc947"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE * (1 - percent / 100)}
                className="transition-[stroke-dashoffset] duration-700"
              />
            </svg>
            <span className="relative flex flex-col items-center leading-none">
              <span className="font-game text-[10px] uppercase tracking-[0.15em] text-[#ffe9a3]">LV</span>
              <span className="title-game text-3xl">{progression ? progression.level : "–"}</span>
            </span>
          </span>
        </GiltRing>

        <div className="min-w-[7rem] flex-1 space-y-2">
          {progression ? (
            <>
              <div
                aria-hidden
                className="h-3.5 w-full overflow-hidden rounded-full bg-[#0a0f2e] ring-1 ring-[#ffd66b]/30"
              >
                <div className="bar-game bar-grow h-full rounded-full" style={{ width: `${percent}%` }} />
              </div>
              <p className="font-display text-sm font-bold text-cream">
                {progression.xpIntoLevel}/{progression.xpForNextLevel} XP
              </p>
            </>
          ) : error ? (
            <CardError error={error} />
          ) : (
            <div aria-hidden className="h-3.5 w-full animate-pulse rounded-full bg-[#141c48]" />
          )}
        </div>

        <span aria-hidden className="hidden h-12 w-px bg-[#ffd66b]/30 xl:block" />

        <dl className="flex shrink-0 gap-4">
          <div>
            <dt className="font-game text-[11px] uppercase tracking-[0.1em] text-[#ffd66b]">{t.home.seasonPoints}</dt>
            <dd className="flex items-center gap-1.5 font-game text-2xl text-cream">
              <GoldCoin className="size-6" />
              {progression ? progression.seasonPoints : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-game text-[11px] uppercase tracking-[0.1em] text-[#ffd66b]">{t.home.record}</dt>
            <dd className="font-game text-2xl text-cream">
              {progression
                ? t.home.recordValue
                    .replace("{wins}", String(progression.wins))
                    .replace("{played}", String(progression.matchesPlayed))
                : "—"}
            </dd>
          </div>
        </dl>
      </div>

      {/* A player with no nickname is asked for one here rather than at the door of the Play hub. */}
      {(trimmed.length === 0 || editing) && (
        <div className="relative mt-4 max-w-sm" onFocus={() => setEditing(true)} onBlur={() => setEditing(false)}>
          <NicknameField id="nickname-home" value={nickname} onChange={onNicknameChange} hint={t.home.nicknameHint} />
        </div>
      )}
    </section>
  );
}
