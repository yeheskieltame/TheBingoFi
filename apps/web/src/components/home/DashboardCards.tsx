"use client";

import Image from "next/image";
import Link from "next/link";
import { LuFlame } from "react-icons/lu";

import { pickText } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillMetadataResponse } from "@thebingofi/protocol";

import HomeCard, { CardError, CardSkeleton } from "@/components/home/HomeCard";
import SkillMedia from "@/components/SkillMedia";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import { strings } from "@/i18n";
import type { UiError } from "@/i18n/errors";
import type { DailyLeaderboardEntry, DailyToday, QuestDef, QuestProgress } from "@/lib/api";
import { dailyStreakStatus, homeCardState, questSnapshot, type DailyPlayRecord } from "@/lib/homeDashboard";

/**
 * The five cards of the Home dashboard, all dumb: app/page.tsx owns every
 * hook and hands each card its OWN slice plus its OWN error, so a failed
 * fetch shows a compact error inside that one card and leaves its siblings
 * rendering (lib/homeDashboard.ts's `homeCardState`).
 *
 * Card language matches the /play hub - night-soft panels, frost borders,
 * `font-display` headings, 10px tracked uppercase micro-labels - so the
 * launcher reads as one product.
 */

/** The PLAY card reuses the Quick Match mode art; the hub is where a mode is actually picked. */
const PLAY_ART = "/images/card/vs-player.webp";
/** How many leaderboard rows fit a dashboard peek; the full board lives on /daily. */
const LEADERBOARD_PEEK = 5;
/** How many owned skills the row shows before it would start scrolling. */
const SKILLS_PEEK = 4;
/** Stands in for a skill whose GET /metadata/:id.json art is missing (the same webp /market's spotlight falls back to). */
const SKILL_ART_FALLBACK = "/images/card/card-marketplace.webp";

/**
 * The dominant card: one tap into the Play hub. Deliberately the only card
 * that is a full-bleed art panel rather than a framed peek - it is the one
 * thing the dashboard exists to point at.
 */
export function PlayHeroCard({ className = "" }: { readonly className?: string }) {
  const locale = useLocale();
  const t = strings[locale].home;

  return (
    <Link
      href="/play"
      className={`group relative flex min-h-52 items-end overflow-hidden rounded-3xl border border-white/10 transition-all hover:-translate-y-0.5 hover:border-frost/40 sm:min-h-64 ${className}`}
    >
      <Image
        src={PLAY_ART}
        alt=""
        fill
        priority
        sizes="(max-width: 1024px) 100vw, 640px"
        className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
      />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-night via-night/70 to-night/10" />

      <div className="relative p-5 sm:p-6">
        <p className="font-display text-4xl font-bold uppercase leading-none tracking-tight text-frost sm:text-6xl">
          PLAY
        </p>
        <p className="mt-1.5 font-display text-sm text-ice/70 sm:text-base">{t.playCta}</p>
      </div>
    </Link>
  );
}

export interface DailyCardProps {
  /** GET /daily/today, or null while it is in flight. */
  readonly today: DailyToday | null;
  readonly error: UiError | null;
  /** This browser's streak record (lib/storage.ts), or null if it never played one. */
  readonly record: DailyPlayRecord | null;
  readonly className?: string;
}

