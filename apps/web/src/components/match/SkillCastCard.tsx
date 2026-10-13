"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { SKILL_ART, SkillArt } from "@thebingofi/ui";

import { skillCastKey, type SkillCast } from "@/lib/skillCast";

export interface SkillCastCardProps {
  /** What the board should be showing, from lib/skillCast.ts. `null` renders nothing. */
  readonly cast: SkillCast | null;
  /** The played skill's display name (the dictionary's Latin effectName). */
  readonly name: string;
  /** Who played it, already resolved to a display name by the parent. */
  readonly casterName: string;
  /** What the skill just did, in words ("Bot marks a cell without a call", "Nullified!"). */
  readonly caption: string;
  /** Called with every juice event id the card stood for, once it has finished leaving. */
  readonly onDone: (ids: readonly number[]) => void;
}

/** The plan's card spring. */
const CARD_SPRING = { type: "spring", stiffness: 120, damping: 20 } as const;

/**
 * Where the card starts its flight, measured DOWN from the board's centre -
 * roughly where the hand sits (MatchBoard renders SkillHand directly under
 * the grid, so the hand's cards are about one half-board plus the hand's own
 * height below this overlay's centre).
 */
const FLIGHT_FROM_Y_PX = 210;

/** How long the outcome is held at full strength before the card leaves. */
const SETTLE_MS = 1600;

/** The leaving animation itself - a smashed card takes slightly longer than one that simply worked. */
const EXIT_MS = 340;

/**
 * How faint the card goes once it has landed and the Nullify window is still
 * open. The window can run for 15s, and the plan's readability rule is that
 * an overlay never obscures a cell at rest - so the card recedes to a ghost of
 * itself over the board's centre and comes back to full strength only for its
 * resolve/clash exit. 0.3, not 0.4: this is the card's RESTING state for the
 * whole window (review M1) - low enough that the digits underneath (12/5/1 in
 * frames/t3/clash.png) read clearly rather than merely legibly.
 */
const HELD_OPACITY = 0.3;

/**
 * The played skill card, flying from the hand to the centre of the board.
 *
 * It mounts on the juice queue's `skill_pending` event (or, for a skill that
 * never opens a Nullify window, straight on `skill_resolved` - see
 * lib/skillCast.ts), springs up from where the hand sits, `card-slam`s, then
 * waits out the window before it either fades away (the skill went through)
 * or is smashed with an amber flash (an opponent Nullified it - the `clash`
 * sound comes from lib/juiceQueue.ts's `soundsFor`, not from here, so it
 * stays exactly-once).
 *
 * The same card renders for an OPPONENT's skill: `pendingSkill` is public
 * (protocol's PendingSkillView carries playerId + effectType + awaiting and
 * deliberately no args), so showing it reveals nothing the view did not
 * already hand this client.
 *
 * `aria-hidden` + `pointer-events-none`: the amber Nullify banner is the
 * accessible, interactive account of the same moment.
 */
