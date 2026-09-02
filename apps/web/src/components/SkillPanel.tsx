import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import type { MatchView, SkillResolvedPayload } from "@thebingofi/protocol";

import { useLocale } from "@thebingofi/i18n/react";
import type { SkillSelectionState } from "@/hooks/useRoom";
import { strings, type AppDictionary } from "@/i18n";
import NullifyRing from "@/components/match/NullifyRing";

export interface SkillPanelProps {
  readonly view: MatchView;
  readonly viewerPlayerId: string;
  readonly pending: boolean;
  readonly selection: SkillSelectionState | null;
  readonly resolutions: readonly SkillResolvedPayload[];
  readonly onCancelSelection: () => void;
  readonly onNullify: () => void;
  readonly onPass: () => void;
}

/**
 * Server/API.md's Nullify window is 15s; the server never sends an exact
 * deadline, so this is a client-only, cosmetic countdown started the moment
 * a new pendingSkill is observed (see `pendingSignature` below) - not
 * authoritative, purely a "hurry up" UX cue. components/match/NullifyRing.tsx
 * draws the same number as a depleting ring and carries the full honesty note.
 */
const NULLIFY_WINDOW_MS = 15_000;

/**
 * Dumb: the in-match skill panel - the status of an armed Double/Ghost Call,
 * the pending-skill Nullify banner (components/match/NullifyRing.tsx: the same
 * amber pulse-glow banner as before, now with a depleting ring; it only shows
 * Nullify/Pass buttons when the viewer is actually in `awaiting`), and a short
 * history of skill:resolved events this session.
 *
 * The own loadout is NOT here any more: a hand of cards you play from has to
 * sit at the board's bottom edge to be usable, and this panel renders below
 * the called-number ticker and the player list. It moved to
 * components/match/SkillHand.tsx, rendered by MatchBoard directly under the
 * grid - which already holds every value the "can I play a skill right now?"
 * rule reads (see MatchBoard's `skillsDisabled`). WILD_DAUB/CELL_SWAP cell
 * picking has always happened on that same board grid.
 */
