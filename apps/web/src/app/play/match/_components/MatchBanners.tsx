"use client";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { errorMessage, type UiError } from "@/i18n/errors";

/** The room's error banner and the "you were put back in your match" notice. */
export default function MatchBanners({
  error,
  entryFailed,
  onBackToPlay,
  onDismissError,
  showResumeNotice,
  onDismissResumeNotice,
}: {
  readonly error: UiError | null;
  /** Nothing to show yet and the entry failed: the banner offers the way out instead of a dismiss. */
  readonly entryFailed: boolean;
  readonly onBackToPlay: () => void;
  readonly onDismissError: () => void;
  readonly showResumeNotice: boolean;
  readonly onDismissResumeNotice: () => void;
}) {
  const locale = useLocale();
  const t = strings[locale].play;

  return (
    <>
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-sm text-red-200 backdrop-blur-md"
        >
          <span>{errorMessage(strings[locale], error.code, error.message)}</span>
          {/* Dismissing a failed entry would only bring back "Connecting..." over nothing. */}
          <button
            type="button"
            onClick={entryFailed ? onBackToPlay : onDismissError}
            className="shrink-0 rounded-full border border-red-400/50 px-3 py-0.5 font-display text-xs font-semibold hover:bg-red-900/60"
          >
            {entryFailed ? t.backToPlay : strings[locale].common.dismiss}
          </button>
        </div>
      )}

      {showResumeNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-night/70 px-4 py-2.5 text-sm text-cream backdrop-blur-md"
        >
          <span>{t.resumedNotice}</span>
          <button
            type="button"
            onClick={onDismissResumeNotice}
            className="shrink-0 rounded-full border border-gold/50 px-3 py-0.5 font-display text-xs font-semibold hover:bg-gold/15"
          >
            {strings[locale].common.dismiss}
          </button>
        </div>
      )}
    </>
  );
}
