"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { IconType } from "react-icons";
import { LuChevronRight, LuCrown, LuMessageCircle, LuPaperclip } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import { CardError, CardSkeleton } from "@/components/home/HomeCard";
import GiltFrame from "@/components/ornament/GiltFrame";
import PlayerChip from "@/components/shell/PlayerChip";
import { usePlazaRecent } from "@/hooks/usePlazaRecent";
import { strings } from "@/i18n";
import type { UiError } from "@/i18n/errors";
import { getDailyLeaderboard, type DailyLeaderboardEntry } from "@/lib/api";
import { avatarTint } from "@/lib/avatarTint";
import { homeCardState } from "@/lib/homeDashboard";
import { relativeTime } from "@/lib/relativeTime";
import PlayerLink from "@/components/PlayerLink";

/**
 * The shell's second rail (`xl:` and wider only): who you are, plus the two
 * live-ops surfaces worth a permanent glance - today's leaderboard and the
 * Clubhouse's newest posts. It is the social half of the launcher frame the
 * slim left rail gave up when its labels went away.
 *
 * Each module owns its OWN fetch and its OWN error, exactly like Home's
 * dashboard cards (lib/homeDashboard.ts's `homeCardState`): one failed
 * request renders a compact line inside that module and never blanks a
 * sibling. There is deliberately no rail-level loading or error state.
 *
 * Honesty (CLAUDE.md - the server is authoritative): nothing here is
 * computed client-side. A module with no data yet shows a skeleton, never a
 * plausible-looking number.
 */

/** Rows the leaderboard module shows; the full board (podium + table) lives on /daily. */
const RAIL_LEADERBOARD_SIZE = 5;
/** Posts the Clubhouse module shows; the full feed lives on /clubhouse. */
const RAIL_POST_COUNT = 3;

/** The frame both modules share: micro-label, body, and a footer link to the full surface. */
function RailModule({
  href,
  label,
  icon: Icon,
  children,
}: {
  readonly href: string;
  readonly label: string;
  readonly icon: IconType;
  readonly children: React.ReactNode;
}) {
  const locale = useLocale();
  const t = strings[locale].shell;

  return (
    // A FLOATING card, not a slice of a rail slab: solid `bg-card` with a soft
    // shadow and no rest border (spec 2026-09-04 §1) - now GILDED (spec
    // 2026-09-04 §4): `GiltFrame` is a pure overlay, so `relative` is the only
    // thing that changes about this card's own box.
    <section className="game-card overflow-hidden p-4">
      <GiltFrame className="rounded-3xl" />
      {/* The module's emblem, large and faint in the corner, the way the lobby reference badges its rail cards. */}
      <Icon aria-hidden className="pointer-events-none absolute -right-2 -top-2 size-16 text-[#ffd66b]/10" />
      <h2 className="heading-game relative mb-2 flex items-center gap-2 text-sm">
        <Icon aria-hidden className="size-4 shrink-0" />
        {label}
      </h2>
      <div className="relative">{children}</div>
      <Link
        href={href}
        className="relative mt-2 flex items-center justify-end gap-1 font-display text-[0.7rem] font-bold text-[#ffd66b]/80 transition-colors hover:text-[#ffd66b]"
      >
        {t.viewAll}
        <LuChevronRight aria-hidden className="size-3.5 shrink-0" />
      </Link>
    </section>
  );
}

/** Today's top scores (GET /daily/leaderboard), fetched on mount by this module alone. */
function LeaderboardModule() {
  const locale = useLocale();
  const t = strings[locale];
  const [entries, setEntries] = useState<readonly DailyLeaderboardEntry[] | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getDailyLeaderboard();
      if (cancelled) return;
      // `{ message, code }`, not a rendered sentence - localized at render time by i18n/errors.ts.
      if (res.ok) setEntries(res.data);
      else setError({ message: res.error, code: res.code });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const state = homeCardState(entries, error);
  const top = (entries ?? []).slice(0, RAIL_LEADERBOARD_SIZE);

  return (
    <RailModule href="/daily" label={t.shell.leaderboard} icon={LuCrown}>
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && top.length === 0 && <p className="text-xs text-cream-muted">{t.daily.leaderboard.empty}</p>}
      {state === "ready" && top.length > 0 && (
        <ol className="space-y-1">
          {top.map((entry, index) => (
            <li key={`${index}-${entry.nickname}`} className="flex items-center gap-2 text-sm">
              <span className="w-3 shrink-0 font-display text-xs font-bold text-cream-muted">{index + 1}</span>
              <PlayerLink
                nickname={entry.nickname}
                wallet={entry.wallet}
                className="min-w-0 flex-1 truncate text-cream/85"
              />
              <span className="shrink-0 font-display font-bold text-cream">{entry.score}</span>
            </li>
          ))}
        </ol>
      )}
    </RailModule>
  );
}

/** The Clubhouse's newest top-level posts (GET /plaza/recent), one line each. */
function ClubhouseModule() {
  const locale = useLocale();
  const t = strings[locale];
  // The shell never remounts, so the peek refreshes on every page change (its relative times re-render with it).
  const pathname = usePathname();
  const { posts, error } = usePlazaRecent(RAIL_POST_COUNT, pathname);
  const state = homeCardState(posts, error);

  return (
    <RailModule href="/clubhouse" label={t.shell.clubhouseLatest} icon={LuMessageCircle}>
      {state === "loading" && <CardSkeleton rows={3} />}
      {state === "error" && error && <CardError error={error} />}
      {state === "ready" && posts?.length === 0 && (
        <p className="text-xs text-cream-muted">{t.clubhouse.emptyHistory}</p>
      )}
      {state === "ready" && posts && posts.length > 0 && (
        <ul className="space-y-2">
          {posts.map((post) => (
            <li key={post.id} className="flex items-start gap-2">
              {/* The same nickname-hashed color the Clubhouse feed's avatars use, shrunk to a dot. */}
              <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${avatarTint(post.nickname)}`} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="min-w-0 truncate font-display text-xs font-bold text-cream">{post.nickname}</span>
                  <span className="shrink-0 text-[0.65rem] text-cream-muted">
                    {relativeTime(post.at, {
                      justNow: t.clubhouse.timeJustNow,
                      minuteSuffix: t.clubhouse.timeMinuteSuffix,
                      hourSuffix: t.clubhouse.timeHourSuffix,
                      yesterday: t.clubhouse.timeYesterday,
                      daySuffix: t.clubhouse.timeDaySuffix,
                    })}
                  </span>
                  {/* Decorative: the attachment itself is only rendered on /clubhouse, which the footer links to. */}
                  {post.hasAttachment && <LuPaperclip aria-hidden className="size-3 shrink-0 text-cream-muted" />}
                </span>
                <span className="block truncate text-xs text-cream-muted">{post.text}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </RailModule>
  );
}

export default function RightRail() {
  return (
    // TRANSPARENT rail: it is a column of floating cards over the hall canvas,
    // not the detached full-height slab it used to be (spec 2026-09-04 §1).
    <aside className="fixed inset-y-0 right-0 hidden w-72 flex-col gap-3 overflow-y-auto p-3 xl:flex">
      <div data-tour="player-chip">
        <PlayerChip />
      </div>
      <LeaderboardModule />
      <ClubhouseModule />
    </aside>
  );
}