/** Today's challenge number and whether this browser has already played it. */
export function DailyCard({ today, error, record, className }: DailyCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(today, error);
  const status = today ? dailyStreakStatus(record, today.date) : null;

  return (
    <HomeCard href="/daily" label={t.home.daily} className={className}>
      {state === "loading" && <CardSkeleton rows={2} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && today && (
        <div className="space-y-2">
          <p className="font-display text-3xl font-bold leading-none text-frost">#{today.number}</p>
          <p className="font-mono text-xs text-ice/45">{today.date}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 font-display text-xs font-bold ${
                status?.playedToday ? "bg-emerald-400/15 text-emerald-300" : "bg-white/8 text-ice/70"
              }`}
            >
              {status?.playedToday ? t.home.dailyDone : t.home.dailyTodo}
            </span>
            {status !== null && status.streak > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-amber-200/90">
                <LuFlame aria-hidden className="size-3.5" />
                {t.home.dailyStreak.replace("{n}", String(status.streak))}
              </span>
            )}
          </div>
        </div>
      )}
    </HomeCard>
  );
}

export interface QuestSnapshotCardProps {
  /** GET /quests, or null while it is in flight. */
  readonly quests: readonly QuestDef[] | null;
  /** GET /quests/progress/:accountId - null is normal for a guest, not an error. */
  readonly progress: readonly QuestProgress[] | null;
  readonly error: UiError | null;
  readonly className?: string;
}

/** The three quests closest to completion, with mini progress bars. */
export function QuestSnapshotCard({ quests, progress, error, className }: QuestSnapshotCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(quests, error);
  const entries = questSnapshot(quests, progress);

  return (
    <HomeCard href="/quests" label={t.home.quests} className={className}>
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && entries.length === 0 && <p className="text-xs text-ice/45">{t.home.questsEmpty}</p>}
      {state === "ready" && entries.length > 0 && (
        <ul className="space-y-2.5">
          {entries.map((entry) => (
            <li key={entry.quest.id} className="space-y-1">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-sm text-frost/85">
                  {pickText(entry.quest.title, locale)}
                </span>
                <span className="shrink-0 font-mono text-xs text-ice/55">
                  {entry.count}/{entry.target}
                </span>
              </div>
              <div aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-white/8">
                <div className="h-full rounded-full bg-glacier" style={{ width: `${entry.percent}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </HomeCard>
  );
}

export interface OwnedSkillsCardProps {
  readonly walletConnected: boolean;
  /** The on-chain catalog, or null while it is in flight (never fetched at all for a guest). */
  readonly catalog: readonly SkillCatalogEntry[] | null;
  /** skillId -> balance from SkillCollection.balanceOfBatch. */
  readonly balances: ReadonlyMap<number, bigint>;
  /** skillId -> GET /metadata/:id.json, the real per-skill art (hooks/useSkillMetadata.ts). A missing entry is normal, not an error. */
  readonly metadata: ReadonlyMap<number, SkillMetadataResponse>;
  readonly error: UiError | null;
  readonly className?: string;
}

/** The skills this wallet owns; a guest gets the wallet nudge instead - guest play never needs one. */
export function OwnedSkillsCard({
  walletConnected,
  catalog,
  balances,
  metadata,
  error,
  className,
}: OwnedSkillsCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const state = homeCardState(catalog, error);
  const owned = (catalog ?? []).filter((entry) => (balances.get(entry.skillId) ?? 0n) > 0n).slice(0, SKILLS_PEEK);

  return (
    <HomeCard href="/market" label={t.home.skills} className={className}>
      {!walletConnected && <p className="text-xs text-ice/45">{t.home.linkWalletNudge}</p>}
      {walletConnected && state === "loading" && <CardSkeleton rows={2} />}
      {walletConnected && state === "error" && error && <CardError error={error} />}
      {walletConnected && state === "ready" && owned.length === 0 && (
        <p className="text-xs text-ice/45">{t.home.skillsEmpty}</p>
      )}
      {walletConnected && state === "ready" && owned.length > 0 && (
        <ul className="grid grid-cols-4 gap-2">
          {owned.map((entry) => {
            const name = effectNames[entry.effectType] ?? entry.effectType;
            const balance = balances.get(entry.skillId) ?? 0n;
            // Real artwork where the server has it, the marketplace webp
            // where it does not - and SkillMedia still has its own initials
            // fallback for a URL that resolves to nothing (the placeholder
            // asset host is not live yet, see apps/server/API.md).
            const art = metadata.get(entry.skillId);
            return (
              <li
                key={entry.skillId}
                className="relative overflow-hidden rounded-xl border border-white/10 bg-night/60"
              >
                <SkillMedia
                  imageUrl={art?.image ?? SKILL_ART_FALLBACK}
                  animationUrl={art?.animation_url}
                  label={name}
                  className="h-16 w-full"
                />
                {balance > 1n && (
                  <span className="absolute right-1 top-1 rounded-full bg-night/85 px-1.5 font-display text-[0.65rem] font-bold text-frost ring-1 ring-white/15">
                    ×{balance.toString()}
                  </span>
                )}
                <p className="truncate px-1.5 py-1 text-center text-[0.65rem] text-ice/70">{name}</p>
              </li>
            );
          })}
        </ul>
      )}
    </HomeCard>
  );
}

export interface LeaderboardPeekCardProps {
  /** GET /daily/leaderboard, or null while it is in flight. */
  readonly entries: readonly DailyLeaderboardEntry[] | null;
  readonly error: UiError | null;
  readonly className?: string;
}

/** The daily leaderboard's top rows - the full board (podium + table) lives on /daily. */
export function LeaderboardPeekCard({ entries, error, className }: LeaderboardPeekCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(entries, error);
  const top = (entries ?? []).slice(0, LEADERBOARD_PEEK);

  return (
    <HomeCard href="/daily" label={t.home.leaderboard} className={className}>
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && top.length === 0 && <p className="text-xs text-ice/45">{t.daily.leaderboard.empty}</p>}
      {state === "ready" && top.length > 0 && (
        <ol className="space-y-1">
          {top.map((entry, index) => (
            <li key={`${index}-${entry.nickname}`} className="flex items-center gap-3 rounded-lg px-1 py-1 text-sm">
              <span className="w-4 shrink-0 font-display text-xs font-bold text-ice/40">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-frost/85">{entry.nickname}</span>
              <span className="shrink-0 font-display font-bold text-frost">{entry.score}</span>
            </li>
          ))}
        </ol>
      )}
    </HomeCard>
  );
}
