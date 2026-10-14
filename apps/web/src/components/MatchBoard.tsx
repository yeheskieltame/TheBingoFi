"use client";

import { useCallback, useEffect, useMemo } from "react";
import { CELL_SWAP, markedCellsFor, NULLIFY, skillNumber, type SkillInstance, WILD_DAUB } from "@thebingofi/engine";
import type { MatchView } from "@thebingofi/protocol";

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
import Tile3D from "@/components/match/Tile3D";
import Tilt3D from "@/components/Tilt3D";

export interface MatchBoardProps {
  readonly view: MatchView;
  readonly playerId: string;
  readonly onCall: (number: number) => void;
  readonly pending: boolean;
  /** CELL_SWAP cell selection in progress, if any - see hooks/useRoom.ts. While set, own board cells select skill targets instead of calling numbers. */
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
  const castEffects: Record<string, string> = dict.play.skills.castEffects;
  const calledSet = new Set(view.calledNumbers);
  const isMyTurn = view.status === "in_progress" && view.currentTurnPlayerId === playerId;
  const currentTurnPlayer = view.players.find((p) => p.playerId === view.currentTurnPlayerId);
  const me = view.players.find((p) => p.playerId === playerId);
  const selecting = Boolean(skillSelection && onSelectSkillCell);

  const marks = view.board
    ? markedCellsFor(view.board, calledSet, new Set(view.ghostNumbers ?? []), view.daubedCells ?? [])
    : [];
  const canCall = isMyTurn && !selecting && !pending;
  /** Numbers a Ghost Call took - nobody can call them any more. */
  const locked = new Set(view.lockedNumbers ?? []);
  /** Numbers on an opponent's unplayed skill card - only they can use them. */
  const reserved = new Set(view.reservedNumbers ?? []);
  /** A card whose number gives it nothing to do right now (already marked / already called) - the server would refuse it. */
  const skillBlocked = (instance: SkillInstance): boolean => {
    const n = skillNumber(instance);
    if (instance.effectType === CELL_SWAP || instance.effectType === NULLIFY) return false;
    if (instance.effectType === WILD_DAUB) return marks[view.board?.indexOf(n) ?? -1] ?? true;
    return calledSet.has(n) || locked.has(n);
  };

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
    <section className="relative space-y-5">
      {/* The stage's backdrop: BINGO as giant ghost type behind the board,
          lighting up gilt one letter per completed line. */}
      <div className="pointer-events-none absolute inset-x-0 -top-2 flex justify-center">
        <BingoLetters count={me?.lineCount ?? 0} ghost />
      </div>

      <div className="relative flex flex-col items-center gap-3 pt-[clamp(3rem,9vw,8.5rem)]">
        {view.status === "in_progress" && (
          <p
            role="status"
            className={`rounded-full px-6 py-2 text-center font-display text-sm font-bold transition-colors ${
              isMyTurn ? "gilt-plaque text-gold-bright" : "bg-card text-cream-muted ring-1 ring-gold/20"
            }`}
          >
            {isMyTurn
              ? t.yourTurn
              : `${t.waitingTurn}: ${currentTurnPlayer ? displayName(currentTurnPlayer, dict) : ""}`}
            {turnSeconds !== null && (
              <span className={`ml-2 tabular-nums ${turnSeconds <= 5 ? "text-red-300" : "opacity-70"}`}>
                {t.secondsLeft.replace("{seconds}", String(turnSeconds))}
              </span>
            )}
          </p>
        )}
        {canCall && <p className="font-display text-xs font-semibold text-gold">{t.callHint}</p>}
      </div>