export default function SkillPanel({
  view,
  viewerPlayerId,
  pending,
  selection,
  resolutions,
  onCancelSelection,
  onNullify,
  onPass,
}: SkillPanelProps) {
  const locale = useLocale();
  const t: AppDictionary["play"]["skills"] = strings[locale].play.skills;
  // Both are indexed by a runtime effectType, so they need the string index
  // signature the dictionary's literal shape does not carry on its own (same
  // pattern as LoadoutPicker/SkillMarketCard).
  const effectNames: Record<string, string> = t.effectNames;
  const selectPrompt: Record<string, string> = t.selectPrompt;
  const loadout = view.loadout ?? [];
  const iAmAwaiting = view.pendingSkill?.awaiting.includes(viewerPlayerId) ?? false;
  const reduceMotion = useReducedMotion();
  const nullifyBannerRef = useRef<HTMLDivElement>(null);

  // A new pendingSkill instance is identified by playerId+effectType+how
  // many resolutions have happened so far (resolutions.length increases by
  // 1 each time one resolves) - so the SAME player using the SAME
  // effectType again later still resets the countdown, see NULLIFY_WINDOW_MS.
  const pendingSignature = view.pendingSkill
    ? `${view.pendingSkill.playerId}:${view.pendingSkill.effectType}:${resolutions.length}`
    : null;

  // "Adjust state during render" (see react.dev's "You Might Not Need an
  // Effect") to reset the countdown to the full window the instant a new
  // pendingSkill appears - seeded with the static window length (a pure
  // constant, unlike `Date.now()`, which components must not call during
  // render, see react-hooks/purity). The effect below then corrects
  // `secondsLeft` to the precise remaining time every tick.
  const [prevPendingSignature, setPrevPendingSignature] = useState(pendingSignature);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(pendingSignature ? NULLIFY_WINDOW_MS / 1000 : null);
  if (pendingSignature !== prevPendingSignature) {
    setPrevPendingSignature(pendingSignature);
    setSecondsLeft(pendingSignature ? NULLIFY_WINDOW_MS / 1000 : null);
  }

  useEffect(() => {
    if (!pendingSignature) return;
    const deadline = Date.now() + NULLIFY_WINDOW_MS;
    const id = setInterval(() => {
      setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    return () => clearInterval(id);
  }, [pendingSignature]);

  /*
   * A 15s decision the player cannot see is a decision they will miss. This
   * panel sits below the board and the skill hand, so on a 390x844 phone the
   * banner opens ~320px past the fold (measured in the phase-8 QA pass) - the
   * ring drains, the window closes, and nothing ever entered the viewport.
   * When a window opens that THIS viewer has to answer, bring the banner into
   * view; never for a bystander's window, never when it is already on screen
   * (an unasked-for scroll is its own bug), and instantly - no smooth glide -
   * under reduced motion.
   */
  useEffect(() => {
    if (!pendingSignature || !iAmAwaiting) return;
    const banner = nullifyBannerRef.current;
    if (!banner) return;
    const box = banner.getBoundingClientRect();
    if (box.top >= 0 && box.bottom <= window.innerHeight) return;
    banner.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  }, [pendingSignature, iAmAwaiting, reduceMotion]);

  if (loadout.length === 0 && !view.pendingSkill && resolutions.length === 0) return null;

  return (
    <section className="space-y-3 rounded-3xl border border-white/10 bg-night/55 p-4 backdrop-blur-md">
      <h2 className="font-display text-lg font-bold text-frost">{t.title}</h2>

      {selection && (
        <p className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          {selectPrompt[selection.effectType] ?? selection.effectType} ({selection.cells.length}/{selection.cellsNeeded}
          )
          <button
            type="button"
            onClick={onCancelSelection}
            className="rounded-full border border-amber-300/60 px-3 py-0.5 font-display text-xs font-semibold hover:bg-amber-500/25"
          >
            {t.cancelSelection}
          </button>
        </p>
      )}

      {view.myTurnArmed?.double && (
        <p className="rounded-2xl border border-glacier/40 bg-glacier/15 px-3 py-2 text-sm text-frost/85">
          {t.armedDoublePrefix}
          {view.myTurnArmed.double.callsLeft}
          {t.armedDoubleSuffix}
        </p>
      )}
      {view.myTurnArmed?.ghost && (
        <p className="rounded-2xl border border-glacier/40 bg-glacier/15 px-3 py-2 text-sm text-frost/85">
          {t.armedGhost}
        </p>
      )}

      {view.pendingSkill && (
        // The wrapper exists only to give the scroll-into-view effect above a
        // stable handle: NullifyRing is a plain presentational component and
        // stays one.
        <div ref={nullifyBannerRef}>
          {/* Keyed on the pending signature so a NEW window remounts the ring
              and restarts its CSS animation from full, instead of inheriting
              however much of the previous one had already drained. */}
          <NullifyRing
            key={pendingSignature ?? "pending"}
            windowMs={NULLIFY_WINDOW_MS}
            secondsLeft={secondsLeft}
            label={`${t.pendingLabel}: ${effectNames[view.pendingSkill.effectType] ?? view.pendingSkill.effectType}`}
          >
            {iAmAwaiting && (
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={onNullify}
                  disabled={pending}
                  className="rounded-full bg-red-500 px-6 py-2 font-display text-sm font-bold text-white shadow-lg shadow-red-500/30 transition-colors hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t.nullify}
                </button>
                <button
                  type="button"
                  onClick={onPass}
                  disabled={pending}
                  className="rounded-full border border-white/25 px-6 py-2 font-display text-sm font-semibold text-ice transition-colors hover:border-white/45 hover:text-frost disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t.pass}
                </button>
              </div>
            )}
          </NullifyRing>
        </div>
      )}

      {resolutions.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs uppercase tracking-wide text-ice/45">{t.historyTitle}</h3>
          <ul className="space-y-0.5 text-xs text-ice/55">
            {resolutions.map((resolution, index) => (
              <li key={index}>
                {effectNames[resolution.effectType] ?? resolution.effectType} ·{" "}
                {resolution.nullified ? t.wasNullified : t.wasResolved}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
