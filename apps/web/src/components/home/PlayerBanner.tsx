"use client";

import type { ProgressionView } from "@thebingofi/protocol";
import { useLocale } from "@thebingofi/i18n/react";

import NicknameField from "@/components/NicknameField";
import { CardError } from "@/components/home/HomeCard";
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
 * Home's full-width identity banner: the greeting, the level ring + XP bar,
 * season points and the W/P record - all of it straight off GET /progression
 * (hooks/useProgression.ts), never a client-side guess.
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
  const percent = progression ? xpPercent(progression) : 0;

  return (
    <section className="rounded-3xl border border-white/10 bg-night-soft/70 p-4 backdrop-blur-md sm:p-6">
      <div className="flex flex-wrap items-center gap-4 sm:gap-6">
        {/* Level ring: the same xpIntoLevel/xpForNextLevel fraction the shell
            chip's bar uses (lib/playerChip.ts), drawn as a circle. */}
        <svg viewBox="0 0 72 72" aria-hidden className="size-16 shrink-0 -rotate-90 sm:size-20">
          <circle
            cx="36"
            cy="36"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            className="text-white/10"
            strokeWidth="6"
          />
          <circle
            cx="36"
            cy="36"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            className="text-glacier transition-[stroke-dashoffset] duration-700"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - percent / 100)}
          />
        </svg>

        {/* min-w keeps the greeting readable at phone widths: the stats below
            wrap onto their own line instead of squeezing it to nothing. */}
        <div className="min-w-[9rem] flex-1 space-y-1.5">
          <p className="font-display text-lg font-bold leading-tight text-frost sm:text-2xl">
            {trimmed ? t.home.greeting.replace("{name}", trimmed) : t.home.guestGreeting}
          </p>

          {progression ? (
            <>
              <p className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-ice/45">
                {t.shell.level.replace("{level}", String(progression.level))}
              </p>
              <div aria-hidden className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-glacier" style={{ width: `${percent}%` }} />
              </div>
              <p className="font-mono text-xs text-ice/55">
                {progression.xpIntoLevel}/{progression.xpForNextLevel} XP
              </p>
            </>
          ) : error ? (
            <CardError error={error} />
          ) : (
            // No level, no numbers, no bar - a shape only, until the server answers.
            <div aria-hidden className="h-1.5 w-full max-w-xs animate-pulse rounded-full bg-white/10" />
          )}
        </div>

        <dl className="flex shrink-0 gap-4 sm:gap-6">
          <div>
            <dt className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-ice/45">
              {t.home.seasonPoints}
            </dt>
            <dd className="font-display text-xl font-bold text-frost sm:text-2xl">
              {progression ? progression.seasonPoints : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-ice/45">
              {t.home.record}
            </dt>
            <dd className="font-display text-xl font-bold text-frost sm:text-2xl">
              {progression
                ? t.home.recordValue
                    .replace("{wins}", String(progression.wins))
                    .replace("{played}", String(progression.matchesPlayed))
                : "—"}
            </dd>
          </div>
        </dl>
      </div>

      {/* Every mode needs a nickname before a match can start, so a guest is
          asked for one here rather than at the door of the Play hub. */}
      {trimmed.length === 0 && (
        <div className="mt-4 max-w-sm">
          <NicknameField id="nickname-home" value={nickname} onChange={onNicknameChange} hint={t.home.nicknameHint} />
        </div>
      )}
    </section>
  );
}
