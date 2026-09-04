"use client";

import { useId } from "react";

import GiltFrame, { GiltGradients } from "@/components/ornament/GiltFrame";
import QuestList from "@/components/QuestList";
import { useLocale } from "@thebingofi/i18n/react";
import { useQuests } from "@/hooks/useQuests";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";

/** Placements and mirror transforms for the HUD's four corner brackets, from top-left clockwise. */
const HUD_BRACKET_PLACEMENT = [
  "left-1.5 top-1.5",
  "right-1.5 top-1.5 -scale-x-100",
  "bottom-1.5 right-1.5 -scale-100",
  "bottom-1.5 left-1.5 -scale-y-100",
] as const;

/**
 * The quest window's corner bracket: a SQUARE L, no volute and no dot - this
 * HUD keeps the bespoke identity it has had since phase 12 and converges with
 * the ornament system on the PAINT only (spec 2026-09-04 §4). Same 16px box
 * and 2px weight the CSS borders drew before, now stroked with the gilt
 * gradient instead of `cream/70`.
 */
function HudBracket({ metalId, className }: { readonly metalId: string; readonly className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden focusable="false" className={className}>
      <path d="M1 16V1h15" stroke={`url(#${metalId})`} strokeWidth="2" />
    </svg>
  );
}

export default function QuestsPage() {
  const locale = useLocale();
  const t = strings[locale].quests;
  const { quests, progress, accountId, error } = useQuests();
  // ONE <defs> for all four brackets, the same economy GiltFrame practises.
  const id = useId();
  const metalId = `${id}-metal`;
  const armId = `${id}-arm`;

  return (
    <main className="mx-auto max-w-2xl py-4 sm:py-8">
      {/* "System window": double frame + corner brackets, not a regular card -
          the quest log genuinely reads better as a HUD panel than a list of
          cards, and this also sets it apart from /market, which is art-heavy.

          Phase 12 (spec 2026-09-04 §3) re-skinned the window WARM and kept that
          bespoke identity; GILT (spec 2026-09-04 §4) recognises it as the
          proto-ornament it always was and re-draws exactly its STROKES with
          the gilt gradient - double frame, square corner brackets and the "!"
          plate all stay, so the window still reads as a HUD and not as a card. */}
      <section className="relative rounded-lg bg-hall-deep p-1.5 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)]">
        {/* The outer frame line: a gilt hairline as an OVERLAY, because this
            box has content and `.gilt-edge` masks its own subtree away. */}
        <GiltFrame corners={false} className="rounded-lg" />
        <div className="relative rounded border border-gold/20 px-3 py-6 sm:px-10 sm:py-8">
          <svg width="0" height="0" aria-hidden focusable="false" className="absolute">
            <defs>
              <GiltGradients metalId={metalId} armId={armId} />
            </defs>
          </svg>
          {/* Corner brackets */}
          {HUD_BRACKET_PLACEMENT.map((placement) => (
            <HudBracket
              key={placement}
              metalId={metalId}
              className={`pointer-events-none absolute size-4 ${placement}`}
            />
          ))}

          <header className="mb-5 space-y-3 text-center">
            <div className="relative mx-auto flex w-fit items-stretch">
              <GiltFrame corners={false} />
              <span
                aria-hidden
                className="grid w-10 place-items-center border-r border-gold/40 font-regal text-lg font-bold text-gilt sm:w-12 sm:text-xl"
              >
                !
              </span>
              {/* Cream, not gold: a page title stays cream in this system
                  (shell/PageHeader) and the "!" plate beside it is the emblem
                  that carries the gold. */}
              <h1 className="px-3 py-2.5 font-regal text-base font-bold uppercase tracking-[0.2em] text-cream sm:px-6 sm:py-3 sm:text-2xl sm:tracking-[0.3em]">
                {t.panelTitle}
              </h1>
            </div>
            <p className="text-sm text-cream-muted">{t.intro}</p>
          </header>

          {/* Calm state (spec §2): the window's own surface IS the hall-deep
              well, so the failure note insets the other way - one value step
              UP onto `bg-card` - and stays a muted line, never a red box.
              `role="alert"` is kept: quiet to look at, not hidden. */}
          {error && (
            <p role="alert" className="mb-4 rounded-xl bg-card px-4 py-2.5 text-sm leading-relaxed text-cream-muted">
              {errorMessage(strings[locale], error.code, error.message)}
            </p>
          )}

          {!quests && !error && <p className="text-center text-xs text-cream-muted">{t.loading}</p>}

          {quests &&
            (quests.length === 0 ? (
              <p className="text-center text-xs text-cream-muted">-</p>
            ) : (
              <QuestList quests={quests} progress={progress} />
            ))}

          <footer className="mt-6 space-y-3 border-t border-gold/20 pt-4 text-center">
            <p className="text-xs leading-relaxed text-cream-muted">
              {t.warning.split(".")[0]}.
              <span className="text-gold"> {t.warning.split(".").slice(1).join(".").trim()}</span>
            </p>
            {!accountId && <p className="text-xs text-cream-muted">{t.noPlayerYet}</p>}
          </footer>
        </div>
      </section>
    </main>
  );
}
