"use client";

import QuestList from "@/components/QuestList";
import { useLocale } from "@thebingofi/i18n/react";
import { useQuests } from "@/hooks/useQuests";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";

export default function QuestsPage() {
  const locale = useLocale();
  const t = strings[locale].quests;
  const { quests, progress, accountId, error } = useQuests();

  return (
    <main className="mx-auto max-w-2xl py-4 sm:py-8">
      {/* "System window": double frame + corner brackets, not a regular card -
          the quest log genuinely reads better as a HUD panel than a list of
          cards, and this also sets it apart from /market, which is art-heavy.

          Phase 12 (spec 2026-09-04 §3) re-skins the window WARM and keeps that
          bespoke identity: the frame lines and corner brackets are cream on a
          hall-deep well, where every other surface in the app is a borderless
          solid card. */}
      <section className="relative rounded-lg border border-cream/30 bg-hall-deep p-1.5 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)]">
        <div className="relative rounded border border-cream/15 px-3 py-6 sm:px-10 sm:py-8">
          {/* Corner bracket */}
          <span
            aria-hidden
            className="pointer-events-none absolute left-1.5 top-1.5 size-4 border-l-2 border-t-2 border-cream/70"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute right-1.5 top-1.5 size-4 border-r-2 border-t-2 border-cream/70"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-1.5 left-1.5 size-4 border-b-2 border-l-2 border-cream/70"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-1.5 right-1.5 size-4 border-b-2 border-r-2 border-cream/70"
          />

          <header className="mb-5 space-y-3 text-center">
            <div className="mx-auto flex w-fit items-stretch border border-cream/30">
              <span
                aria-hidden
                className="grid w-10 place-items-center border-r border-cream/30 font-display text-lg font-bold text-butter sm:w-12 sm:text-xl"
              >
                !
              </span>
              <h1 className="px-3 py-2.5 font-display text-base font-bold uppercase tracking-[0.2em] text-cream sm:px-6 sm:py-3 sm:text-2xl sm:tracking-[0.3em]">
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

          <footer className="mt-6 space-y-3 border-t border-cream/15 pt-4 text-center">
            <p className="text-xs leading-relaxed text-cream-muted">
              {t.warning.split(".")[0]}.
              <span className="text-butter"> {t.warning.split(".").slice(1).join(".").trim()}</span>
            </p>
            {!accountId && <p className="text-xs text-cream-muted">{t.noPlayerYet}</p>}
          </footer>
        </div>
      </section>
    </main>
  );
}
