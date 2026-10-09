"use client";

import Image from "next/image";
import Link from "next/link";
import type { IconType } from "react-icons";
import {
  LuArrowRight,
  LuChevronLeft,
  LuChevronRight,
  LuCrown,
  LuFlame,
  LuGamepad2,
  LuGrid3X3,
  LuPlay,
  LuScrollText,
  LuStar,
  LuSwords,
  LuTarget,
  LuTrophy,
  LuUsers,
  LuZap,
} from "react-icons/lu";

import { pickText } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillMetadataResponse } from "@thebingofi/protocol";

import GoldCoin from "@/components/home/GoldCoin";
import HomeCard, { CardError, CardSkeleton } from "@/components/home/HomeCard";
import GiltFrame from "@/components/ornament/GiltFrame";
import SkillMedia from "@/components/SkillMedia";
import type { ResolvedDailyStreak } from "@/lib/dailyStreakSource";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import { strings } from "@/i18n";
import type { UiError } from "@/i18n/errors";
import type { DailyLeaderboardEntry, DailyToday, QuestDef, QuestProgress } from "@/lib/api";
import { homeCardState, nextStreakGoal, questSnapshot } from "@/lib/homeDashboard";

/**
 * The five cards of the Home dashboard, all dumb: app/page.tsx owns every
 * hook and hands each card its OWN slice plus its OWN error, so a failed
 * fetch shows a compact error inside that one card and leaves its siblings
 * rendering (lib/homeDashboard.ts's `homeCardState`).
 *
 * Card language is the game lobby (globals.css WORLD): navy glass cards over
 * the fantasy world, game-face titles, gold paw coins, art that moves.
 */

/** The PLAY art: the mascot walking out of a golden portal, its left half kept dark for the title. */
const PLAY_ART = "/images/play-portal.webp";
/** The lobby's world, reused as the illustration behind the Skills and Leaderboard cards. */
const WORLD_ART = "/images/world.webp";
/** The mascot cub, background cut out. */
const MASCOT = "/images/mascot.webp";
/** How many leaderboard rows fit a dashboard peek; the full board lives on /daily. */
const LEADERBOARD_PEEK = 5;
/** How many owned skills the row shows before it would start scrolling. */
const SKILLS_PEEK = 4;
/** Stands in for a skill whose GET /metadata/:id.json art is missing (the same webp /market's spotlight falls back to). */
const SKILL_ART_FALLBACK = "/images/card/card-marketplace.webp";

/** The quest row's badge: an icon per engine event type, in the reference's blue (play) and violet (social). */
const QUEST_BADGES: Record<string, { readonly icon: IconType; readonly tone: string }> = {
  match_played: { icon: LuGamepad2, tone: "from-[#4f8dff] to-[#1d3f9e]" },
  match_won: { icon: LuSwords, tone: "from-[#4f8dff] to-[#1d3f9e]" },
  line_completed: { icon: LuGrid3X3, tone: "from-[#38c4ff] to-[#1a5f9e]" },
  skill_used: { icon: LuZap, tone: "from-[#38c4ff] to-[#1a5f9e]" },
  friend_invited: { icon: LuUsers, tone: "from-[#c084fc] to-[#6b21a8]" },
};
const QUEST_BADGE_FALLBACK = { icon: LuStar, tone: "from-[#ffd66b] to-[#a8620c]" };

