"use client";

import { useLocale } from "@thebingofi/i18n/react";

import { strings } from "@/i18n";

export interface CallTickerProps {
  /** The match-wide called numbers, oldest first (MatchView.calledNumbers). */
  readonly calls: readonly number[];
}

/** How many calls stay on the ticker. Enough to see the run of the turn, few enough to never wrap. */
const CALL_TICKER_SIZE = 8;

/**
 * The recent calls, newest first, in one non-wrapping row.
 *
 * This replaces the old full list of every called number: that list grew a
 * row every few turns and pushed the board around mid-match. A ticker of the
 * last few calls is what a player actually reads ("did my number just go?"),
 * and the total stays available as a count so nothing is hidden.
 */
export default function CallTicker({ calls }: CallTickerProps) {
  const t = strings[useLocale()].play.match;
  const recent = calls.slice(-CALL_TICKER_SIZE).reverse();

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs uppercase tracking-wide text-ice/45">{t.calledNumbers}</h3>
        {/* M8 (Task 2 review round 1): the bare digit has no accessible tie to
            what it counts on its own - reuse the heading's own dictionary
            string as the label rather than inventing new copy. */}
        <span aria-label={`${t.calledNumbers} ${calls.length}`} className="font-mono text-xs tabular-nums text-ice/40">
          {calls.length}
        </span>
      </div>
      {recent.length === 0 ? (
        <p className="text-xs text-ice/40">{t.noCallsYet}</p>
      ) : (
        // Fixed height + overflow-hidden: the ticker can never grow a second
        // row, so a call never moves the board.
        <ol className="flex h-8 items-center gap-1.5 overflow-hidden">
          {recent.map((number, index) => (
            <li
              key={number}
              // The newest chip drops in; the older ones fade back one step at
              // a time, so the direction of time is readable at a glance.
              style={{ opacity: 1 - index * 0.1 }}
              className={`flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                index === 0 ? "animate-call-drop bg-glacier text-frost ring-2 ring-frost/60" : "bg-white/8 text-ice/70"
              }`}
            >
              {number}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
