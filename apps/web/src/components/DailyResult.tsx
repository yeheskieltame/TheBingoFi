"use client";

import { LuCheck, LuCopy, LuSend } from "react-icons/lu";
import { FaXTwitter } from "react-icons/fa6";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

export interface DailyResultProps {
  readonly number: number;
  readonly score: number;
  readonly callsToBingo: number;
  /** Wordle-style share text (headline + emoji grid), built client-side from the active dictionary by lib/dailyShare.ts - used for copy & share. */
  readonly shareCard: string;
  /** 25 cells, true = marked when BINGO was reached. Source of the visual grid on the card. */
  readonly markedAtBingo: readonly boolean[];
  readonly copied: boolean;
  readonly onCopy: () => void;
}

/**
 * Dumb: renders the Daily Challenge result as a VISUAL CARD worth
 * screenshotting - the share card is this page's main deliverable
 * (CONCEPT.md §7). The 5x5 grid uses color, not emoji - the emoji version is
 * still used for the text that gets copied/shared, since that's what can be
 * pasted anywhere.
 *
 * The number board itself is deliberately NOT shown: just like Wordle, the
 * result can be shown off without leaking the answer to anyone who hasn't
 * played today yet.
 */
export default function DailyResult({
  number,
  score,
  callsToBingo,
  shareCard,
  markedAtBingo,
  copied,
  onCopy,
}: DailyResultProps) {
  const locale = useLocale();
  const t = strings[locale].daily.result;
  const brand = strings[locale].landing.title;

  function shareUrl(): string {
    return typeof window !== "undefined" ? `${window.location.origin}/daily` : "";
  }

  function handleShareX() {
    const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareCard)}&url=${encodeURIComponent(shareUrl())}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function handleShareTelegram() {
    const url = `https://t.me/share/url?url=${encodeURIComponent(shareUrl())}&text=${encodeURIComponent(shareCard)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="space-y-4">
      {/* Share card: one solid block, safe to crop in any screenshot. */}
      <section className="mx-auto max-w-xs overflow-hidden rounded-3xl bg-gradient-to-b from-glacier-deep/60 to-night p-5 text-center ring-1 ring-frost/25">
        <p className="font-display text-xs font-bold uppercase tracking-[0.25em] text-frost/70">{brand}</p>
        <p className="mt-0.5 font-display text-lg font-bold text-frost">#{number}</p>

        <div className="mx-auto mt-4 grid w-fit grid-cols-5 gap-1.5" aria-hidden>
          {markedAtBingo.map((marked, index) => (
            <span
              key={index}
              className={`size-8 rounded-md ${marked ? "bg-frost shadow-lg shadow-frost/20" : "bg-white/10"}`}
            />
          ))}
        </div>

        <dl className="mt-4 flex items-end justify-center gap-6">
          <div>
            <dt className="text-[0.65rem] uppercase tracking-wide text-frost/50">{t.score}</dt>
            <dd className="font-display text-3xl font-bold leading-none text-frost">{score}</dd>
          </div>
          <div>
            <dt className="text-[0.65rem] uppercase tracking-wide text-frost/50">{t.callsToBingo}</dt>
            <dd className="font-display text-3xl font-bold leading-none text-frost">{callsToBingo}</dd>
          </div>
        </dl>
      </section>

      <p className="text-center text-xs text-ice/45">{t.shareHint}</p>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={handleShareX}
          className="inline-flex items-center gap-2 rounded-full bg-frost px-5 py-2 font-display text-sm font-bold text-glacier-ink transition-opacity hover:opacity-85"
        >
          <FaXTwitter aria-hidden className="size-4" />
          {t.shareX}
        </button>
        <button
          type="button"
          onClick={handleShareTelegram}
          className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 font-display text-sm font-semibold text-ice transition-colors hover:border-white/35 hover:text-frost"
        >
          <LuSend aria-hidden className="size-4" />
          {t.shareTelegram}
        </button>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 font-display text-sm font-semibold text-ice transition-colors hover:border-white/35 hover:text-frost"
        >
          {copied ? <LuCheck aria-hidden className="size-4" /> : <LuCopy aria-hidden className="size-4" />}
          {copied ? strings[locale].common.copied : t.copyText}
        </button>
      </div>
    </div>
  );
}
