"use client";

import Image from "next/image";
import Link from "next/link";
import { LuFlame } from "react-icons/lu";

import { pickText } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillMetadataResponse } from "@thebingofi/protocol";

import HomeCard, { CardError, CardSkeleton } from "@/components/home/HomeCard";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import SkillMedia from "@/components/SkillMedia";
import type { ResolvedDailyStreak } from "@/lib/dailyStreakSource";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import { strings } from "@/i18n";
import type { UiError } from "@/i18n/errors";
import type { DailyLeaderboardEntry, DailyToday, QuestDef, QuestProgress } from "@/lib/api";
import { homeCardState, questSnapshot } from "@/lib/homeDashboard";

/**
 * The five cards of the Home dashboard, all dumb: app/page.tsx owns every
 * hook and hands each card its OWN slice plus its OWN error, so a failed
 * fetch shows a compact error inside that one card and leaves its siblings
 * rendering (lib/homeDashboard.ts's `homeCardState`).
 *
 * Card language matches the /play hub - solid `bg-card` panels with no rest
 * border, `font-display` headings, 10px tracked uppercase micro-labels - so
 * the launcher reads as one product (spec 2026-09-04 §1).
 */

/** The key art: the mascot on the golden board, its left third left dark for the PLAY title. */
const PLAY_ART = "/images/keyart.webp";
/** The mascot cub, background cut out - fills the empty corner of a card with nothing to show yet. */
const MASCOT = "/images/mascot.webp";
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
      className={`group relative flex min-h-52 items-end overflow-hidden rounded-3xl bg-card card-lit transition-all hover:-translate-y-0.5 hover:bg-card-raised sm:min-h-64 ${className}`}
    >
      <Image
        src={PLAY_ART}
        alt=""
        fill
        priority
        sizes="(max-width: 1024px) 100vw, 640px"
        className="object-cover object-[70%_45%] transition-transform duration-500 group-hover:scale-105"
      />
      {/* The art keeps its own dark left side for the copy; the scrim only
          deepens that corner so the title reads on any crop. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-tr from-hall-deep/90 via-hall-deep/25 to-transparent"
      />

      {/* GILT (spec 2026-09-04 §4): the dashboard's dominant card is the one
          that earns the full ornate treatment - frame, filigree corners, and
          a gilt-lettered hero word over the art. */}
      <GiltFrame className="rounded-3xl" />

      <div className="relative p-5 sm:p-6">
        {/* The hero word is THE display moment of the page: `font-regal`
            tracked caps in gilt gradient text (`.text-gilt`, whose stops all
            clear AA - never `--gradient-gilt` as text). LUMEN (spec
            2026-09-04 §5) makes it GRANDER: one size step up at both
            breakpoints, and the strong bloom, so it holds its own against
            the art it is lying on instead of sitting flat in the corner. */}
        <p className="font-regal text-5xl font-bold uppercase leading-none tracking-[0.06em] text-gilt text-gilt-bloom sm:text-7xl">
          PLAY
        </p>
        {/* The CTA is a plaque rather than a line of copy: this card is the
            one thing the dashboard exists to point at. The whole card is the
            link, so the plaque renders `as="span"` - GiltButton keeps
            whatever element it is told to be, and a nested interactive
            element here would be a second tab stop into the same href. */}
        <GiltButton as="span" className="mt-3">
          {t.playCta}
        </GiltButton>
      </div>
    </Link>
  );
}

export interface DailyCardProps {
  /** GET /daily/today, or null while it is in flight. */
  readonly today: DailyToday | null;
  readonly error: UiError | null;
  /** The resolved streak (hooks/useDailyChallenge.ts's `streak` - server-preferred, local fallback), or null while it is still resolving. */
  readonly status: ResolvedDailyStreak | null;
  readonly className?: string;
}

