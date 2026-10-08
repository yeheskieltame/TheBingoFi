"use client";

import { useLocale } from "@thebingofi/i18n/react";

import { strings } from "@/i18n";

export interface CallTickerProps {
  /** The match-wide called numbers, oldest first (MatchView.calledNumbers). */
  readonly calls: readonly number[];
}

/** How many calls stay on the ticker. Enough to see the run of the turn, few enough to never wrap. */
const CALL_TICKER_SIZE = 8;

/** A lit gold sphere: the highlight up-left, the metal rolling off into its own shadow. */
const BALL = "radial-gradient(circle at 32% 28%, #fff7dc 0%, #efd9a0 18%, #c6a054 52%, #6e5418 100%)";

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
        <ol className="flex h-10 items-center gap-1.5 overflow-hidden">
          {recent.map((number, index) => (
            <li
              key={number}
              // The newest ball drops in; the older ones fade back one step at
              // a time, so the direction of time is readable at a glance.
              style={{ opacity: 1 - index * 0.1, background: BALL }}
              className={`grid shrink-0 place-items-center rounded-full shadow-[inset_-2px_-3px_6px_rgb(0_0_0/0.35),0_4px_8px_-2px_rgb(0_0_0/0.6)] ${
                index === 0 ? "animate-call-drop size-10" : "size-8"
              }`}
            >
              {/* A real bingo ball: the number sits on an ivory disc. */}
              <span className="grid size-[62%] place-items-center rounded-full bg-cream font-mono text-xs font-bold tabular-nums text-hall-deep">
                {number}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
