"use client";

import { useMemo, useSyncExternalStore } from "react";

import { LuStar } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import {
  DailyCard,
  LeaderboardPeekCard,
  OwnedSkillsCard,
  PlayHeroCard,
  QuestSnapshotCard,
} from "@/components/home/DashboardCards";
import PlayerBanner from "@/components/home/PlayerBanner";
import HeroCub from "@/components/home/HeroCub";
import { useSession } from "@/components/SessionProvider";
import { useDailyChallenge } from "@/hooks/useDailyChallenge";
import { useProgression } from "@/hooks/useProgression";
import { useQuests } from "@/hooks/useQuests";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillMetadata } from "@/hooks/useSkillMetadata";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { greetingKeyFor, nameWidthUnits, stackedGreeting } from "@/lib/greeting";
import { clampNickname } from "@/lib/playerName";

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

  // Session-scoped identity (Phase 17): nickname and its setter come from
  // components/SessionProvider.tsx, so the greeting/banner show the ACTIVE
  // account's name - a wallet-bound account's name only while its wallet is
  // connected. The session snapshot is already hydration-safe (its server
  // snapshot is the fresh-guest constant), so no extra gating is needed for
  // the name itself...
  const session = useSession();
  const nickname = session.nickname;
  // ...but the greeting's time-of-day is a LOCAL clock reading, so it still
  // waits for mount. useSyncExternalStore, not setState-in-effect: the
  // server snapshot is false, the client snapshot true, and the real values
  // swap in right after hydration (same pattern as app/play/page.tsx).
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
  const displayName = clampNickname(nickname) || t.shell.guest;
  // Split rather than `.replace()`: the name is printed as gilt display caps
  // while the rest of the line stays `cream` Nunito, so the two halves of
  // the sentence have to be separate nodes. Before mount the template is just
  // "{name}", which yields the bare name exactly as before. Both locales place
  // `{name}` once, at opposite ends of the line, so the order is preserved by
  // construction - lib/greeting.ts's `stackedGreeting` is what turns that
  // into the two-line arrangement, including ko's glued honorific.
  const greetingTemplate = mounted ? t.home[GREETING_KEYS[greetingKeyFor(new Date().getHours())]] : "{name}";
  const greeting = stackedGreeting(greetingTemplate);

  const chainError = catalog.error ?? ownership.error;

  return (
    <main className="relative space-y-5 py-2 sm:py-4">
      {/* The lobby's top row: the greeting with the mascot out in the world
          beside it (left), the level card (right), after the reference. */}
      <section className="relative grid items-end gap-4 lg:grid-cols-12">
        {/* A size container: the name line sizes itself to the room beside the mascot (globals.css .greeting-name). */}
        <header className="@container relative min-h-44 lg:col-span-6 lg:min-h-56">
          <h1 className="relative z-10 text-cream">
            {!greeting.leadBelow && greeting.lead.length > 0 && (
              <span className="block font-game text-sm uppercase tracking-[0.3em] text-[#9fb4ff] sm:text-base">
                {greeting.lead}
              </span>
            )}
            {/* Which line leads is the locale template's call (lib/greeting.ts's
                stackedGreeting); ko keeps "님," welded to the name. */}
            <span
              className="title-game greeting-name mt-1 uppercase leading-[1.05]"
              style={{ "--name-units": nameWidthUnits(displayName + greeting.glue) } as React.CSSProperties}
            >
              {displayName}
              {greeting.glue}
            </span>
            <LuStar
              aria-hidden
              className="twinkle ml-2 inline-block size-8 fill-[#ffd66b] align-top text-[#ffd66b] sm:size-10"
            />
            {greeting.leadBelow && greeting.lead.length > 0 && (
              <span className="mt-1 block font-game text-sm uppercase tracking-[0.2em] text-[#9fb4ff] sm:text-base">
                {greeting.lead}
              </span>
            )}
          </h1>
          <p className="relative z-10 mt-1 font-display text-sm font-bold text-cream/90">{t.home.greetingSub}</p>
          <HeroCub />
        </header>

        <div className="lg:col-span-6">
          <PlayerBanner
            progression={progression}
            error={progressionError}
            nickname={nickname}
            onNicknameChange={session.setNickname}
          />
        </div>
      </section>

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
