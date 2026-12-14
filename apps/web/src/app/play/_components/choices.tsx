"use client";

import { MAX_PLAYERS, MIN_PLAYERS } from "@thebingofi/engine";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

/** Player-count choices for Quick Match / Create Room segmented buttons - docs/gameplay.mdx's "pick the player count (2–5)". */
export const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

/**
 * Each dialog's primary action (spec 2026-09-04 §4: "primary actions ->
 * GiltButton"). The plaque owns the shape, the gilt edge, the finials, the
 * `font-regal` caps and the disabled treatment, so all this adds is the full
 * width the dialog's footer button has always had.
 */
export const PRIMARY_BUTTON_CLASS = "w-full";

export const COUNT_BUTTON_CLASS = "size-11 rounded-full font-display text-base font-bold transition-all";

/** Segmented/stepper buttons share one resting look: a `hall-deep` well that raises on hover. */
export const CHOICE_IDLE_CLASS = "bg-hall-deep text-cream-muted hover:bg-card-raised hover:text-cream";
/** ...and one selected look: the arctic pill. */
export const CHOICE_ACTIVE_CLASS = "bg-arctic text-cream shadow-lg shadow-black/30";

/** Skills on/off for Quick Match and VS Bot: "on" opens the room in Standard mode. */
export function SkillsToggle({
  on,
  onChange,
  hint,
}: {
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
  readonly hint: string;
}) {
  const t = strings[useLocale()].landing.quickMatch;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
        {t.skillsLabel}
      </legend>
      <div className="flex justify-center gap-2">
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={on === value}
            onClick={() => onChange(value)}
            className={`rounded-full px-5 py-2 font-display text-sm font-bold transition-all ${on === value ? CHOICE_ACTIVE_CLASS : CHOICE_IDLE_CLASS}`}
          >
            {value ? t.skillsOn : t.skillsOff}
          </button>
        ))}
      </div>
      {on && <p className="text-center text-xs text-gold">{hint}</p>}
    </fieldset>
  );
}
