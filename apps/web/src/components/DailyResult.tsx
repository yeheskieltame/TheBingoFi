"use client";

import { useState } from "react";
import { LuCheck, LuCopy, LuSend, LuSwords } from "react-icons/lu";
import { FaXTwitter } from "react-icons/fa6";

import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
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
  /** This result as a "beat my Daily" link query (lib/dailyChallenge.ts); shared links and the challenge button use it. */
  readonly challengeQuery?: string;
}

/**
 * Dumb: renders the Daily Challenge result as a VISUAL CARD worth
 * screenshotting - the share card is this page's main deliverable
 * (docs/social-growth.mdx). The 5x5 grid uses color, not emoji - the emoji version is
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
  challengeQuery,
}: DailyResultProps) {
  const locale = useLocale();
  const t = strings[locale].daily.result;
  const brand = strings[locale].landing.title;

  const [linkCopied, setLinkCopied] = useState(false);

  /** Shares dare friends to beat this exact result, not just "play the Daily". */
  function shareUrl(): string {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/daily${challengeQuery ? `?${challengeQuery}` : ""}`;
  }

  function handleCopyChallenge() {
    void navigator.clipboard.writeText(shareUrl()).then(() => setLinkCopied(true));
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
      {/* Share card: one solid block, safe to crop in any screenshot. It is a
          CARD in the hall language (spec 2026-09-04 §1) - `bg-card` lifts it off
          the scrimmed art behind it by value alone, so the crop edge needs no
          ring. */}
      <section className="relative mx-auto max-w-xs overflow-hidden rounded-3xl bg-card p-5 text-center card-lit">
        {/* This card is made to be screenshotted and posted, so it is the one
            place on /daily that earns the full frame WITH filigree: the gilt
            edge is what makes a cropped screenshot read as a trophy plate
            (spec 2026-09-04 §4). */}
        <GiltFrame className="rounded-3xl" />
        <p className="font-regal text-xs font-bold uppercase tracking-[0.25em] text-gold">{brand}</p>
        <p className="mt-0.5 font-regal text-lg font-bold text-gilt">#{number}</p>

        <div className="mx-auto mt-4 grid w-fit grid-cols-5 gap-1.5" aria-hidden>
          {markedAtBingo.map((marked, index) => (
            <span key={index} className={`size-8 rounded-md ${marked ? "bg-gold" : "bg-hall-deep"}`} />
          ))}
        </div>

        <dl className="mt-4 flex items-end justify-center gap-6">
          {/* The two big numerals are the card's glory, so they go gilt; their
              labels stay cream-muted - gilding those too is how a card turns
              mustard (spec 2026-09-04 Risks). */}
          <div>
            <dt className="text-[0.65rem] uppercase tracking-wide text-cream-muted">{t.score}</dt>
            <dd className="font-regal text-3xl font-bold leading-none text-gilt">{score}</dd>
          </div>
          <div>
            <dt className="text-[0.65rem] uppercase tracking-wide text-cream-muted">{t.callsToBingo}</dt>
            <dd className="font-regal text-3xl font-bold leading-none text-gilt">{callsToBingo}</dd>
          </div>
        </dl>
      </section>

      <p className="text-center text-xs text-cream-muted">{t.shareHint}</p>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {challengeQuery && (
          <GiltButton type="button" onClick={handleCopyChallenge} className="w-full justify-center sm:w-auto">
            {linkCopied ? <LuCheck aria-hidden className="size-4" /> : <LuSwords aria-hidden className="size-4" />}
            {linkCopied ? t.challengeCopied : t.challengeFriend}
          </GiltButton>
        )}
        <button
          type="button"
          onClick={handleShareX}
          className="inline-flex items-center gap-2 rounded-full bg-arctic px-5 py-2 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep"
        >
          <FaXTwitter aria-hidden className="size-4" />
          {t.shareX}
        </button>
        <button
          type="button"
          onClick={handleShareTelegram}
          className="inline-flex items-center gap-2 rounded-full bg-card-raised px-4 py-2 font-display text-sm font-semibold text-cream transition-colors hover:bg-arctic-deep"
        >
          <LuSend aria-hidden className="size-4" />
          {t.shareTelegram}
        </button>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-2 rounded-full bg-card-raised px-4 py-2 font-display text-sm font-semibold text-cream transition-colors hover:bg-arctic-deep"
        >
          {copied ? <LuCheck aria-hidden className="size-4" /> : <LuCopy aria-hidden className="size-4" />}
          {copied ? strings[locale].common.copied : t.copyText}
        </button>
      </div>
    </div>
  );
}