      <div className="relative flex flex-col items-center gap-2">
        {/* The tray: a thick gilt-edged slab lying back like a table top,
            swaying after the pointer (components/Tilt3D.tsx). Its width
            follows available width (cells are `aspect-square`) so 5 cells
            never clip on a small phone. */}
        {view.board && (
          <Tilt3D
            track="window"
            baseX={16}
            maxY={6}
            maxX={4}
            depth={12}
            radius="rounded-[1.6rem]"
            className="w-full max-w-[21rem] sm:max-w-[25rem]"
          >
            <div className="rounded-[1.6rem] bg-card p-2.5 shadow-[inset_0_1px_0_rgb(239_217_160/0.25),inset_0_0_0_1.5px_rgb(198_160_84/0.55),0_40px_60px_-30px_rgb(0_0_0/0.9)] [transform-style:preserve-3d] sm:p-3">
              {/* This wrapper is exactly the grid box, so LineSweep's percentage
                  geometry (lib/lineGeometry.ts) lands on the right cells. */}
              <div className="relative [transform-style:preserve-3d]">
                <div
                  data-tour="match-board"
                  className="grid grid-cols-5 gap-1.5 [transform-style:preserve-3d] sm:gap-2"
                >
                  {marks.map((marked, index) => {
                    const number = view.board![index]!;
                    const skin = skins?.get(number);
                    const title = skin ? `${t.skinLabel}: ${skin.skillName}` : undefined;
                    if (selecting) {
                      const picked = skillSelection!.cells.includes(index);
                      return (
                        <Tile3D
                          key={index}
                          number={number}
                          marked={marked}
                          skin={skin}
                          title={title}
                          tone={picked ? "picked" : "target"}
                          aria-pressed={picked}
                          onClick={() => onSelectSkillCell!(index)}
                        />
                      );
                    }
                    const isLocked = !marked && locked.has(number);
                    const isReserved = !marked && !isLocked && reserved.has(number);
                    const callable = canCall && !marked && !isLocked && !isReserved;
                    return (
                      <Tile3D
                        key={index}
                        number={number}
                        marked={marked}
                        skin={skin}
                        title={isLocked ? t.lockedCell : isReserved ? t.reservedCell : title}
                        tone={callable ? "live" : "idle"}
                        className={`${daubedNow.has(index) ? "animate-daub" : ""} ${isLocked || isReserved ? "opacity-35 grayscale" : ""}`}
                        aria-pressed={marked}
                        disabled={!callable}
                        onClick={callable ? () => onCall(number) : undefined}
                      />
                    );
                  })}
                </div>
                {/* Overlays float above the tiles: in a 3D context, depth (not
                    z-index) decides what paints on top. */}
                <div className="pointer-events-none absolute inset-0 [transform:translateZ(28px)]">
                  <LineSweep lines={sweeps} onDone={consume ?? noop} />
                  <CallStamp calls={callStamps} onDone={consume ?? noop} />
                  {/* Above both (z-30, see the component): a skill being played is
                      the loudest thing that can happen on this board. */}
                  <SkillCastCard
                    cast={cast}
                    name={cast ? (effectNames[cast.effectType] ?? cast.effectType) : ""}
                    casterName={castCaster ? displayName(castCaster, dict) : ""}
                    caption={
                      cast
                        ? (cast.outcome === "nullified"
                            ? dict.play.skills.castNullified
                            : (castEffects[cast.effectType] ?? "")
                          ).replace("{who}", castCaster ? displayName(castCaster, dict) : "")
                        : ""
                    }
                    onDone={consumeCast}
                  />
                </div>
              </div>
            </div>
          </Tilt3D>
        )}

        {/* The hand at the board's bottom edge - close enough that a player
            deciding whether to spend a charge can see both at once, which is
            the entire point of a hand. */}
        {onActivateSkill && (
          <SkillHand
            loadout={view.loadout ?? []}
            disabled={skillsDisabled}
            isBlocked={skillBlocked}
            onPlay={onActivateSkill}
          />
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
                  turn ? "animate-turn-pulse bg-card-raised ring-1 ring-gold/60" : "bg-card ring-1 ring-gold/12"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {turn && (
                    <span aria-hidden className="text-xs text-gold">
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
                {/* A forfeited seat's board keeps getting marked; its lines stop meaning anything. */}
                {!player.forfeited && <BingoLetters count={player.lineCount} compact />}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
