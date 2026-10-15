"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LuCrown, LuGrid3X3, LuMegaphone, LuTarget } from "react-icons/lu";

import DailyLeaderboard from "@/components/DailyLeaderboard";
import BingoLetters from "@/components/BingoLetters";
import DailyReplay from "@/components/DailyReplay";
import DailyResult from "@/components/DailyResult";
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
import { cellsOf, challengeQuery, maskOf, parseChallenge, versus } from "@/lib/dailyChallenge";
import { NICKNAME_MAX_LENGTH } from "@/lib/playerName";

const STEPS = [
  { icon: LuGrid3X3, title: "step1Title", body: "step1Body" },
  { icon: LuMegaphone, title: "step2Title", body: "step2Body" },
  { icon: LuTarget, title: "step3Title", body: "step3Body" },
] as const;

export default function DailyView() {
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
  /** A friend's "beat my Daily" link (lib/dailyChallenge.ts), if this visit came through one. */
  const challenge = parseChallenge(useSearchParams());
  /** Another day's link is a different puzzle: only today's gets a verdict. */
  const sameDay = challenge !== undefined && daily.today?.number === challenge.number;
  const outcome =
    sameDay && daily.result
      ? versus({ ...daily.result, nickname, mask: maskOf(daily.result.markedAtBingo) }, challenge)
      : undefined;
  /** This player's own challenge link, once they have a result to dare others with. */
  const myChallenge =
    daily.result && nickname.trim()
      ? challengeQuery({
          nickname: nickname.trim(),
          number: daily.result.number,
          score: daily.result.score,
          calls: daily.result.callsToBingo,
          mask: maskOf(daily.result.markedAtBingo),
        })
      : undefined;
  /** The replay on the board has finished: BINGO, rank and the share card come in after it. */
  const [replayDone, setReplayDone] = useState(false);
  // The server tags the viewer's own row: nicknames aren't unique.
  const rankIndex = daily.leaderboard?.findIndex((entry) => entry.me) ?? -1;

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
    <main className="mx-auto w-full max-w-5xl py-4 sm:py-6">
      {/* Shared content-surface header (components/shell/PageHeader.tsx). The
          leaderboard is this page's one secondary action, so it lives in the
          header slot rather than trailing the card. */}
      <PageHeader label={t.headerLabel} title={t.title}>
        {t.subtitle}
      </PageHeader>

      {challenge && (
        <section className="relative mb-5 flex items-center gap-4 rounded-3xl bg-card p-4 card-lit sm:p-5">
          <GiltFrame corners={false} className="rounded-3xl" />
          <div aria-hidden className="relative grid shrink-0 grid-cols-5 gap-0.5 rounded-lg bg-hall-deep p-1">
            {cellsOf(challenge.mask).map((on, i) => (
              <span key={i} className={`size-2.5 rounded-[2px] sm:size-3 ${on ? "bg-gold-bright" : "bg-card"}`} />
            ))}
          </div>
          <div className="relative min-w-0 flex-1 space-y-1 text-left">
            <p className="font-display text-sm font-bold text-cream sm:text-base">
              {(outcome ? t.challenge[outcome] : t.challenge.dare)
                .replace("{calls}", String(challenge.calls))
                .replace("{score}", String(challenge.score))
                .replace("{n}", String(challenge.number))
                // Last, and through a function: a "{n}", "$&" or "$'" in the name stays literal.
                .replace("{name}", () => challenge.nickname)}
            </p>
            {daily.today && daily.today.number !== challenge.number && (
              <p className="text-xs text-cream-muted">
                {t.challenge.otherDay
                  .replace("{n}", String(challenge.number))
                  .replace("{today}", String(daily.today.number))}
              </p>
            )}
          </div>
        </section>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        <div className="space-y-5 text-center">
          {/* Main card: the portrait art becomes the CARD's background (not the page's)
          - art lives INSIDE cards in this language (spec 2026-09-04 §1). The scrim
          is required either way: the lower half of the art is bright snow, and
          cream text wouldn't be readable over it. */}
          <section className="relative overflow-hidden rounded-3xl bg-card card-lit">
            <Image
              src="/images/world.webp"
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
                    <label htmlFor="daily-nickname" className="font-game text-xs tracking-wide text-cream-muted">
                      {t.nameLabel}
                    </label>
                    <input
                      id="daily-nickname"
                      value={nickname}
                      onChange={(event) => session.setNickname(event.target.value)}
                      placeholder={t.nicknameLabel}
                      maxLength={NICKNAME_MAX_LENGTH}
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
                    <p className="text-xs text-cream-muted">{t.oneAttempt}</p>
                  </div>
                </form>
              )}

              {/* The first play of the day is final: say so when the card is that earlier play. */}
              {daily.result?.alreadyPlayed && (
                <p className="mx-auto max-w-xs text-xs text-cream-muted">{t.result.alreadyPlayed}</p>
              )}

              {daily.result && daily.playedBoard && (
                <DailyReplay
                  numbers={daily.playedBoard}
                  marked={daily.result.markedAtBingo}
                  calls={daily.result.callsToBingo}
                  animate={daily.fresh}
                  onDone={() => setReplayDone(true)}
                />
              )}

              {daily.result && (replayDone || !daily.playedBoard) && (
                <div className="rise-in space-y-4">
                  <BingoLetters count={5} />
                  {rankIndex >= 0 && (
                    <p className="font-game text-sm tracking-wide text-cream-muted">
                      {t.yourRank} <span className="title-game ml-1 text-2xl">#{rankIndex + 1}</span>
                    </p>
                  )}
                  <DailyResult
                    number={daily.result.number}
                    score={daily.result.score}
                    callsToBingo={daily.result.callsToBingo}
                    shareCard={shareCard}
                    markedAtBingo={daily.result.markedAtBingo}
                    copied={copied}
                    onCopy={handleCopy}
                    challengeQuery={myChallenge}
                  />
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          {/* The rules, always in view: a daily puzzle nobody explains is a puzzle nobody plays twice. */}
          <section
            className="game-card rise-in rounded-3xl p-5"
            style={{ "--rise-delay": "80ms" } as React.CSSProperties}
          >
            <h2 className="heading-game mb-4 text-lg">{t.howTitle}</h2>
            <ol className="space-y-4">
              {STEPS.map(({ icon: Icon, title, body }, index) => (
                <li key={title} className="flex gap-3">
                  <span className="gold-coin grid size-10 shrink-0 place-items-center rounded-full">
                    <Icon aria-hidden className="size-5 text-[#6b3d06]" />
                  </span>
                  <div>
                    <p className="font-game text-sm tracking-wide text-cream">
                      {index + 1}. {t[title]}
                    </p>
                    <p className="text-sm text-cream-muted">{t[body]}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section
            className="game-card rise-in rounded-3xl p-5"
            style={{ "--rise-delay": "160ms" } as React.CSSProperties}
          >
            <h2 className="heading-game mb-4 flex items-center gap-2 text-lg">
              <LuCrown aria-hidden className="size-5 text-gold" />
              {t.leaderboard.title}
            </h2>
            {daily.leaderboard ? (
              <DailyLeaderboard entries={daily.leaderboard} />
            ) : (
              <p className="text-center text-sm text-cream-muted">{strings[locale].common.loading}</p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
