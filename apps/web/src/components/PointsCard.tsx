"use client";

import type { PointsLeaderboardResponse, PointsSummaryResponse } from "@thebingofi/protocol";
import { useLocale } from "@thebingofi/i18n/react";

import { CardError, CardSkeleton } from "@/components/home/HomeCard";
import GiltFrame from "@/components/ornament/GiltFrame";
import { strings } from "@/i18n";
import type { UiError } from "@/i18n/errors";
import { dailyCapPercent, dailyEarnedShown, shortWallet } from "@/lib/points";
import PlayerLink from "@/components/PlayerLink";

const LABEL_CLASS = "font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold";

export interface PointsCardProps {
  readonly summary: PointsSummaryResponse | null;
  readonly leaderboard: PointsLeaderboardResponse | null;
  readonly error: UiError | null;
}

/** Dumb: the season's Bingo Points for this account, and the season top 10. */
export default function PointsCard({ summary, leaderboard, error }: PointsCardProps) {
  const t = strings[useLocale()].points;
  const top = leaderboard?.entries.slice(0, 10) ?? [];

  return (
    <section className="relative rounded-3xl bg-card p-4 card-lit sm:p-6">
      <GiltFrame className="rounded-3xl" />
      <h2 className={LABEL_CLASS}>
        {t.title}
        {summary ? ` · ${summary.seasonName}` : ""}
      </h2>

      {summary ? (
        <div className="mt-3 space-y-3">
          <div className="flex items-baseline gap-3">
            <span className="font-regal text-3xl font-bold text-gilt">{summary.balance}</span>
            <span className="font-mono text-xs text-cream-muted">BP</span>
            {summary.rank !== undefined && (
              <span className="font-display text-sm text-cream">{t.rank.replace("{rank}", String(summary.rank))}</span>
            )}
          </div>
          {summary.eligible ? (
            <div className="space-y-1">
              <p className="font-mono text-xs text-cream-muted">
                {t.today
                  .replace("{earned}", String(dailyEarnedShown(summary)))
                  .replace("{cap}", String(summary.dailyCap))}
              </p>
              <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-hall-deep">
                <div className="h-full rounded-full bar-gilt" style={{ width: `${dailyCapPercent(summary)}%` }} />
              </div>
            </div>
          ) : (
            <p className="rounded-xl bg-hall-deep px-3 py-2 text-xs leading-relaxed text-cream-muted">{t.linkWallet}</p>
          )}
          <p className="text-[11px] leading-relaxed text-cream-muted">{t.disclaimer}</p>
        </div>
      ) : error ? (
        <div className="mt-3">
          <CardError error={error} />
        </div>
      ) : (
        <div className="mt-3">
          <CardSkeleton rows={2} />
        </div>
      )}

      {top.length > 0 && (
        <div className="mt-5">
          <h3 className={LABEL_CLASS}>{t.leaderboardTitle}</h3>
          <ol className="mt-2 space-y-1">
            {top.map((entry) => (
              <li key={entry.wallet} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="w-6 font-mono text-xs text-cream-muted">{entry.rank}</span>
                  <PlayerLink nickname={entry.nickname} wallet={entry.wallet} className="truncate text-cream" />
                  <span className="hidden font-mono text-[11px] text-cream-muted sm:inline">
                    {shortWallet(entry.wallet)}
                  </span>
                </span>
                <span className="font-display font-bold text-cream">{entry.balance}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
