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
  const percent = progression ? xpPercent(progression) : 0;

  return (
    <section className="rounded-3xl bg-card p-4 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] sm:p-6">
      <div className="flex flex-wrap items-center gap-4 sm:gap-6">
        {/* Level ring: the same xpIntoLevel/xpForNextLevel fraction the shell
            chip's bar uses (lib/playerChip.ts), drawn as a circle. Butter for
            the ring, ember for the bar below it - spec 2026-09-04 §1 names
            butter as the level ring's accent and ember as the progress fill,
            which also keeps the bar identical to the shell chip's. */}
        <svg viewBox="0 0 72 72" aria-hidden className="size-16 shrink-0 -rotate-90 sm:size-20">
          <circle
            cx="36"
            cy="36"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            className="text-hall-deep"
            strokeWidth="6"
          />
          <circle
            cx="36"
            cy="36"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            className="text-butter transition-[stroke-dashoffset] duration-700"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - percent / 100)}
          />
        </svg>

        {/* min-w keeps the level line readable at phone widths: the stats
            below wrap onto their own line instead of squeezing it to
            nothing. */}
        <div className="min-w-[9rem] flex-1 space-y-1.5">
          {progression ? (
            <>
              <p className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-cream-muted">
                {t.shell.level.replace("{level}", String(progression.level))}
              </p>
              <div aria-hidden className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-hall-deep">
                <div className="h-full rounded-full bg-ember" style={{ width: `${percent}%` }} />
              </div>
              <p className="font-mono text-xs text-cream-muted">
                {progression.xpIntoLevel}/{progression.xpForNextLevel} XP
              </p>
            </>
          ) : error ? (
            <CardError error={error} />
          ) : (
            // No level, no numbers, no bar - a shape only, until the server answers.
            <div aria-hidden className="h-1.5 w-full max-w-xs animate-pulse rounded-full bg-card-raised/40" />
          )}
        </div>

        <dl className="flex shrink-0 gap-4 sm:gap-6">
          <div>
            <dt className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-cream-muted">
              {t.home.seasonPoints}
            </dt>
            <dd className="font-display text-xl font-bold text-cream sm:text-2xl">
              {progression ? progression.seasonPoints : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-cream-muted">
              {t.home.record}
            </dt>
            <dd className="font-display text-xl font-bold text-cream sm:text-2xl">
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
