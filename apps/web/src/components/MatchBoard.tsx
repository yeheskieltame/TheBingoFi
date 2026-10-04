"use client";

import { useCallback, useEffect, useMemo } from "react";
import { markedCellsFor } from "@thebingofi/engine";
import type { MatchView } from "@thebingofi/protocol";
import Image from "next/image";
import { LuSparkle } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import type { SkillSelectionState } from "@/hooks/useRoom";
import { useSecondsLeft } from "@/hooks/useSecondsLeft";
import { strings } from "@/i18n";
import type { BoardSkin } from "@/lib/boardSkins";
import { eventsOfKind, type IdentifiedJuiceEvent } from "@/lib/juiceQueue";
import { displayName } from "@/lib/playerName";
import { skillCastFrom } from "@/lib/skillCast";
import BingoLetters from "@/components/BingoLetters";
import CallStamp from "@/components/match/CallStamp";
import CallTicker from "@/components/match/CallTicker";
import LineSweep from "@/components/match/LineSweep";
import SkillCastCard from "@/components/match/SkillCastCard";
import SkillHand from "@/components/match/SkillHand";

export interface MatchBoardProps {
  readonly view: MatchView;
  readonly playerId: string;
  readonly onCall: (number: number) => void;
  readonly pending: boolean;
  /** WILD_DAUB/CELL_SWAP cell selection in progress, if any - see hooks/useRoom.ts. While set, own board cells select skill targets instead of calling numbers. */
  readonly skillSelection?: SkillSelectionState | null;
  readonly onSelectSkillCell?: (index: number) => void;
  /** A skill card was played - /play/match's handleActivateSkill (arms a cell selection, or casts straight away). Omitted -> no hand is rendered. */
  readonly onActivateSkill?: (effectType: string) => void;
  /** Board-number -> owned-skill artwork (hooks/useBoardSkins.ts), empty when no skill is owned/wallet isn't connected - cosmetic only, see lib/boardSkins.ts. */
  readonly skins?: ReadonlyMap<number, BoardSkin>;
  /** In-match juice (hooks/useJuice.ts). Omitted -> the board renders exactly as it always did, just without the animations. */
  readonly juice?: MatchBoardJuice;
}

/** The slice of hooks/useJuice.ts's `Juice` this component needs: the pending moments, and a way to say one has been shown. */
export interface MatchBoardJuice {
  readonly events: readonly IdentifiedJuiceEvent[];
  readonly consume: (id: number) => void;
}

/** Stable empty queue, so `useMemo` below does not re-run on every render when no juice is wired. */
const NO_EVENTS: readonly IdentifiedJuiceEvent[] = [];

/** `daub-pop` in globals.css is 0.45s; the extra slack keeps a cell from losing the class mid-animation. */
const DAUB_ANIMATION_MS = 520;

/** Used when no juice is wired: the overlays render nothing, so nothing ever reports done. */
const noop = () => undefined;

/**
 * Keeps skinned-cell numbers legible over arbitrary artwork regardless of the
 * per-state scrim color below - number legibility is the core of the game,
 * so it's non-negotiable: a dark drop shadow plus a wider soft glow behind
 * the glyph.
 */
const SKIN_TEXT_SHADOW = "[text-shadow:0_1px_2px_rgba(0,0,0,0.85),0_0_6px_rgba(0,0,0,0.6)]";

/**
 * Dumb: the "playing" phase. The own board IS the number picker — every
 * board contains all 25 numbers, so on your turn you call by clicking an
 * unmarked cell of your own board (no separate 1-25 grid; calling an
 * already-marked-for-you number is never beneficial anyway). Line progress
 * renders as B-I-N-G-O letters (1 line = B ... 5 = BINGO).
 */
