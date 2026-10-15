"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { LuShare2 } from "react-icons/lu";

import BingoLetters from "@/components/BingoLetters";
import FilmOverlay from "@/components/FilmOverlay";
import Tile3D from "@/components/match/Tile3D";
import WinBurst from "@/components/match/WinBurst";
import GiltButton from "@/components/ornament/GiltButton";
import Tilt3D from "@/components/Tilt3D";
import { useLocale } from "@thebingofi/i18n/react";
import type { MatchEndReason } from "@thebingofi/protocol";
import { strings } from "@/i18n";
import { errorMessage, type UiError } from "@/i18n/errors";
import { eventsOfKind, type IdentifiedJuiceEvent } from "@/lib/juiceQueue";
import { displayName } from "@/lib/playerName";
import { resultReasonKey } from "@/lib/resultReason";
import {
  type ArmedWinSequence,
  LOSE_DIM_MS,
  LOSE_DIM_OPACITY,
  scheduleWinSequence,
  WIN_LETTER_COUNT,
  WIN_NAME_DELAY_MS,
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
 * MatchView (`me.lineCount`, called plus Ghost-Called numbers) - the same pair
 * /play/match already sends to the Clubhouse. There is no XP or season-point figure to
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
/** The viewer's own final board: numbers in cell order and which cells ended up daubed. */
export interface MatchResultBoard {
  readonly numbers: readonly number[];
  readonly marked: readonly boolean[];
}

export interface MatchResultJuice {
  readonly events: readonly IdentifiedJuiceEvent[];
  readonly consume: (id: number) => void;
}

export interface MatchResultProps {
  readonly winnerId: string | null;
  readonly reason?: MatchEndReason;
  /** The viewer completed BINGO on the winning call too and lost the tie (match:ended's `tiedWith`). */
  readonly tieLost?: boolean;
  readonly players: readonly MatchResultPlayer[];
  /** The viewer, so the card knows whether this is a win or a defeat. Omitted -> neither, and the card stays in its settled state. */
  readonly viewerPlayerId?: string | null;
  /** Real end-of-match numbers to count up. Omitted -> no stat row. */
  readonly stats?: MatchResultStats;
  /** Omitted (no board in the finished view) -> no tray. */
  readonly board?: MatchResultBoard;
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
   * "Share to Clubhouse" (docs/social-growth.mdx; née Plaza) - present only when the caller has
   * real match data to build a `result` PlazaAttachment from (see
   * app/play/match/page.tsx's handleShareToPlaza: winnerId must be non-null, i.e.
   * an organically completed match, not a cancelled one). Omitted entirely
   * -> no button, same optional-prop pattern as `onPlayAgain`.
   */
  readonly onShareToPlaza?: () => void;
  /** hooks/usePlazaShare.ts's `sharing` - disables the button and swaps its label while the plaza:send ack is in flight. */
  readonly sharePending?: boolean;
  /** hooks/usePlazaShare.ts's `error` - shown inline rather than swallowed, same as every other error banner in this app. Localized via i18n/errors.ts's errorMessage against the FULL dictionary (not just `t` above). */
  readonly shareError?: UiError | null;
}

const NO_EVENTS: readonly IdentifiedJuiceEvent[] = [];

/** Back / Share: quiet gilt-ringed pills beside the one plaque (Play Again). */
const SECONDARY_CLASS =
  "rounded-full px-6 py-2.5 font-display text-sm font-semibold text-cream-muted ring-1 ring-gold/30 transition-colors hover:text-cream hover:ring-gold/70";

/** The tray's flip cascade waits for the card's own entrance spring to settle. */
const BOARD_REVEAL_MS = 450;

/**
 * Dumb: the match:ended screen - winner (or the reason the match was
 * cancelled), rematch, and the way back home.
 *
 * Built as a moment, not just a notification - a win/lose screen worth
 * screenshotting: the panel enters with a spring, the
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
  tieLost,
  players,
  viewerPlayerId,
  stats,
  board,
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
  const reasonKey = resultReasonKey(reason, winnerId, viewerPlayerId);
  const iWon = winnerId !== null && viewerPlayerId != null && winnerId === viewerPlayerId;

  const events = juice?.events ?? NO_EVENTS;
  const consume = juice?.consume;
  // The NEWEST `match_won`, not the first (`.at(-1)`, not `[0]`) - the
  // belt-and-braces half of the Task 4 review round 1 C1 fix. juiceQueue.ts's
  // `leavesFinishedPhase` retires a `match_won` the moment the phase leaves
  // `finished`, so at most one should ever be queued - but this selector must
  // still never be able to arm on a leaked older id if that retirement were
  // ever bypassed.
  const wonEvents = useMemo(() => eventsOfKind(events, "match_won"), [events]);
  const winEventId = wonEvents.at(-1)?.id;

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

  const [filmDone, setFilmDone] = useState(false);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), BOARD_REVEAL_MS);
    return () => clearTimeout(timer);
  }, []);

  const lines = stats?.lines ?? 0;
  const calls = stats?.calls ?? 0;

  /*
   * What the effect below schedules from - captured HERE, at arm time, in
   * the SAME render-phase block that sets `armedFor`, not read live when the
   * effect fires (Task 4 review round 1, I1). `lines`/`calls` are values, not
   * object identity, so an effect that closed over them directly had no way
   * to tell "the value armed with" from "whatever is in scope when it
   * happens to re-run" - a single late `match:state` during the celebration
   * window could have restarted the whole timeline from t=0. `armed` only
   * ever changes together with `armedFor` (both set inside the same `if`
   * below), so listing it as a dependency below cannot reintroduce that: a
   * `stats` prop changing on its own no longer has anything to reach.
   *
   * A plain `useRef` mutated during render would do the same job, but this
   * codebase's lint config (`react-hooks/refs`) forbids writing `.current`
   * outside an effect/handler - `useState` is the sanctioned way to stash a
   * render-phase snapshot here, same as every other piece of this sequence's
   * state.
   */
  const [armed, setArmed] = useState<ArmedWinSequence & { readonly staleWonIds: readonly number[] }>({
    celebrating: false,
    lines: 0,
    calls: 0,
    // Any match_won OTHER than the one that just armed is stale by
    // construction - retired in the effect below too (C1's remedy 2), even
    // though `leavesFinishedPhase` (juiceQueue.ts) should already have
    // dropped it from the queue before it could ever reach this block.
    staleWonIds: [],
  });

  if (winEventId !== undefined && armedFor !== winEventId) {
    const celebrate = iWon && reduceMotion !== true;
    setArmedFor(winEventId);
    setCelebrating(celebrate);
    // The defeat's dim is the only motion a loss gets, and it is skipped
    // under reduced motion like everything else - and it never plays without
    // a known viewer (M2): `viewerPlayerId` omitted means neither win nor
    // loss, per this component's own doc comment above, not the defeat
    // treatment `iWon === false` would otherwise imply.
    setDimming(viewerPlayerId != null && !iWon && winnerId !== null && reduceMotion !== true);
    setLit(celebrate ? 0 : WIN_LETTER_COUNT);
    setShownLines(celebrate ? 0 : (stats?.lines ?? 0));
    setShownCalls(celebrate ? 0 : (stats?.calls ?? 0));
    setArmed({
      celebrating: celebrate,
      lines,
      calls,
      staleWonIds: wonEvents.filter((entry) => entry.id !== winEventId).map((entry) => entry.id),
    });
  }

  useEffect(() => {
    if (armedFor === null) return;
    for (const staleId of armed.staleWonIds) consume?.(staleId);

    // "I have shown this one" - at the END of the sequence, not at its start:
    // the queue entry is what keeps `celebrating` true, and consuming early
    // would take the burst down with it. A card that plays nothing (a defeat,
    // reduced motion, a reconnect) retires the event on the next tick so it
    // never rides into the next match. scheduleWinSequence (lib/winSequence.ts)
    // owns the timers now; this effect only supplies the captured `armed`
    // snapshot and the setters.
    return scheduleWinSequence(armed, {
      setLit,
      setBurst,
      setShownLines,
      setShownCalls,
      consume: () => consume?.(armedFor),
    });
  }, [armedFor, armed, consume]);

  // The ghost word behind the result is the winner's BINGO for the winner
  // (lighting up with the cascade) and stays dark for everyone who lost.
  const ghostCount = winnerId && (iWon || viewerPlayerId == null) ? lit : 0;
  const headline = !winnerId ? t.noWinner : iWon ? t.victory : viewerPlayerId != null ? t.defeat : t.title;

  return (
    <motion.section
      initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 16 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 26 }}
      className="relative pb-6 text-center"
    >
      {/* The defeat's dim: one quick dip toward the night, then it fades out. */}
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

      {/* A win opens on the victory film, full screen over the match (a
          portal: the phase wrapper's transform would trap a fixed overlay).
          The cascade runs underneath, so the card is lit when it fades. */}
      {celebrating &&
        !filmDone &&
        createPortal(
          <FilmOverlay
            src="/video/victory-angel.mp4"
            poster="/video/victory-angel-poster.webp"
            onDone={() => setFilmDone(true)}
          />,
          document.body,
        )}

      <div className="relative flex flex-col items-center gap-6">
        {/* The giant BINGO is the result's centrepiece (in flow here, not a
            backdrop): the winner's letters light up gilt with the cascade,
            and the verdict hangs under it as a plaque - the profile's LEVEL
            plaque, after the same Robot Battle Arena reference. */}
        <div className="flex flex-col items-center [--ghost-size:clamp(76px,14vw,200px)]">
          <p className="font-regal text-[10px] font-bold uppercase tracking-[0.3em] text-gold">{t.title}</p>
          <BingoLetters count={ghostCount} ghost />
          <motion.h2
            initial={reduceMotion ? false : { scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.12, type: "spring", stiffness: 300, damping: 18 }}
            className={`-mt-1 px-5 py-1 font-regal text-xl font-bold uppercase tracking-[0.45em] sm:text-2xl ${
              iWon ? "bg-[image:var(--gradient-gilt)] text-hall-deep" : "bg-card-raised text-cream ring-1 ring-gold/30"
            }`}
          >
            {headline}
          </motion.h2>
          {reasonKey && <p className="mt-2 text-sm text-cream-muted">{t[reasonKey]}</p>}
          {tieLost && !iWon && <p className="mt-2 max-w-sm text-sm text-cream-muted">{t.tieLost}</p>}
        </div>

        {winnerId && !iWon && (
          <div className="space-y-1">
            <p className="font-regal text-[10px] font-bold uppercase tracking-[0.3em] text-gold">{t.winner}</p>
            <motion.p
              initial={celebrating ? { scale: 0.7, opacity: 0 } : false}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: WIN_NAME_DELAY_MS / 1000, type: "spring", stiffness: 260, damping: 16 }}
              className="break-words font-regal text-2xl font-bold text-cream sm:text-3xl"
            >
              {winner ? displayName(winner, dict) : winnerId}
            </motion.p>
          </div>
        )}

        {/* The board the match was played on, on the same 3D tray - its
            daubed cells turn over to gold one after another. Decorative: the
            outcome is all in the text around it. */}
        {board && (
          <div aria-hidden className="w-full max-w-[15rem] sm:max-w-[17rem]">
            <Tilt3D baseX={16} maxY={8} maxX={6} depth={10} radius="rounded-[1.3rem]">
              <div className="rounded-[1.3rem] bg-card p-2 shadow-[inset_0_1px_0_rgb(239_217_160/0.25),inset_0_0_0_1.5px_rgb(198_160_84/0.55),0_40px_60px_-30px_rgb(0_0_0/0.9)] [transform-style:preserve-3d]">
                <div className="grid grid-cols-5 gap-1 text-sm [transform-style:preserve-3d] sm:gap-1.5">
                  {board.numbers.map((number, index) => (
                    <Tile3D
                      key={index}
                      number={number}
                      tone="idle"
                      marked={revealed && (board.marked[index] ?? false)}
                      disabled
                      tabIndex={-1}
                      className="text-sm!"
                      style={{ "--tile-delay": `${index * 45}ms` } as React.CSSProperties}
                    />
                  ))}
                </div>
              </div>
            </Tilt3D>
          </div>
        )}

        {/* A defeat shows the same two numbers, settled: only a win counts them up. */}
        {stats && (
          <dl className="flex items-stretch justify-center gap-8">
            <div className="space-y-1">
              <dt className="font-regal text-[10px] font-bold uppercase tracking-[0.3em] text-gold">
                {dict.play.match.lines}
              </dt>
              <dd className="font-regal text-4xl font-bold tabular-nums text-cream">
                {iWon ? shownLines : stats.lines}
              </dd>
            </div>
            <span
              aria-hidden
              className="w-px bg-[linear-gradient(180deg,transparent,rgb(198_160_84/0.5),transparent)]"
            />
            <div className="space-y-1">
              <dt className="font-regal text-[10px] font-bold uppercase tracking-[0.3em] text-gold">
                {dict.play.match.calledNumbers}
              </dt>
              <dd className="font-regal text-4xl font-bold tabular-nums text-cream">
                {iWon ? shownCalls : stats.calls}
              </dd>
            </div>
          </dl>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {onPlayAgain && (
            <GiltButton type="button" onClick={onPlayAgain} className="px-7 py-3">
              {t.playAgain}
            </GiltButton>
          )}
          {onShareToPlaza && (
            <button
              type="button"
              onClick={onShareToPlaza}
              disabled={sharePending}
              className={`inline-flex items-center gap-2 ${SECONDARY_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <LuShare2 aria-hidden className="size-4" />
              {sharePending ? t.sharingToPlaza : t.shareToPlaza}
            </button>
          )}
          <button type="button" onClick={onBackToLanding} className={SECONDARY_CLASS}>
            {strings[locale].common.back}
          </button>
        </div>

        {shareError && (
          <p role="alert" className="text-sm text-red-300">
            {/* A failure with no code is a raw English diagnostic: the localized line alone is shown then. */}
            {shareError.code
              ? `${t.shareToPlazaError}: ${errorMessage(dict, shareError.code, shareError.message)}`
              : t.shareToPlazaError}
          </p>
        )}
      </div>
    </motion.section>
  );
}
