"use client";

import Image from "next/image";
import { useState } from "react";
import { LuTrophy } from "react-icons/lu";

import DailyLeaderboard from "@/components/DailyLeaderboard";
import DailyResult from "@/components/DailyResult";
import Dialog from "@/components/Dialog";
import DraftBoard from "@/components/DraftBoard";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import PageHeader from "@/components/shell/PageHeader";
import { useSession } from "@/components/SessionProvider";
import { useDailyChallenge } from "@/hooks/useDailyChallenge";
import { useDraftBoard } from "@/hooks/useDraftBoard";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { buildShareCard } from "@/lib/dailyShare";

export default function DailyPage() {
  const locale = useLocale();
  const t = strings[locale].daily;
  const daily = useDailyChallenge();
  const draft = useDraftBoard();
  // Session-scoped identity (Phase 17): the ACTIVE account's nickname,
  // edited in place through the session so /daily, Home and the chip always
  // agree (components/SessionProvider.tsx).
  const session = useSession();
  const nickname = session.nickname;
  const [copied, setCopied] = useState(false);
  /** Leaderboard is a modal, not a side column: the daily card stays the sole focus at the center of the screen. */
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);

  function handlePlay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed || !draft.validation.valid) return;
    session.setNickname(trimmed);
    daily.play(trimmed, draft.numbers);
  }

  // The server returns only the card's fields (never the day's call order) - the
  // share card is built here, from the ACTIVE dictionary, so it always matches
  // whatever locale the viewer has selected. Recomputed on every render, so
  // switching locale re-renders the card too.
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
            className="inline-flex items-center gap-2 rounded-full bg-card-raised px-4 py-1.5 font-display text-xs font-semibold text-cream transition-colors hover:bg-arctic-deep"
          >
            <LuTrophy aria-hidden className="size-4" />
            {t.leaderboard.title}
          </button>
        }
      >
        {t.subtitle}
      </PageHeader>

      <div className="space-y-5 text-center">
        {/* Main card: the portrait art becomes the CARD's background (not the page's)
          - art lives INSIDE cards in this language (spec 2026-09-04 §1). The scrim
          is required either way: the lower half of the art is bright snow, and
          cream text wouldn't be readable over it. */}
        <section className="relative overflow-hidden rounded-3xl bg-card card-lit">
          <Image
            src="/images/background/potrait-bg.webp"
            alt=""
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 416px"
            className="object-cover object-center"
          />
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-b from-hall-deep/80 via-hall-deep/90 to-hall-deep/97"
          />

          {/* GILT (spec 2026-09-04 §4): /daily is a one-card surface, and this
              is that card - it takes the full ornate frame. */}
          <GiltFrame className="rounded-3xl" />

          <div className="relative space-y-5 px-4 py-7 sm:px-6">
            {/* The page is titled by the PageHeader above; inside the card
                only today's challenge stamp remains. */}
            {daily.today ? (
              <p className="inline-flex items-baseline gap-2 rounded-full bg-hall-deep px-3 py-1 font-display text-xs font-semibold text-cream">
                {t.challengeNumber}
                {/* Today's number is this surface's display numeral, the same
                    gilt treatment Home's Daily card gives it (spec §3). */}
                <span className="font-regal text-sm font-bold text-gilt">#{daily.today.number}</span>
                <span className="text-cream-muted">{daily.today.date}</span>
              </p>
            ) : !daily.error ? (
              <p className="text-xs text-cream-muted">{strings[locale].common.loading}</p>
            ) : null}

            {/* Calm state (spec §2): a muted note in a hall-deep well, never a
                red box - `role="alert"` kept. */}
            {daily.error && (
              <p
                role="alert"
                className="mx-auto max-w-md rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted"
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
                    onChange={(event) => session.setNickname(event.target.value)}
                    placeholder={t.nicknameLabel}
                    className="w-full rounded-full bg-hall-deep px-4 py-2 text-center font-display text-sm font-medium text-cream placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                  />
                  {/* The surface's primary action, so it becomes the plaque -
                      same `type="submit"`, same three-part disabled gate and
                      the same pending label (spec 2026-09-04 §4). */}
                  <GiltButton
                    type="submit"
                    disabled={daily.pending || !draft.validation.valid || !nickname.trim()}
                    className="px-8"
                  >
                    {daily.pending ? strings[locale].common.loading : t.play}
                  </GiltButton>
                </div>
              </form>
            )}

            {/* The first play of the day is final: say so when the card is that earlier play. */}
            {daily.result?.alreadyPlayed && (
              <p className="mx-auto max-w-xs text-xs text-cream-muted">{t.result.alreadyPlayed}</p>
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
          <p className="text-center text-sm text-cream-muted">{strings[locale].common.loading}</p>
        )}
      </Dialog>
    </main>
  );
}
