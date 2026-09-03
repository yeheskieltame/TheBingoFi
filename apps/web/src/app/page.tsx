"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import {
  DailyCard,
  LeaderboardPeekCard,
  OwnedSkillsCard,
  PlayHeroCard,
  QuestSnapshotCard,
} from "@/components/home/DashboardCards";
import PlayerBanner from "@/components/home/PlayerBanner";
import { useDailyChallenge } from "@/hooks/useDailyChallenge";
import { useProgression } from "@/hooks/useProgression";
import { useQuests } from "@/hooks/useQuests";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillMetadata } from "@/hooks/useSkillMetadata";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { getStoredDailyRecord, getStoredNickname, setStoredNickname } from "@/lib/storage";

/**
 * Home: the launcher's dashboard. It picks no game mode any more - that is
 * the /play hub's job since wave 1 - it answers "who am I, and what is worth
 * doing right now": the progression banner, one dominant PLAY card, and a
 * peek at the daily challenge, the quests closest to done, the skills this
 * wallet owns and today's leaderboard.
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

export default function Home() {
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

  // Lazy initializer (not an effect): the stored nickname and daily record
  // only exist in the browser, so they are read once at first render...
  const [nickname, setNickname] = useState(() => getStoredNickname());
  const dailyRecord = useMemo(() => getStoredDailyRecord(), []);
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

  function handleNicknameChange(value: string) {
    setNickname(value);
    setStoredNickname(value);
  }

  const chainError = catalog.error ?? ownership.error;

  return (
    <main className="space-y-4 py-2 sm:py-4">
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
        <DailyCard
          today={daily.today}
          error={daily.error}
          record={mounted ? dailyRecord : null}
          className="lg:col-span-5"
        />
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
