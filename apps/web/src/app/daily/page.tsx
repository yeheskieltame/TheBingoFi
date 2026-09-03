"use client";

import Image from "next/image";
import { useState } from "react";
import { LuTrophy } from "react-icons/lu";

import DailyLeaderboard from "@/components/DailyLeaderboard";
import DailyResult from "@/components/DailyResult";
import Dialog from "@/components/Dialog";
import DraftBoard from "@/components/DraftBoard";
import PageHeader from "@/components/shell/PageHeader";
import { useDailyChallenge } from "@/hooks/useDailyChallenge";
import { useDraftBoard } from "@/hooks/useDraftBoard";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { buildShareCard } from "@/lib/dailyShare";
import { getStoredNickname, setStoredNickname } from "@/lib/storage";

export default function DailyPage() {
  const locale = useLocale();
  const t = strings[locale].daily;
  const daily = useDailyChallenge();
  const draft = useDraftBoard();
  const [nickname, setNickname] = useState(() => getStoredNickname());
  const [copied, setCopied] = useState(false);
  /** Leaderboard is a modal, not a side column: the daily card stays the sole focus at the center of the screen. */
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);

  function handlePlay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed || !draft.validation.valid) return;
    setStoredNickname(trimmed);
    daily.play(trimmed, draft.numbers);
  }

  // The server only ever returns the raw ChallengeResult now (Phase 2 i18n
  // Task 6) - the share card is built here, from the ACTIVE dictionary, so
  // it always matches whatever locale the viewer has selected. Recomputed
  // on every render, so switching locale re-renders the card too.
  const shareCard = daily.result ? buildShareCard(daily.result, strings[locale]) : "";

  function handleCopy() {
    if (!shareCard) return;
    navigator.clipboard.writeText(shareCard).then(() => {
      setCopied(true);
    });
  }

  return (
    <main className="mx-auto w-full max-w-md py-4 sm:py-6">
      {/* Shared content-surface header (components/shell/PageHeader.tsx). The
          leaderboard is this page's one secondary action, so it lives in the
          header slot rather than trailing the card. */}
      <PageHeader
        label={t.headerLabel}
        title={t.title}
        action={
          <button
            type="button"
            onClick={() => setLeaderboardOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-night/50 px-4 py-1.5 font-display text-xs font-semibold text-ice backdrop-blur-md transition-colors hover:border-white/35 hover:text-frost"
          >
            <LuTrophy aria-hidden className="size-4" />
            {t.leaderboard.title}
          </button>
        }
      >
        {t.subtitle}
      </PageHeader>

      <div className="space-y-5 text-center">
        {/* Main card: the portrait art becomes the CARD's background (not the page's).
          A dark gradient overlay is required - the lower half of the art is bright
          snow, and frost-colored text wouldn't be readable without it. */}
        <section className="relative overflow-hidden rounded-3xl">
          <Image
            src="/images/background/potrait-bg.webp"
            alt=""
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 416px"
            className="object-cover object-center"
          />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-night/55 via-night/70 to-night/90" />

          <div className="relative space-y-5 px-4 py-7 sm:px-6">
            {/* The page is titled by the PageHeader above; inside the card
                only today's challenge stamp remains. */}
            {daily.today ? (
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-night/40 px-3 py-1 font-display text-xs font-semibold text-ice backdrop-blur-md">
                {t.challengeNumber} #{daily.today.number}
                <span className="text-ice/50">{daily.today.date}</span>
              </p>
            ) : !daily.error ? (
              <p className="text-xs text-ice/50">{strings[locale].common.loading}</p>
            ) : null}

            {daily.error && (
              <p
                role="alert"
                className="mx-auto max-w-md rounded-2xl border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-sm text-red-200 backdrop-blur-md"
              >
                {errorMessage(strings[locale], daily.error.code, daily.error.message)}
              </p>
            )}

            {!daily.result && (
              <form onSubmit={handlePlay} className="flex flex-col items-center gap-5">
                <DraftBoard
                  numbers={draft.numbers}
                  selectedIndex={draft.selectedIndex}
                  onSelectCell={draft.selectCell}
                  onSwapCells={draft.swapCells}
                  onShuffle={draft.shuffle}
                  valid={draft.validation.valid}
                  validationError={draft.validation.error}
                />

                <div className="flex w-full max-w-xs flex-col items-center gap-2.5">
                  <label htmlFor="daily-nickname" className="sr-only">
                    {t.nicknameLabel}
                  </label>
                  <input
                    id="daily-nickname"
                    value={nickname}
                    onChange={(event) => setNickname(event.target.value)}
                    placeholder={t.nicknameLabel}
                    className="w-full rounded-full border border-white/15 bg-night/40 px-4 py-2 text-center font-display text-sm font-medium text-frost backdrop-blur-md placeholder:text-ice/40 focus:border-white/35 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={daily.pending || !draft.validation.valid || !nickname.trim()}
                    className="rounded-full bg-glacier-deep px-8 py-2 font-display text-base font-bold text-frost shadow-lg shadow-night/40 transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {daily.pending ? strings[locale].common.loading : t.play}
                  </button>
                </div>
              </form>
            )}

            {daily.result && (
              <DailyResult
                number={daily.result.number}
                score={daily.result.score}
                callsToBingo={daily.result.callsToBingo}
                shareCard={shareCard}
                markedAtBingo={daily.result.markedAtBingo}
                copied={copied}
                onCopy={handleCopy}
              />
            )}
          </div>
        </section>
      </div>

      <Dialog
        open={leaderboardOpen}
        title={t.leaderboard.title}
        artImage="/images/background/potrait-bg.webp"
        onClose={() => setLeaderboardOpen(false)}
      >
        {daily.leaderboard ? (
          <DailyLeaderboard entries={daily.leaderboard} />
        ) : (
          <p className="text-center text-sm text-ice/40">{strings[locale].common.loading}</p>
        )}
      </Dialog>
    </main>
  );
}
