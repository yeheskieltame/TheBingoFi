"use client";

import Image from "next/image";
import { useState } from "react";
import type { IconType } from "react-icons";
import { LuArrowUp, LuCalendarCheck, LuFlag, LuFlame, LuScrollText, LuShield, LuStar, LuTrophy } from "react-icons/lu";

import { STAMPS, type ActivityEvent, type ActivityKind, type Stamp } from "@thebingofi/protocol";
import { useLocale } from "@thebingofi/i18n/react";

import GiltFrame from "@/components/ornament/GiltFrame";
import PlayerLink from "@/components/PlayerLink";
import PlazaAvatar from "@/components/PlazaAvatar";
import { muteKey } from "@/hooks/useMutedPlayers";
import { strings } from "@/i18n";
import { holdBackLive } from "@/lib/feedHoldback";
import { countText } from "@/lib/plural";
import { relativeTime } from "@/lib/relativeTime";

const KIND_ICONS: Record<ActivityKind, IconType> = {
  match_won: LuTrophy,
  daily_played: LuCalendarCheck,
  quest_completed: LuScrollText,
  level_up: LuStar,
  streak: LuFlame,
  club_joined: LuShield,
  club_goal: LuFlag,
};

const STAMP_EMOJI: Record<Stamp, string> = { bingo: "🎉", gg: "🤝", fire: "🔥", clap: "👏" };

/** Fills `{key}` placeholders; unknown ones (like `{name}`) stay for the caller. */
function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

export interface ActivityFeedProps {
  readonly events: readonly ActivityEvent[] | null;
  readonly hasMore: boolean;
  readonly muted: ReadonlySet<string>;
  readonly onLoadMore: () => void;
  readonly onStamp: (eventId: string, stamp: Stamp) => void;
}

/**
 * The Clubhouse's activity tab: cards the server writes from play (wins,
 * Daily scores, quests, levels, streaks), each with one-tap stamps instead of
 * comments - the kudos loop, no moderation needed.
 */
export default function ActivityFeed({ events, hasMore, muted, onLoadMore, onStamp }: ActivityFeedProps) {
  const locale = useLocale();
  const t = strings[locale].clubhouse;
  const f = t.feed;
  /** Cards the viewer has had on screen; live ones wait behind the "N new" pill (lib/feedHoldback.ts). */
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const revealAll = () => setSeen(new Set((events ?? []).map((event) => event.id)));
  // The first list (or a whole new one) counts as seen - React's adjust-state-during-render pattern.
  if (events && events.length > 0 && !events.some((event) => seen.has(event.id))) revealAll();

  if (events === null) {
    return (
      <ul className="space-y-3" aria-busy>
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} aria-hidden className="h-24 animate-pulse rounded-3xl bg-card-raised/40" />
        ))}
      </ul>
    );
  }

  const { shown: visible, held } = holdBackLive(
    events.filter((event) => !muted.has(muteKey(event))),
    seen,
  );

  if (visible.length === 0) {
    return (
      <div className="relative flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-14 text-center card-lit">
        <GiltFrame className="rounded-3xl" />
        <Image
          src="/images/mascot.webp"
          alt=""
          width={120}
          height={120}
          className="drop-shadow-[0_10px_24px_rgb(0_0_0/0.6)]"
        />
        <p className="font-display text-base font-bold text-cream">{f.emptyTitle}</p>
        <p className="max-w-sm text-sm text-cream-muted">{f.emptyBody}</p>
      </div>
    );
  }

  function sentence(event: ActivityEvent): string {
    const d = event.data;
    switch (d.kind) {
      case "match_won":
        return d.botLevel
          ? fill(f.wonVsBot, { level: d.botLevel, calls: d.calls })
          : fill(f.wonVs, { opponents: d.opponents.join(", "), calls: d.calls });
      case "daily_played":
        return fill(f.daily, { score: d.score, number: d.number });
      case "quest_completed":
        return fill(f.quest, { quests: d.titles.map((title) => title[locale]).join(", ") });
      case "level_up":
        return fill(f.levelUp, { level: d.level });
      case "streak":
        return fill(f.streak, { days: d.days });
      case "club_joined":
        return fill(f.clubJoined, { tag: d.tag, club: d.club });
      case "club_goal":
        return fill(f.clubGoal, { tag: d.tag, club: d.club, target: d.target });
    }
  }

  return (
    <div className="space-y-3">
      {held > 0 && (
        <div className="sticky top-3 z-20 flex justify-center">
          <button
            type="button"
            onClick={revealAll}
            className="inline-flex items-center gap-1.5 rounded-full bg-arctic-deep px-4 py-1.5 font-display text-sm font-bold text-cream shadow-lg shadow-black/50 ring-1 ring-gold/50 transition-colors hover:bg-card-raised"
          >
            <LuArrowUp aria-hidden className="size-4" />
            {countText(f.newCards, held)}
          </button>
        </div>
      )}
      <div className="relative rounded-3xl bg-card card-lit">
        <GiltFrame corners={false} className="rounded-3xl" />
        <ul className="divide-y divide-gold/12">
          {visible.map((event) => {
            const Icon = KIND_ICONS[event.data.kind];
            // "{name} won ..." - the name is a link, so the template is split around it.
            const [before, after] = sentence(event).split("{name}");
            return (
              <li key={event.id} className="rise-in flex gap-3 p-4 sm:p-5">
                <div className="relative shrink-0 self-start">
                  <PlazaAvatar nickname={event.nickname} className="size-10 text-sm" />
                  <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-hall-deep text-gold-bright ring-1 ring-gold/50">
                    <Icon aria-hidden className="size-3" />
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm leading-snug text-cream/90">
                    {before}
                    <PlayerLink
                      nickname={event.nickname}
                      wallet={event.wallet}
                      className="font-display font-bold text-cream"
                    />
                    {after}
                    {event.data.kind === "match_won" && event.data.mode === "standard" && (
                      <span className="ml-2 rounded-full bg-arctic-deep/70 px-2 py-0.5 align-middle font-display text-[10px] font-bold uppercase tracking-wide text-frost">
                        {f.skillsTag}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-cream-muted">
                    {relativeTime(event.at, {
                      justNow: t.timeJustNow,
                      minuteSuffix: t.timeMinuteSuffix,
                      hourSuffix: t.timeHourSuffix,
                      yesterday: t.timeYesterday,
                      daySuffix: t.timeDaySuffix,
                    })}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {STAMPS.map((stamp) => {
                      const count = event.reactions[stamp] ?? 0;
                      const mine = event.mine.includes(stamp);
                      return (
                        <button
                          key={stamp}
                          type="button"
                          aria-pressed={mine}
                          onClick={() => onStamp(event.id, stamp)}
                          title={f.stamps[stamp]}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-display text-xs font-bold transition-all active:scale-95 ${
                            mine
                              ? "bg-gold/25 text-gold-bright ring-1 ring-gold/70"
                              : "bg-hall-deep text-cream-muted hover:bg-card-raised hover:text-cream"
                          }`}
                        >
                          <span aria-hidden>{STAMP_EMOJI[stamp]}</span>
                          <span>{f.stamps[stamp]}</span>
                          {count > 0 && <span className="tabular-nums">{count}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            className="rounded-full bg-card-raised px-5 py-2 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep"
          >
            {f.loadMore}
          </button>
        </div>
      )}
    </div>
  );
}
