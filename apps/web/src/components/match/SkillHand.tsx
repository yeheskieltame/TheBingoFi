"use client";

import { motion, useReducedMotion } from "motion/react";
import type { SkillInstance } from "@thebingofi/engine";
import { SKILL_ART, SkillArt } from "@thebingofi/ui";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { handCardTransform } from "@/lib/handFan";
import { countText } from "@/lib/plural";

export interface SkillHandProps {
  /** The VIEWER'S OWN loadout (MatchView.loadout) - the server never sends anyone else's. */
  readonly loadout: readonly SkillInstance[];
  /**
   * Exactly SkillPanel's `skillsDisabled`, passed through untouched: pending
   * request, not my turn, a skill already awaiting a Nullify decision, or a
   * cell selection in progress. It lands on a `<fieldset disabled>` here, the
   * same element (and therefore the same semantics) the plain button list
   * used before this hand replaced it - when `skill:use` may be emitted has
   * NOT changed.
   */
  readonly disabled: boolean;
  /** A card whose number gives it nothing to do right now - greyed out like a spent one. */
  readonly isBlocked?: (instance: SkillInstance) => boolean;
  /** Same handler the old "Use" button had: /play/match's handleActivateSkill (arms a cell selection, or casts straight away). */
  readonly onPlay: (effectType: string) => void;
}

/** The spring the plan's motion vocabulary specifies for cards. */
const CARD_SPRING = { type: "spring", stiffness: 120, damping: 20 } as const;

/** How far a card lifts out of the fan on hover/focus, in px. Enough to clear its neighbours' corners. */
const CARD_LIFT_PX = 10;

/**
 * The viewer's own loadout as a hand of cards along the board's bottom edge.
 *
 * A skill is the strategic heart of the match (the "modern chess"
 * model - you buy abilities, never bets), so playing one has to feel like
 * putting a card down, not like ticking a checkbox. The cards therefore
 * overlap, fan out by a few degrees (lib/handFan.ts), and lift out of the fan
 * when they are hovered or focused.
 *
 * Nothing about WHEN a skill may be played lives here: `disabled` arrives
 * pre-computed from SkillPanel and is applied to a `<fieldset>` exactly as
 * before, and a card with no charges left disables itself exactly as the old
 * "Use" button did. This component is presentation only.
 */
export default function SkillHand({ loadout, disabled, isBlocked, onPlay }: SkillHandProps) {
  const locale = useLocale();
  const t = strings[locale].play.skills;
  // Indexed by a runtime effectType, so it needs the string index signature
  // the dictionary's literal shape does not carry (same pattern as SkillPanel).
  const effectNames: Record<string, string> = t.effectNames;
  const reduceMotion = useReducedMotion();

  if (loadout.length === 0) return null;

  return (
    <fieldset disabled={disabled} className="group/hand">
      <legend className="mb-1 w-full text-center text-xs uppercase tracking-wide text-ice/45">{t.yourSkills}</legend>
      {/* `items-end` + a shared bottom origin is what makes the rotations read
          as one hand rather than as individually crooked tiles. */}
      <ul className="flex items-end justify-center pb-1 pt-2">
        {loadout.map((instance, index) => {
          const name = effectNames[instance.effectType] ?? instance.effectType;
          const spent = instance.chargesLeft <= 0 || (isBlocked?.(instance) ?? false);
          const playable = !spent && !disabled;
          const { rotation, drop } = handCardTransform(index, loadout.length);
          const resting = reduceMotion ? { rotate: 0, y: 0 } : { rotate: rotation, y: drop };

          return (
            <li
              key={`${instance.effectType}-${index}`}
              // Overlap, so the cards read as a held hand. The negative margin
              // is horizontal only - the fan's vertical drop is a transform,
              // so it never disturbs the row's layout.
              className="-mx-2.5 first:ml-0 last:mr-0"
            >
              <motion.button
                type="button"
                onClick={() => onPlay(instance.effectType)}
                disabled={spent}
                // No entry animation: the hand is present for the whole match
                // and re-renders on every server view, so animating from a
                // start value would re-play on every call.
                initial={false}
                animate={resting}
                whileHover={playable && !reduceMotion ? { rotate: 0, y: -CARD_LIFT_PX, scale: 1.05 } : undefined}
                whileFocus={playable && !reduceMotion ? { rotate: 0, y: -CARD_LIFT_PX, scale: 1.05 } : undefined}
                whileTap={playable && !reduceMotion ? { scale: 0.97, y: -CARD_LIFT_PX + 3 } : undefined}
                transition={reduceMotion ? { duration: 0 } : CARD_SPRING}
                className={`relative flex w-[4.75rem] origin-bottom flex-col items-center gap-1 rounded-xl border p-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frost sm:w-[5.25rem] ${
                  spent
                    ? "border-white/8 bg-night/70 opacity-45 saturate-0"
                    : "border-white/15 bg-gradient-to-b from-night-soft to-night shadow-lg shadow-night/70 hover:border-glacier hover:shadow-glacier/25 focus-visible:border-glacier"
                } ${playable ? "z-0 hover:z-10 focus-visible:z-10" : ""}`}
              >
                {/* The button's accessible name: the action, the skill, and
                    how many charges are left - the pips below are decoration
                    for the same fact. */}
                <span className="sr-only">
                  {t.use} {name}, {spent ? t.spent : countText(t.chargesLeft, instance.chargesLeft)}
                </span>

                <span
                  aria-hidden
                  className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-white/5"
                >
                  {SKILL_ART[instance.effectType] ? (
                    <SkillArt effectType={instance.effectType} size={72} className="size-full object-cover" />
                  ) : (
                    // Unknown effectType (a skill minted after this build):
                    // initials rather than an empty hole, same fallback idea
                    // as SkillMedia.tsx.
                    <span className="font-display text-lg font-bold text-ice/30">{name.slice(0, 2).toUpperCase()}</span>
                  )}
                </span>

                <span
                  aria-hidden
                  className="w-full truncate font-display text-[10px] font-bold leading-tight text-frost sm:text-[11px]"
                >
                  {name}
                </span>

                <ChargePips charges={instance.chargesLeft} spentLabel={t.spent} />
              </motion.button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/**
 * Remaining charges as dots.
 *
 * Only `chargesLeft` is drawn, never "2 of 3": MatchView's SkillInstance
 * carries the remaining count and nothing else (the original total lives in
 * the on-chain SkillDef, which this screen never reads), so an "n of m" row
 * would have to invent the m. A card with none left says so in words instead.
 */
function ChargePips({ charges, spentLabel }: { readonly charges: number; readonly spentLabel: string }) {
  if (charges <= 0) {
    return (
      <span aria-hidden className="text-[9px] font-semibold uppercase tracking-wide text-ice/40">
        {spentLabel}
      </span>
    );
  }

  return (
    <span aria-hidden className="flex h-2.5 items-center gap-1">
      {Array.from({ length: charges }, (_, pip) => (
        <span key={pip} className="size-1.5 rounded-full bg-glacier shadow-[0_0_6px_rgba(58,124,184,0.8)]" />
      ))}
    </span>
  );
}