/** The lobby's centrepiece: the whole card is the link to the Play hub. */
export function PlayHeroCard({ className = "" }: { readonly className?: string }) {
  const locale = useLocale();
  const t = strings[locale].home;

  return (
    <Link
      href="/play"
      style={{ "--rise-delay": "80ms" } as React.CSSProperties}
      className={`game-card rise-in group relative flex min-h-60 flex-col justify-end overflow-hidden sm:min-h-72 ${className}`}
    >
      <Image
        src={PLAY_ART}
        alt=""
        fill
        priority
        sizes="(max-width: 1024px) 100vw, 760px"
        className="ken-burns object-cover object-[65%_50%]"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-[#0a0e2a]/90 via-[#0a0e2a]/35 to-transparent"
      />
      <GiltFrame className="rounded-3xl" />

      <span className="absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-full bg-[#0c1030]/80 px-3.5 py-1.5 font-game text-xs uppercase tracking-[0.12em] text-[#ffd66b] ring-1 ring-[#ffd66b]/50">
        <LuStar aria-hidden className="size-3.5 fill-current" />
        {t.freeToPlay}
      </span>

      <div className="relative flex flex-col items-start p-5 sm:p-7">
        <p className="title-game text-7xl leading-none sm:text-8xl">PLAY</p>
        {/* A slanted ribbon, not a pill: it reads as a game button. */}
        <span className="mt-4 inline-flex -rotate-3 items-center gap-2 rounded-xl bg-gradient-to-b from-[#1f2a66] to-[#0c1236] px-5 py-2.5 font-game text-base uppercase tracking-[0.08em] text-[#ffe9a3] shadow-[0_0_0_2px_#d9a441,0_6px_0_#6b4410,0_0_24px_-4px_rgb(255_190_80/0.7)] transition-transform group-hover:-translate-y-0.5 group-hover:-rotate-1 sm:text-lg">
          <LuChevronLeft aria-hidden className="size-4" />
          {t.playCta}
          <LuChevronRight aria-hidden className="size-4" />
        </span>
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

/** Today's challenge number, whether it was played, and the streak's run toward its next milestone. */
export function DailyCard({ today, error, status, className }: DailyCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(today, error);
  const streak = status?.streak ?? 0;
  const goal = nextStreakGoal(streak);

  return (
    <HomeCard href="/daily" label={t.home.daily} icon={LuTarget} delay={160} className={className}>
      {state === "loading" && <CardSkeleton rows={2} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && today && (
        <div className="space-y-3">
          <p className="title-game text-6xl leading-none">#{today.number}</p>
          <p className="font-display text-sm font-bold text-cream">{today.date}</p>
          <span
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 font-display text-sm font-bold ring-1 ${
              status?.playedToday
                ? "bg-[#ffd66b] text-[#3a2105] ring-[#ffe9a3]"
                : "bg-[#141c48] text-cream ring-[#ffd66b]/40"
            }`}
          >
            <LuPlay aria-hidden className="size-3.5 fill-current" />
            {status?.playedToday ? t.home.dailyDone : t.home.dailyTodo}
          </span>
          <div className="flex items-center gap-3 pt-1 lg:pr-40">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-[#ff9d3b] to-[#b4420c] shadow-[0_0_14px_-2px_rgb(255_140_50/0.7)]">
              <LuFlame aria-hidden className="size-5 text-[#fff1c4]" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div
                aria-hidden
                className="h-3 w-full overflow-hidden rounded-full bg-[#0a0f2e] ring-1 ring-[#ffd66b]/25"
              >
                <div className="bar-game bar-grow h-full rounded-full" style={{ width: `${(streak / goal) * 100}%` }} />
              </div>
              <p className="font-display text-xs font-bold text-cream-muted">
                {t.home.dailyStreak.replace("{n}", String(streak))} · {streak}/{goal}
              </p>
            </div>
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

/** The three quests closest to completion: a badge per quest type, a thick gold bar, and the reward. */
export function QuestSnapshotCard({ quests, progress, error, className }: QuestSnapshotCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(quests, error);
  const entries = questSnapshot(quests, progress);

  return (
    <HomeCard
      href="/quests"
      label={t.home.quests}
      icon={LuScrollText}
      delay={240}
      className={className}
      corners={false}
    >
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && entries.length === 0 && <p className="text-sm text-cream-muted">{t.home.questsEmpty}</p>}
      {state === "ready" && entries.length > 0 && (
        <ul className="space-y-3.5">
          {entries.map((entry) => {
            const badge = QUEST_BADGES[entry.quest.eventType] ?? QUEST_BADGE_FALLBACK;
            const Icon = badge.icon;
            const reward = entry.quest.reward.seasonPoints || entry.quest.reward.xp;
            return (
              <li key={entry.quest.id} className="flex items-center gap-3">
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-b ${badge.tone} shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_4px_10px_-3px_rgb(0_0_0/0.6)] ring-1 ring-white/15`}
                >
                  <Icon aria-hidden className="size-5 text-white drop-shadow" />
                </span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-display text-sm font-bold text-cream">
                      {pickText(entry.quest.title, locale)}
                    </span>
                    <span className="shrink-0 font-display text-xs font-bold text-cream-muted">
                      {entry.count}/{entry.target}
                    </span>
                  </div>
                  <div
                    aria-hidden
                    className="h-2 w-full overflow-hidden rounded-full bg-[#0a0f2e] ring-1 ring-[#ffd66b]/20"
                  >
                    <div className="bar-game bar-grow h-full rounded-full" style={{ width: `${entry.percent}%` }} />
                  </div>
                </div>
                {reward > 0 && (
                  <span className="flex shrink-0 items-center gap-1 font-game text-sm text-[#ffe9a3]">
                    <GoldCoin className="size-5" />
                    {reward}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </HomeCard>
  );
}

export interface OwnedSkillsCardProps {
  readonly walletConnected: boolean;
  /** On-chain skill catalog, or null while loading - only fetched once a wallet is connected. */
  readonly catalog: readonly SkillCatalogEntry[] | null;
  readonly balances: ReadonlyMap<number, bigint>;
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
      <HomeCard
        href="/market"
        label={t.home.skills}
        icon={LuZap}
        delay={320}
        art={{ src: WORLD_ART, position: "object-[50%_70%]" }}
        className={showMascot ? "h-full min-h-48" : "h-full"}
      >
        {walletConnected && state === "loading" && <CardSkeleton rows={2} />}
        {walletConnected && state === "error" && error && <CardError error={error} />}
        {showMascot && (
          <div className="max-w-[48%] space-y-4 sm:max-w-[55%]">
            <p className="font-display text-sm font-bold text-cream">
              {walletConnected ? t.home.skillsEmpty : t.home.linkWalletNudge}
            </p>
            <Link
              href="/market"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-b from-[#4f8dff] to-[#1d4fc4] px-4 py-2 font-game text-sm uppercase tracking-[0.06em] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_4px_0_#123077,0_0_18px_-4px_rgb(80_140_255/0.8)] transition-transform hover:-translate-y-0.5"
            >
              {t.home.goToMarket}
              <LuArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        )}
        {walletConnected && state === "ready" && owned.length > 0 && (
          <ul className="grid grid-cols-4 gap-2">
            {owned.map((entry) => {
              const name = effectNames[entry.effectType] ?? entry.effectType;
              const balance = balances.get(entry.skillId) ?? 0n;
              // Real artwork where the server has it, the marketplace webp
              // where it does not - SkillMedia keeps its own initials fallback.
              const art = metadata.get(entry.skillId);
              return (
                <li key={entry.skillId} className="relative overflow-hidden rounded-xl bg-[#0a0f2e]">
                  <GiltFrame corners={false} className="z-10 rounded-xl" />
                  <SkillMedia
                    imageUrl={art?.image ?? SKILL_ART_FALLBACK}
                    animationUrl={art?.animation_url}
                    label={name}
                    className="h-16 w-full"
                  />
                  {balance > 1n && (
                    <span className="absolute right-1 top-1 rounded-full bg-[#0a0f2e]/90 px-1.5 font-display text-[0.65rem] font-bold text-cream">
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
      className="mascot-pop pointer-events-none absolute bottom-1 right-[1%] z-20 aspect-square h-[105%] max-h-80 sm:right-[6%] sm:h-[145%]"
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

/** Today's daily-challenge top five, under a banner of the world with the crown at its centre. */
export function LeaderboardPeekCard({ entries, error, className }: LeaderboardPeekCardProps) {
  const locale = useLocale();
  const t = strings[locale];
  const state = homeCardState(entries, error);
  const top = (entries ?? []).slice(0, LEADERBOARD_PEEK);

  return (
    <HomeCard
      href="/daily"
      label={t.home.leaderboard}
      icon={LuTrophy}
      delay={400}
      art={{ src: WORLD_ART, position: "object-[50%_85%]" }}
      className={className}
      corners={false}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          {state === "loading" && <CardSkeleton rows={3} />}
          {state === "error" && error && <CardError error={error} />}
          {state === "ready" && top.length === 0 && (
            <p className="font-display text-sm font-bold text-cream-muted">{t.daily.leaderboard.empty}</p>
          )}
          {state === "ready" && top.length > 0 && (
            <ol className="space-y-1">
              {top.map((entry, index) => (
                <li key={`${index}-${entry.nickname}`} className="flex items-center gap-3 py-0.5 text-sm">
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full font-game text-xs ${
                      index === 0 ? "gold-coin text-[#5a3409]" : "bg-[#141c48] text-cream-muted"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-display font-bold text-cream">{entry.nickname}</span>
                  <span className="shrink-0 font-game text-[#ffe9a3]">{entry.score}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        {/* The crown medallion: the banner's centrepiece on wide screens. */}
        <span
          aria-hidden
          className="hidden size-16 shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff4c2,#ffd66b_35%,#c98a1b_75%,#7a4a08)] shadow-[0_0_0_3px_rgb(255_236_170/0.5),0_0_36px_-2px_rgb(255_190_80/0.8)] lg:grid"
        >
          <LuCrown className="size-8 text-[#5a3409]" />
        </span>
        <div className="flex sm:flex-1 sm:justify-end">
          <Link
            href="/daily"
            className="inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2 font-game text-sm uppercase tracking-[0.06em] text-[#ffe9a3] ring-2 ring-[#d9a441] transition-colors hover:bg-[#ffd66b]/10"
          >
            <LuChevronLeft aria-hidden className="size-4" />
            {t.home.viewLeaderboard}
            <LuChevronRight aria-hidden className="size-4" />
          </Link>
        </div>
      </div>
    </HomeCard>
  );
}
