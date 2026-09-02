"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { LuShare2 } from "react-icons/lu";

import BingoLetters from "@/components/BingoLetters";
import WinBurst from "@/components/match/WinBurst";
import { useLocale } from "@thebingofi/i18n/react";
import type { MatchEndReason } from "@thebingofi/protocol";
import { strings } from "@/i18n";
import { errorMessage, type UiError } from "@/i18n/errors";
import { eventsOfKind, type IdentifiedJuiceEvent } from "@/lib/juiceQueue";
import { displayName } from "@/lib/playerName";
import {
  COUNT_UP_MS,
  countUpSteps,
  LOSE_DIM_MS,
  LOSE_DIM_OPACITY,
  WIN_BURST_DELAY_MS,
  WIN_COUNT_UP_DELAY_MS,
  WIN_LETTER_COUNT,
  WIN_LETTER_STAGGER_MS,
  WIN_NAME_DELAY_MS,
  WIN_SEQUENCE_TOTAL_MS,
} from "@/lib/winSequence";

export interface MatchResultPlayer {
  readonly playerId: string;
  readonly nickname: string;
  /** Mirrors LobbyPlayerView/MatchPlayerPublicView (@thebingofi/protocol) - see lib/playerName.ts's displayName, used for the winner name below. */
  readonly isBot?: boolean;
  readonly botLevel?: number;
}

/**
 * The two numbers this card counts up. Both come STRAIGHT off the finished
 * MatchView (`me.lineCount`, `view.calledNumbers.length`) - the same pair
 * /play already sends to the Plaza. There is no XP or season-point figure to
 * show: nothing the server sends a client carries one (MatchEndedPayload is
 * `{ winnerId, reason? }`, QuestCompletedPayload is `{ questId, title }`), and
 * inventing one on the client would be exactly the "never invented numbers"
 * rule this app holds everywhere else. See the task report's deviations.
 */
export interface MatchResultStats {
  /** The viewer's own completed lines. */
  readonly lines: number;
  /** How many numbers the room called in total. */
  readonly calls: number;
}

/** The slice of hooks/useJuice.ts's `Juice` this component needs - same shape MatchBoard takes. */
export interface MatchResultJuice {
  readonly events: readonly IdentifiedJuiceEvent[];
  readonly consume: (id: number) => void;
}

export interface MatchResultProps {
  readonly winnerId: string | null;
  readonly reason?: MatchEndReason;
  readonly players: readonly MatchResultPlayer[];
  /** The viewer, so the card knows whether this is a win or a defeat. Omitted -> neither, and the card stays in its settled state. */
  readonly viewerPlayerId?: string | null;
  /** Real end-of-match numbers to count up. Omitted -> no stat row. */
  readonly stats?: MatchResultStats;
  /**
   * The juice queue (hooks/useJuice.ts). The `match_won` event in it is what
   * STARTS the sequence; without it (a reconnect straight into a finished
   * room, say) the card renders complete and still, which is also exactly
   * what reduced motion gets.
   */
  readonly juice?: MatchResultJuice;
  readonly onBackToLanding: () => void;
  readonly onPlayAgain?: () => void;
  /**
   * "Share to Plaza" (CONCEPT.md §7.4b) - present only when the caller has
   * real match data to build a `result` PlazaAttachment from (see
   * app/play/page.tsx's handleShareToPlaza: winnerId must be non-null, i.e.
   * an organically completed match, not a cancelled one). Omitted entirely
   * -> no button, same optional-prop pattern as `onPlayAgain`.
   */
  readonly onShareToPlaza?: () => void;
  /** hooks/usePlazaShare.ts's `sharing` - disables the button and swaps its label while the plaza:send ack is in flight. */
  readonly sharePending?: boolean;
  /** hooks/usePlazaShare.ts's `error` - shown inline rather than swallowed, same as every other error banner in this app. Localized via i18n/errors.ts's errorMessage against the FULL dictionary (not just `t` above). */
  readonly shareError?: UiError | null;
}

/** Every MatchEndReason -> its dictionary key. Exhaustive by type, so `reason` always resolves to a localized sentence - there is no raw-identifier fallback to render. */
const REASON_KEY: Record<MatchEndReason, "reasonPlayerLeft" | "reasonPlayerDisconnected"> = {
  player_left: "reasonPlayerLeft",
  player_disconnected: "reasonPlayerDisconnected",
};

const NO_EVENTS: readonly IdentifiedJuiceEvent[] = [];