export default function MatchBoard({
  view,
  playerId,
  onCall,
  pending,
  skillSelection,
  onSelectSkillCell,
  onActivateSkill,
  skins,
  juice,
}: MatchBoardProps) {
  const locale = useLocale();
  const dict = strings[locale];
  const t = dict.play.match;
  // Indexed by a runtime effectType, so it needs the string index signature
  // the dictionary's literal shape does not carry (same pattern as SkillPanel).
  const effectNames: Record<string, string> = dict.play.skills.effectNames;
  const calledSet = new Set(view.calledNumbers);
  const isMyTurn = view.status === "in_progress" && view.currentTurnPlayerId === playerId;
  const currentTurnPlayer = view.players.find((p) => p.playerId === view.currentTurnPlayerId);
  const me = view.players.find((p) => p.playerId === playerId);
  const selecting = Boolean(skillSelection && onSelectSkillCell);

  const marks = view.board
    ? markedCellsFor(view.board, calledSet, new Set(view.ghostNumbers ?? []), view.daubedCells ?? [])
    : [];
  const canCall = isMyTurn && !selecting && !pending;

  /*
   * WHEN A SKILL MAY BE PLAYED. This is SkillPanel's old `skillsDisabled`,
   * moved here with the hand and otherwise unchanged - a pending request, not
   * my turn, a skill already awaiting a Nullify decision, or a cell selection
   * already in progress. `(skillSelection ?? null) !== null` rather than a
   * plain truthiness test so an OMITTED prop reads exactly as the `null` the
   * panel used to receive.
   *
   * It lives beside `isMyTurn`/`pending`/`view.pendingSkill` on purpose: this
   * component already holds every value the rule reads, so the rule now has
   * exactly one definition instead of two components agreeing by hand.
   */
  const skillsDisabled = pending || !isMyTurn || view.pendingSkill !== undefined || (skillSelection ?? null) !== null;

  /*
   * The three in-match animations are EVENT-driven (lib/juice.ts diffs two
   * server snapshots), not render-diffed. The old code compared this render's
   * marks against the previous render's, which cannot tell "the server just
   * marked this cell" from "this component re-rendered with a board it had
   * not shown before" (a reconnect, a remount after a phase change) - and it
   * had no signal at all for the moments that change no number: a Ghost Call
   * and a Wild Daub. Now each moment arrives once, with an id, and is dropped
   * again when it has been shown.
   *
   * The `eventsOfKind` calls below are the consumer registry for
   * lib/juiceQueue.ts's RENDERED_KINDS filter: `cells_marked`,
   * `number_called`, `lines_completed`, `skill_pending` and `skill_resolved`
   * are the only kinds that ever reach this component's `juiceEvents`,
   * because that's the only set `appendEvents` lets into the queue. Task 4:
   * add a consumer here AND a kind to RENDERED_KINDS in the same change, or
   * the new events never arrive - and, just as important, a kind added
   * WITHOUT a consumer here sits in the queue until eviction (I3).
   */
  const juiceEvents = juice?.events ?? NO_EVENTS;
  const consume = juice?.consume;
  const daubEvents = useMemo(() => eventsOfKind(juiceEvents, "cells_marked"), [juiceEvents]);
  const daubedNow = useMemo(() => new Set(daubEvents.flatMap((entry) => entry.event.indexes)), [daubEvents]);
  const callStamps = useMemo(
    () => eventsOfKind(juiceEvents, "number_called").map((entry) => ({ id: entry.id, value: entry.event.value })),
    [juiceEvents],
  );
  const sweeps = useMemo(
    () =>
      eventsOfKind(juiceEvents, "lines_completed").flatMap((entry) =>
        entry.event.lineIndexes.map((lineIndex) => ({ id: entry.id, lineIndex })),
      ),
    [juiceEvents],
  );

  /*
   * The played skill card. `view.pendingSkill` is the third input alongside
   * the two event streams, and it is what closes the card when a
   * `skill:resolved` never reaches this client - see lib/skillCast.ts's doc
   * for the rule table.
   */
  const stillPending = view.pendingSkill !== undefined;
  const cast = useMemo(
    () =>
      skillCastFrom(
        eventsOfKind(juiceEvents, "skill_pending").map((entry) => ({ id: entry.id, ...entry.event })),
        eventsOfKind(juiceEvents, "skill_resolved").map((entry) => ({ id: entry.id, ...entry.event })),
        stillPending,
      ),
    [juiceEvents, stillPending],
  );
  const castCaster = cast ? view.players.find((player) => player.playerId === cast.playerId) : undefined;
  const consumeCast = useCallback(
    (ids: readonly number[]) => {
      for (const id of ids) consume?.(id);
    },
    [consume],
  );

  // The daub is a class on a cell that is already rendered, so unlike the
  // overlays below it has no element of its own to report completion - a
  // timer retires the moment. A daub that lands while another is still
  // running shares its deadline; the animation itself has long finished by
  // then, only the (idempotent) bookkeeping is deferred.
  useEffect(() => {
    if (daubEvents.length === 0 || !consume) return;
    const timer = setTimeout(() => {
      for (const entry of daubEvents) consume(entry.id);
    }, DAUB_ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [daubEvents, consume]);

  const turnSeconds = useSecondsLeft(view.turnDeadline);

  return (
    <section className="space-y-5 rounded-3xl border border-white/10 bg-night/55 p-4 backdrop-blur-md sm:p-6">
      {/* BINGO progress = the top of the screen: biggest, highest up. */}
      <div className="flex flex-col items-center gap-3">
        <BingoLetters count={me?.lineCount ?? 0} />

        {view.status === "in_progress" && (
          <p
            role="status"
            className={`rounded-full px-5 py-2 text-center font-display text-sm font-bold transition-colors ${
              isMyTurn
                ? "bg-frost text-glacier-ink shadow-lg shadow-frost/25"
                : "border border-white/15 bg-night/50 text-ice/70"
            }`}
          >
            {isMyTurn
              ? t.yourTurn
              : `${t.waitingTurn}: ${currentTurnPlayer ? displayName(currentTurnPlayer, dict) : ""}`}
            {turnSeconds !== null && (
              <span className={`ml-2 tabular-nums ${turnSeconds <= 5 ? "text-gold-bright" : "opacity-70"}`}>
                {t.secondsLeft.replace("{seconds}", String(turnSeconds))}
              </span>
            )}
          </p>
        )}
      </div>

      {/* Own board = where numbers are called. Four cell states are clearly
          distinguished: marked (solid white), clickable on my turn (glacier
          blue + hover lift), skill target (yellow), and idle (glass). */}
      <div className="flex flex-col items-center gap-2">
        {canCall && <p className="font-display text-xs font-semibold text-glacier">{t.callHint}</p>}
        {/* Board width follows available width (cells are `aspect-square`,
            not fixed `size-*`) - with a fixed size, 5 cells + gap exceed
            small phone screens and the board gets clipped. */}
        {view.board && (
          <div className="w-full max-w-[21rem] rounded-3xl bg-night/40 p-2 ring-1 ring-white/10 sm:max-w-[24rem] sm:p-2.5">
            {/* This wrapper is exactly the grid box, so LineSweep's percentage
                geometry (lib/lineGeometry.ts) lands on the right cells. */}
            <div className="relative">
              <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
                {marks.map((marked, index) => {
                  const number = view.board![index]!;
                  const skin = skins?.get(number);
                  if (selecting) {
                    const picked = skillSelection!.cells.includes(index);
                    if (skin) {
                      return (
                        <button
                          key={index}
                          type="button"
                          aria-pressed={picked}
                          onClick={() => onSelectSkillCell!(index)}
                          title={`${t.skinLabel}: ${skin.skillName}`}
                          className={`group relative aspect-square w-full overflow-hidden rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                            picked
                              ? "-translate-y-0.5 shadow-lg shadow-amber-400/30 ring-2 ring-amber-200"
                              : "ring-1 ring-amber-300/60 hover:-translate-y-0.5"
                          }`}
                        >
                          <Image src={skin.imageUrl} alt="" fill sizes="80px" className="object-cover" />
                          <span
                            aria-hidden
                            className={`absolute inset-0 transition-colors ${
                              picked ? "bg-amber-400/80" : "bg-amber-950/35 group-hover:bg-amber-400/25"
                            }`}
                          />
                          <LuSparkle
                            aria-hidden
                            className="absolute right-1 top-1 z-20 size-2.5 text-white/85 drop-shadow sm:size-3"
                          />
                          <span
                            className={`relative z-10 ${SKIN_TEXT_SHADOW} ${picked ? "text-glacier-ink" : "text-frost"}`}
                          >
                            {number}
                          </span>
                        </button>
                      );
                    }
                    return (
                      <button
                        key={index}
                        type="button"
                        aria-pressed={picked}
                        onClick={() => onSelectSkillCell!(index)}
                        className={`aspect-square w-full rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                          picked
                            ? "-translate-y-0.5 bg-amber-400 text-glacier-ink shadow-lg shadow-amber-400/30 ring-2 ring-amber-200"
                            : "bg-white/8 text-frost ring-1 ring-amber-300/40 hover:-translate-y-0.5 hover:bg-amber-400/20"
                        }`}
                      >
                        {number}
                      </button>
                    );
                  }
                  const callable = canCall && !marked;
                  if (skin) {
                    return (
                      <button
                        key={index}
                        type="button"
                        aria-pressed={marked}
                        disabled={!callable}
                        onClick={callable ? () => onCall(number) : undefined}
                        title={`${t.skinLabel}: ${skin.skillName}`}
                        className={`group relative aspect-square w-full overflow-hidden rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                          daubedNow.has(index) ? "animate-daub" : ""
                        } ${
                          marked
                            ? "shadow-lg shadow-frost/20 ring-1 ring-frost"
                            : callable
                              ? "ring-1 ring-glacier hover:-translate-y-0.5 hover:shadow-lg hover:shadow-glacier/30"
                              : "ring-1 ring-white/10"
                        }`}
                      >
                        <Image src={skin.imageUrl} alt="" fill sizes="80px" className="object-cover" />
                        <span
                          aria-hidden
                          className={`absolute inset-0 transition-colors ${
                            marked
                              ? "bg-frost/65"
                              : callable
                                ? "bg-glacier-deep/55 group-hover:bg-glacier/65"
                                : "bg-slate-950/55"
                          }`}
                        />
                        <LuSparkle
                          aria-hidden
                          className="absolute right-1 top-1 z-20 size-2.5 text-white/85 drop-shadow sm:size-3"
                        />
                        <span
                          className={`relative z-10 ${SKIN_TEXT_SHADOW} ${
                            marked ? "text-glacier-ink" : callable ? "text-frost" : "text-ice/60"
                          }`}
                        >
                          {number}
                        </span>
                      </button>
                    );
                  }
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={marked}
                      disabled={!callable}
                      onClick={callable ? () => onCall(number) : undefined}
                      className={`aspect-square w-full rounded-xl font-display text-base font-bold transition-all sm:text-lg ${
                        daubedNow.has(index) ? "animate-daub" : ""
                      } ${
                        marked
                          ? "bg-frost text-glacier-ink shadow-lg shadow-frost/20 ring-1 ring-frost"
                          : callable
                            ? "bg-glacier-deep text-frost ring-1 ring-glacier hover:-translate-y-0.5 hover:bg-glacier hover:shadow-lg hover:shadow-glacier/30"
                            : "bg-white/6 text-ice/50 ring-1 ring-white/10"
                      }`}
                    >
                      {number}
                    </button>
                  );
                })}
              </div>
              <LineSweep lines={sweeps} onDone={consume ?? noop} />
              <CallStamp calls={callStamps} onDone={consume ?? noop} />
              {/* Above both (z-30, see the component): a skill being played is
                  the loudest thing that can happen on this board. */}
              <SkillCastCard
                cast={cast}
                name={cast ? (effectNames[cast.effectType] ?? cast.effectType) : ""}
                casterName={castCaster ? displayName(castCaster, dict) : ""}
                onDone={consumeCast}
              />
            </div>
          </div>
        )}

        {/* The hand at the board's bottom edge - close enough that a player
            deciding whether to spend a charge can see both at once, which is
            the entire point of a hand. */}
        {onActivateSkill && (
          <SkillHand loadout={view.loadout ?? []} disabled={skillsDisabled} onPlay={onActivateSkill} />
        )}
      </div>

      <CallTicker calls={view.calledNumbers} />

      <div className="space-y-1.5">
        <h3 className="text-xs uppercase tracking-wide text-ice/45">{t.playersTitle}</h3>
        <ul className="space-y-1.5">
          {view.players.map((player) => {
            const turn = player.playerId === view.currentTurnPlayerId;
            return (
              <li
                key={player.playerId}
                className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 ${
                  turn ? "animate-turn-pulse bg-white/10 ring-1 ring-frost/40" : "bg-night/40 ring-1 ring-white/8"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {turn && (
                    <span aria-hidden className="text-xs text-frost">
                      ▶
                    </span>
                  )}
                  <span
                    className={`truncate font-display text-sm font-bold ${player.forfeited ? "text-ice/40 line-through" : "text-frost"}`}
                  >
                    {displayName(player, dict)}
                  </span>
                  {player.forfeited && <span className="text-[10px] uppercase text-ice/50">{t.forfeited}</span>}
                </span>
                <BingoLetters count={player.lineCount} compact />
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