/** Today's challenge number and whether it has already been played - server-sourced/cross-device for an account, this browser's local record only as a guest fallback. */
export function DailyCard({ today, error, status, className }: DailyCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(today, error);

  return (
    <HomeCard href="/daily" label={t.home.daily} className={className}>
      {state === "loading" && <CardSkeleton rows={2} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && today && (
        <div className="space-y-2">
          {/* The day's number is the card's one display numeral (spec
              2026-09-04 §3), so it takes the regal face, the gilt gradient
              and - since LUMEN (§5) - a size step and the strong bloom; the
              date under it stays mono cream-muted. */}
          <p className="font-regal text-4xl font-bold leading-none text-gilt text-gilt-bloom">#{today.number}</p>
          <p className="font-mono text-xs text-cream-muted">{today.date}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 font-display text-xs font-bold ${
                status?.playedToday ? "bg-gold text-hall-deep" : "bg-card-raised text-cream-muted"
              }`}
            >
              {status?.playedToday ? t.home.dailyDone : t.home.dailyTodo}
            </span>
            {status !== null && status.streak > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-gold">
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
    // List-dense: the hairline-only frame (spec 2026-09-04 §2's pressure valve).
    <HomeCard href="/quests" label={t.home.quests} className={className} corners={false}>
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && entries.length === 0 && <p className="text-xs text-cream-muted">{t.home.questsEmpty}</p>}
      {state === "ready" && entries.length > 0 && (
        <ul className="space-y-2.5">
          {entries.map((entry) => (
            <li key={entry.quest.id} className="space-y-1">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-sm text-cream">
                  {pickText(entry.quest.title, locale)}
                </span>
                <span className="shrink-0 font-mono text-xs text-cream-muted">
                  {entry.count}/{entry.target}
                </span>
              </div>
              <div aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-hall-deep">
                <div className="h-full rounded-full bar-gilt" style={{ width: `${entry.percent}%` }} />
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
  const showMascot = !walletConnected || (state === "ready" && owned.length === 0);

  return (
    // The wrapper, not the card, places the mascot: the card clips its
    // content, and the cub has to stand on its floor and lean out over the top.
    <div className={`group relative ${className ?? ""}`}>
      <HomeCard href="/market" label={t.home.skills} className={showMascot ? "h-full min-h-40" : "h-full"}>
        {!walletConnected && <p className="max-w-[60%] text-xs text-cream-muted">{t.home.linkWalletNudge}</p>}
        {walletConnected && state === "loading" && <CardSkeleton rows={2} />}
        {walletConnected && state === "error" && error && <CardError error={error} />}
        {walletConnected && state === "ready" && owned.length === 0 && (
          <p className="max-w-[60%] text-xs text-cream-muted">{t.home.skillsEmpty}</p>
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
                // The art is already ornate, so a tile gets the hairline and
                // nothing else (spec 2026-09-04 §4): `GiltFrame` with no
                // corners, as an OVERLAY. The `.gilt-edge` class cannot be put
                // on the tile itself - its mask clips the element's whole
                // subtree, which would erase the artwork it is framing.
                <li key={entry.skillId} className="relative overflow-hidden rounded-xl bg-hall-deep">
                  <GiltFrame corners={false} className="z-10 rounded-xl" />
                  <SkillMedia
                    imageUrl={art?.image ?? SKILL_ART_FALLBACK}
                    animationUrl={art?.animation_url}
                    label={name}
                    className="h-16 w-full"
                  />
                  {balance > 1n && (
                    <span className="absolute right-1 top-1 rounded-full bg-hall-deep/90 px-1.5 font-display text-[0.65rem] font-bold text-cream">
                      ×{balance.toString()}
                    </span>
                  )}
                  <p className="truncate px-1.5 py-1 text-center text-[0.65rem] text-cream-muted">{name}</p>
                </li>
              );
            })}
          </ul>
        )}
      </HomeCard>
      {showMascot && <MascotPop />}
    </div>
  );
}

/**
 * The mascot breaking out of its card: feet on the card's floor, head and
 * shoulders over the top edge, a soft contact shadow under it. It idles with
 * a slow bob (the shadow tightens as it rises) and hops when the card is
 * hovered (globals.css `.mascot-pop`).
 */
function MascotPop() {
  return (
    <div
      aria-hidden
      className="mascot-pop pointer-events-none absolute bottom-1 right-[4%] z-20 aspect-square h-[115%] max-h-80 sm:right-[12%] sm:h-[150%]"
    >
      <span className="mascot-shadow absolute bottom-[4%] left-1/2 h-[7%] w-[38%] -translate-x-1/2 rounded-[50%] bg-black/70 blur-md" />
      <span className="mascot-body absolute inset-0">
        <Image
          src={MASCOT}
          alt=""
          fill
          sizes="320px"
          className="object-contain object-bottom drop-shadow-[0_18px_28px_rgb(0_0_0/0.55)]"
        />
      </span>
    </div>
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
    // List-dense: the hairline-only frame (spec 2026-09-04 §2's pressure valve).
    <HomeCard href="/daily" label={t.home.leaderboard} className={className} corners={false}>
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && top.length === 0 && <p className="text-xs text-cream-muted">{t.daily.leaderboard.empty}</p>}
      {state === "ready" && top.length > 0 && (
        <ol className="space-y-1">
          {top.map((entry, index) => (
            <li key={`${index}-${entry.nickname}`} className="flex items-center gap-3 rounded-lg px-1 py-1 text-sm">
              <span className="w-4 shrink-0 font-display text-xs font-bold text-cream-muted">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-cream">{entry.nickname}</span>
              <span className="shrink-0 font-display font-bold text-cream">{entry.score}</span>
            </li>
          ))}
        </ol>
      )}
    </HomeCard>
  );
}