/**
 * Dumb: the match:ended screen - winner (or the reason the match was
 * cancelled), rematch, and the way back home.
 *
 * Built as a moment, not just a notification (BRIEF.md §4 P1: "A win/lose
 * screen worth screenshotting."): the panel enters with a spring, the
 * B-I-N-G-O letters light up in full, the winner's name becomes the biggest
 * element. A cancelled match doesn't get the celebration treatment - nobody
 * won there.
 *
 * Phase 8 adds the sequence on top of that still card, driven entirely by
 * timers off the `match_won` juice event (lib/juice.ts) - see the timeline in
 * lib/winSequence.ts:
 *
 *  - I WON: the five letters cascade (120ms apart, each playing the existing
 *    `letter-pop`), then the `win-burst` ring and 48 particles fire, the
 *    winner's name springs in, and the stats count up over 800ms.
 *  - I LOST: quiet. The card rises as it always did under a night wash that
 *    lifts over 700ms; the winner's name and their full BINGO are shown at
 *    once, and nothing bursts.
 *
 * The `win`/`lose` note is NOT played here - it comes from the one sound
 * table in lib/juiceQueue.ts (`soundsFor`), which is what makes it fire
 * exactly once under StrictMode and re-renders.
 *
 * The card is CORRECT before any of it starts: with no event, with reduced
 * motion, or if every timer were dropped on the floor, what renders is the
 * settled card with all five letters and the final numbers.
 */