export default function SkillCastCard({ cast, name, casterName, caption, onDone }: SkillCastCardProps) {
  const reduceMotion = useReducedMotion();
  const key = cast ? skillCastKey(cast) : "";

  const [flightDone, setFlightDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // "Adjust state during render" (react.dev's "You Might Not Need an Effect"):
  // a NEW cast has to start from scratch in the same commit it appears in, or
  // the second card of a match inherits the first one's finished state and
  // never flies.
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setFlightDone(false);
    setLeaving(false);
  }

  const settled = cast !== null && cast.outcome !== "pending";
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => setLeaving(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settled, key]);

  // A ref, not a dependency: `cast.ids` gets a fresh array identity on every
  // `juiceEvents` change, including an UNRELATED number_called/cells_marked
  // entering or leaving the queue while this same cast is exiting. Depending
  // on it directly would clear and restart the retirement timer mid-exit,
  // making the retirement time non-deterministic (review M2) - `key` and
  // `cast.outcome` are what actually identify "this cast, in this state".
  // Kept in sync by its own no-deps effect, not a write during render (the
  // react-hooks/refs rule forbids that), so the timer below always reads the
  // latest ids without listing them as a dependency.
  const idsRef = useRef(cast?.ids);
  useEffect(() => {
    idsRef.current = cast?.ids;
  });

  useEffect(() => {
    if (!leaving) return;
    // A timer, not `onAnimationComplete`: under reduced motion the exit is
    // instant and there may be no animation to complete, and the card must be
    // retired from the juice queue either way. `consume` is idempotent, so an
    // extra call would be harmless anyway.
    const timer = setTimeout(() => {
      if (idsRef.current) onDone(idsRef.current);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [leaving, key, cast?.outcome, onDone]);

  if (!cast) return null;

  // Under reduced motion there is no flight to complete (`initial={false}`
  // puts the card straight at the centre and motion fires no completion for
  // it), so the card counts as landed from its first frame - otherwise it
  // would never recede to HELD_OPACITY and would sit at full strength over
  // the board's centre for the whole 15s window.
  const landed = reduceMotion || flightDone;
  const nullified = cast.outcome === "nullified";
  const target = leaving
    ? nullified
      ? { y: 0, scale: 1.4, rotate: 20, opacity: 0 }
      : { y: -16, scale: 0.82, rotate: 0, opacity: 0 }
    : {
        y: 0,
        scale: landed && cast.outcome === "pending" ? 0.92 : 1,
        rotate: 0,
        opacity: landed && cast.outcome === "pending" ? HELD_OPACITY : 1,
      };

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
      <motion.div
        key={key}
        // Reduced motion: the card is simply AT the centre from the first
        // frame - no flight, no overshoot - and `card-slam` is switched off in
        // globals.css. The moment is still shown, just not travelled.
        initial={reduceMotion ? false : { y: FLIGHT_FROM_Y_PX, scale: 0.55, rotate: -9, opacity: 0 }}
        animate={target}
        transition={
          reduceMotion ? { duration: 0 } : leaving ? { duration: EXIT_MS / 1000, ease: "easeIn" } : CARD_SPRING
        }
        // Only the flight reports in - the exit's completion is irrelevant
        // (the retirement timer below owns that) and would just re-set this.
        onAnimationComplete={() => {
          if (!leaving) setFlightDone(true);
        }}
        className="relative flex origin-center flex-col items-center gap-2"
      >
        {/* The burst: a ring of light behind the card, gold when it lands, amber when it is smashed. */}
        {!reduceMotion && landed && cast.outcome !== "pending" && (
          <motion.span
            key={`${key}-${cast.outcome}`}
            className={`absolute left-1/2 top-[38%] -z-10 size-40 -translate-x-1/2 -translate-y-1/2 rounded-full ${
              nullified
                ? "bg-[radial-gradient(circle,rgb(252_211_77/0.85),rgb(252_211_77/0)_70%)]"
                : "bg-[radial-gradient(circle,rgb(243_205_115/0.9),rgb(243_205_115/0)_70%)]"
            }`}
            initial={{ scale: 0.3, opacity: 1 }}
            animate={{ scale: 2.6, opacity: 0 }}
            transition={{ duration: 0.9, ease: "easeOut" }}
          />
        )}
        {/*
         * Two elements on purpose: the outer one owns the flight (a motion
         * transform), the inner one the `card-slam` CSS keyframe - a keyframe
         * and a motion animation on the SAME transform would fight, and the
         * keyframe (`both` fill) would win and freeze the flight.
         */}
        <div
          className={`relative flex w-32 flex-col items-center gap-1.5 rounded-2xl border-2 p-2 shadow-2xl shadow-night/90 sm:w-40 ${
            landed && !reduceMotion ? "animate-card-slam" : ""
          } ${
            nullified
              ? "border-amber-300 bg-gradient-to-b from-amber-950 to-night"
              : cast.byMe
                ? "border-frost bg-gradient-to-b from-glacier-deep to-night"
                : "border-ice/60 bg-gradient-to-b from-night-soft to-night"
          }`}
        >
          <span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-white/5">
            {SKILL_ART[cast.effectType] ? (
              <SkillArt effectType={cast.effectType} size={160} className="size-full object-cover" />
            ) : (
              <span className="font-display text-2xl font-bold text-ice/35">{name.slice(0, 2).toUpperCase()}</span>
            )}
          </span>
          <span className="w-full truncate text-center font-display text-sm font-bold leading-tight text-frost">
            {name}
          </span>
          <span className="w-full truncate text-center text-[10px] uppercase tracking-wide text-ice/75">
            {casterName}
          </span>

          {/* The clash: an amber wash over the whole card as it is smashed. */}
          <motion.span
            className="absolute inset-0 rounded-2xl bg-amber-300"
            initial={{ opacity: 0 }}
            animate={{ opacity: leaving && nullified ? 0.85 : 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.12 }}
          />
        </div>
        {caption && (
          <span
            className={`max-w-[16rem] rounded-full px-4 py-1.5 text-center font-display text-xs font-bold shadow-lg shadow-night/80 sm:text-sm ${
              nullified ? "bg-amber-300 text-amber-950" : "bg-gold-bright text-[#3a2205]"
            }`}
          >
            {caption}
          </span>
        )}
      </motion.div>
    </div>
  );
}
