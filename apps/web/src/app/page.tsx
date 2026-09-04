"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import { useLocale } from "@thebingofi/i18n/react";

import {
  DailyCard,
  LeaderboardPeekCard,
  OwnedSkillsCard,
  PlayHeroCard,
  QuestSnapshotCard,
} from "@/components/home/DashboardCards";
import PlayerBanner from "@/components/home/PlayerBanner";
import Sparkle from "@/components/ornament/Sparkle";
import { useDailyChallenge } from "@/hooks/useDailyChallenge";
import { useProgression } from "@/hooks/useProgression";
import { useQuests } from "@/hooks/useQuests";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillMetadata } from "@/hooks/useSkillMetadata";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { greetingKeyFor } from "@/lib/greeting";
import { getStoredNickname, setStoredNickname } from "@/lib/storage";

/**
 * Home: the launcher's dashboard. It picks no game mode any more - that is
 * the /play hub's job since wave 1 - it answers "who am I, and what is worth
 * doing right now": a greeting row that opens the page by name, the
 * progression banner, one dominant PLAY card, and a peek at the daily
 * challenge, the quests closest to done, the skills this wallet owns and
 * today's leaderboard.
 *
 * Every card's data is fetched CLIENT-side by the existing hooks and handed
 * down as props, one slice and one error per card (components/home/*). That
 * is the isolation rule: a failed fetch renders a compact error inside its
 * own card and never blanks a sibling - there is deliberately no page-level
 * early return on error or loading anywhere below.
 *
 * Honesty (CLAUDE.md - the server is authoritative): nothing on this page is
 * a client-side estimate. A card with no data yet shows a skeleton or a dash,
 * never a plausible-looking number.
 */

/** Mount-state never changes after hydrate, so there is nothing to subscribe to (same trick as app/play/page.tsx). */
const subscribeNoop = () => () => {};

/**
 * The `home.*` key each lib/greeting.ts bucket names. Spelled out rather
 * than built from a template string so the dictionary keys stay greppable
 * and typo-proof.
 */
const GREETING_KEYS = {
  morning: "greetingMorning",
  afternoon: "greetingAfternoon",
  evening: "greetingEvening",
} as const;

export default function Home() {
  const locale = useLocale();
  const t = strings[locale];
  const { progression, error: progressionError } = useProgression();
  const daily = useDailyChallenge();
  const quests = useQuests();
  const wallet = useWallet();

  // A guest never has skills to show, so the catalog RPC is skipped entirely
  // until a wallet is connected (the hook's `enabled` flag).
  const catalog = useSkillCatalog(wallet.isConnected);
  const catalogSkillIds = useMemo(() => catalog.catalog?.map((entry) => entry.skillId) ?? [], [catalog.catalog]);
  const ownership = useSkillOwnership(wallet.address, catalogSkillIds);
  // Per-skill art for the owned-skills peek, the same source /market uses.
  // It is decorative only: a missing/failed entry falls back to the
  // marketplace webp inside the card, never to a page-level error - and for
  // a guest there is no catalog, so no request is made at all.
  const metadata = useSkillMetadata(catalogSkillIds);

  // Lazy initializer (not an effect): the stored nickname only exists in
  // the browser, so it is read once at first render...
  const [nickname, setNickname] = useState(() => getStoredNickname());
  // ...but this page renders both the greeting and (for a guest) a
  // NicknameField in the PAGE BODY, so the first client render has to match
  // server HTML produced without localStorage. useSyncExternalStore, not
  // setState-in-effect: the server snapshot is false, the client snapshot
  // true, and the real values swap in right after hydration (same pattern as
  // app/play/page.tsx).
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  /**
   * The greeting row. The time of day is a LOCAL clock reading, so it exists
   * only after mount - before that (SSR and the first client pass, which
   * have no localStorage nickname either) the row prints the name alone,
   * then the full "Good evening, ..." line swaps in with the nickname. Same
   * `mounted` snapshot as everything else on this page: no hydration
   * mismatch, and no time-of-day word guessed on the server.
   */
  const displayName = (mounted ? nickname.trim() : "") || t.shell.guest;
  // Split rather than `.replace()`: the name is printed as gilt display caps
  // while the rest of the line stays `cream` Nunito, so the two halves of
  // the sentence have to be separate nodes. Before mount the template is just
  // "{name}", which yields the bare name exactly as before. Both locales place
  // `{name}` once, at opposite ends of the line, so the order is preserved by
  // construction.
  const greetingTemplate = mounted ? t.home[GREETING_KEYS[greetingKeyFor(new Date().getHours())]] : "{name}";
  const [greetingBefore = "", greetingAfter = ""] = greetingTemplate.split("{name}");

  function handleNicknameChange(value: string) {
    setNickname(value);
    setStoredNickname(value);
  }

  const chainError = catalog.error ?? ownership.error;

  return (
    <main className="space-y-4 py-2 sm:py-4">
      <header className="space-y-1">
        {/* GILT (spec 2026-09-04 §3/§4): the SENTENCE stays Nunito, only the
            NAME becomes the display moment - `font-regal` tracked caps in
            gilt gradient text. The gradient comes from `.text-gilt`, never
            from `--gradient-gilt` directly: that gradient's dark stop is
            2.8:1 on `hall` and fails AA as text (globals.css). The Sparkle
            closes the LINE rather than trailing the name, because ko places
            `{name}` first and glues an honorific to it ("{name}님, ...") -
            a glint between the two would split a word. */}
        <h1 className="font-display text-3xl font-bold tracking-tight text-cream sm:text-4xl">
          {greetingBefore}
          <span className="font-regal uppercase tracking-[0.06em] text-gilt">{displayName}</span>
          {greetingAfter}
          <Sparkle className="ml-2 inline-block size-4 align-baseline sm:size-5" />
        </h1>
        <p className="text-sm text-cream-muted">{t.home.greetingSub}</p>
      </header>

      <PlayerBanner
        progression={progression}
        error={progressionError}
        nickname={mounted ? nickname : ""}
        onNicknameChange={handleNicknameChange}
      />

      {/* Mobile stacks in reading order; from lg: a 12-column grid with the
          PLAY card holding the dominant 7 columns. */}
      <div className="grid gap-4 lg:grid-cols-12">
        <PlayHeroCard className="lg:col-span-7" />
        <DailyCard today={daily.today} error={daily.error} status={daily.streak} className="lg:col-span-5" />
        <QuestSnapshotCard
          quests={quests.quests}
          progress={quests.progress}
          error={quests.error}
          className="lg:col-span-5"
        />
        <OwnedSkillsCard
          walletConnected={wallet.isConnected}
          catalog={catalog.catalog}
          balances={ownership.balances}
          metadata={metadata.metadata}
          error={chainError ? { message: chainError } : null}
          className="lg:col-span-7"
        />
        <LeaderboardPeekCard entries={daily.leaderboard} error={daily.error} className="lg:col-span-12" />
      </div>
    </main>
  );
}