export default function MatchResult({
  winnerId,
  reason,
  players,
  viewerPlayerId,
  stats,
  juice,
  onBackToLanding,
  onPlayAgain,
  onShareToPlaza,
  sharePending,
  shareError,
}: MatchResultProps) {
  const locale = useLocale();
  const dict = strings[locale];
  const t = dict.play.result;
  const reduceMotion = useReducedMotion();
  const winner = winnerId ? players.find((p) => p.playerId === winnerId) : undefined;
  const reasonKey = reason ? REASON_KEY[reason] : undefined;
  const iWon = winnerId !== null && viewerPlayerId != null && winnerId === viewerPlayerId;

  const events = juice?.events ?? NO_EVENTS;
  const consume = juice?.consume;
  // There is only ever one `match_won` per match (diffJuice emits it when
  // `winnerId` first appears), so the first is the only one.
  const winEventId = useMemo(() => eventsOfKind(events, "match_won")[0]?.id, [events]);

  /*
   * The whole sequence's state, in one render-phase adjustment rather than an
   * effect - the "storing information from previous renders" pattern from
   * react.dev, the same one BingoLetters uses. Arming in an effect would show
   * one committed frame of the settled card before the cascade could reset
   * it; arming here means the very first render that can see the event
   * already renders its starting state.
   *
   * `armedFor` also latches the decision: the event is consumed when the
   * sequence ENDS, and `celebrating` must not fall back to `false` at that
   * moment and yank the burst off screen.
   */
  const [armedFor, setArmedFor] = useState<number | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [dimming, setDimming] = useState(false);
  const [lit, setLit] = useState(WIN_LETTER_COUNT);
  const [burst, setBurst] = useState(false);
  const [shownLines, setShownLines] = useState(stats?.lines ?? 0);
  const [shownCalls, setShownCalls] = useState(stats?.calls ?? 0);

  if (winEventId !== undefined && armedFor !== winEventId) {
    const celebrate = iWon && reduceMotion !== true;
    setArmedFor(winEventId);
    setCelebrating(celebrate);
    // The defeat's dim is the only motion a loss gets, and it is skipped
    // under reduced motion like everything else.
    setDimming(!iWon && winnerId !== null && reduceMotion !== true);
    setLit(celebrate ? 0 : WIN_LETTER_COUNT);
    setShownLines(celebrate ? 0 : (stats?.lines ?? 0));
    setShownCalls(celebrate ? 0 : (stats?.calls ?? 0));
  }

  const lines = stats?.lines ?? 0;
  const calls = stats?.calls ?? 0;

  useEffect(() => {
    if (armedFor === null) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, run: () => void) => timers.push(setTimeout(run, ms));

    if (celebrating) {
      // B, I, N, G, O - stepping BingoLetters' own `count` rather than
      // reimplementing it, so each letter plays the very same `letter-pop`
      // it plays mid-match, and the accessible "n/5 BINGO" label the
      // component already carries stays truthful the whole way up.
      for (let step = 1; step <= WIN_LETTER_COUNT; step += 1) {
        at((step - 1) * WIN_LETTER_STAGGER_MS, () => setLit(step));
      }
      at(WIN_BURST_DELAY_MS, () => setBurst(true));
      for (const tick of countUpSteps(0, lines, COUNT_UP_MS)) {
        at(WIN_COUNT_UP_DELAY_MS + tick.atMs, () => setShownLines(tick.value));
      }
      for (const tick of countUpSteps(0, calls, COUNT_UP_MS)) {
        at(WIN_COUNT_UP_DELAY_MS + tick.atMs, () => setShownCalls(tick.value));
      }
    }

    // "I have shown this one" - at the END of the sequence, not at its start:
    // the queue entry is what keeps `celebrating` true, and consuming early
    // would take the burst down with it. A card that plays nothing (a defeat,
    // reduced motion, a reconnect) retires the event on the next tick so it
    // never rides into the next match.
    at(celebrating ? WIN_SEQUENCE_TOTAL_MS : 0, () => consume?.(armedFor));

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [armedFor, celebrating, lines, calls, consume]);

  return (
    <motion.section
      initial={{ opacity: 0, scale: 0.92, y: 16 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 26 }}
      className={`relative overflow-hidden rounded-3xl border p-5 text-center backdrop-blur-md sm:p-8 ${
        winnerId ? "border-frost/30 bg-gradient-to-b from-glacier-deep/50 to-night" : "border-white/10 bg-night/60"
      }`}
    >
      {winnerId && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-24 h-48 bg-frost/20 blur-3xl" />
      )}

      {/*
       * The defeat's whole treatment: a night wash over the rising card that
       * lifts in 700ms. It only darkens - the winner's name and their BINGO
       * stay readable underneath the entire time (the plan's readability
       * rule), which is the point: a loss should still show you what beat you.
       */}
      {dimming && (
        <motion.div
          aria-hidden
          initial={{ opacity: LOSE_DIM_OPACITY }}
          animate={{ opacity: 0 }}
          transition={{ duration: LOSE_DIM_MS / 1000, ease: "easeOut" }}
          onAnimationComplete={() => setDimming(false)}
          className="pointer-events-none absolute inset-0 z-10 bg-night"
        />
      )}

      {burst && <WinBurst onDone={() => setBurst(false)} />}

      <div className="relative space-y-5">
        <h2 className="font-display text-xl font-bold uppercase tracking-[0.15em] text-frost/70 sm:text-2xl sm:tracking-[0.2em]">
          {t.title}
        </h2>

        {winnerId ? (
          <>
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.12, type: "spring", stiffness: 300, damping: 18 }}
              className="flex justify-center"
            >
              <BingoLetters count={lit} />
            </motion.div>

            <div className="space-y-1">
              <p className="text-xs uppercase tracking-wide text-ice/45">{t.winner}</p>
              <motion.p
                // The name is the biggest element on the card, so it lands
                // last - after the letters and the burst have made room for
                // it. Nothing to animate when there is no sequence.
                initial={celebrating ? { scale: 0.7, opacity: 0 } : false}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: WIN_NAME_DELAY_MS / 1000, type: "spring", stiffness: 260, damping: 16 }}
                className="break-words font-display text-2xl font-bold text-frost sm:text-4xl"
              >
                {winner ? displayName(winner, dict) : winnerId}
              </motion.p>
            </div>

            {stats && iWon && (
              /*
               * Real numbers off the finished MatchView, counting up in
               * `tabular-nums` so the digits do not jitter as they change.
               * See MatchResultStats for why these two and not XP.
               *
               * WINNER'S CARD ONLY, and not out of tact: everything else on
               * this card - the five letters, the name - describes the
               * WINNER, while `lines` is the VIEWER's own count. When those
               * are the same person the card reads as one statement; on a
               * defeat "BINGO ... Bot Lv10 ... LINES 2" reads as a claim
               * about the bot, which would be false. A defeat gets the quiet
               * card the plan asks for instead.
               */
              <dl className="flex justify-center gap-8">
                <div className="space-y-0.5">
                  <dt className="text-xs uppercase tracking-wide text-ice/45">{dict.play.match.lines}</dt>
                  <dd className="font-display text-2xl font-bold tabular-nums text-frost">{shownLines}</dd>
                </div>
                <div className="space-y-0.5">
                  <dt className="text-xs uppercase tracking-wide text-ice/45">{dict.play.match.calledNumbers}</dt>
                  <dd className="font-display text-2xl font-bold tabular-nums text-frost">{shownCalls}</dd>
                </div>
              </dl>
            )}
          </>
        ) : (
          <p className="text-sm text-ice/60">
            {t.noWinner}
            {reasonKey ? ` · ${t[reasonKey]}` : ""}
          </p>
        )}

        <div className="flex flex-wrap justify-center gap-2 pt-1">
          {onPlayAgain && (
            <button
              type="button"
              onClick={onPlayAgain}
              className="rounded-full bg-glacier-deep px-8 py-2.5 font-display text-base font-bold text-frost shadow-lg shadow-glacier-deep/40 transition-colors hover:bg-glacier"
            >
              {t.playAgain}
            </button>
          )}
          <button
            type="button"
            onClick={onBackToLanding}
            className="rounded-full border border-white/15 px-6 py-2.5 font-display text-base font-semibold text-ice transition-colors hover:border-white/35 hover:text-frost"
          >
            {strings[locale].common.back}
          </button>
          {onShareToPlaza && (
            <button
              type="button"
              onClick={onShareToPlaza}
              disabled={sharePending}
              className="inline-flex items-center gap-1.5 rounded-full border border-glacier/50 bg-glacier/10 px-6 py-2.5 font-display text-base font-semibold text-frost transition-colors hover:border-frost/60 hover:bg-glacier/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LuShare2 aria-hidden className="size-4" />
              {sharePending ? t.sharingToPlaza : t.shareToPlaza}
            </button>
          )}
        </div>

        {shareError && (
          <p role="alert" className="text-sm text-red-300">
            {t.shareToPlazaError}: {errorMessage(dict, shareError.code, shareError.message)}
          </p>
        )}
      </div>
    </motion.section>
  );
}
