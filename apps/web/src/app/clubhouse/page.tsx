"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import PlazaComposer from "@/components/PlazaComposer";
import PlazaFeed from "@/components/PlazaFeed";
import ActivityFeed from "@/components/clubhouse/ActivityFeed";
import ClubPanel from "@/components/clubhouse/ClubPanel";
import { useClubs } from "@/hooks/useClubs";
import { useFeed } from "@/hooks/useFeed";
import { muteKey, useMutedPlayers } from "@/hooks/useMutedPlayers";
import PageHeader from "@/components/shell/PageHeader";
import { useSession } from "@/components/SessionProvider";
import { useLocale } from "@thebingofi/i18n/react";
import { useMarketplaceSales } from "@/hooks/useMarketplaceSales";
import { usePlaza } from "@/hooks/usePlaza";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillMetadata } from "@/hooks/useSkillMetadata";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { countText } from "@/lib/plural";
import { tierForMaxSupply, type SkillTier } from "@/lib/skillTier";
import { getStoredLastBoard } from "@/lib/storage";

type ClubhouseTab = "activity" | "club" | "posts";

/** The URL never changes under this page except through selectTab, so there is nothing to subscribe to. */
const subscribeNoop = () => () => {};

function tabFromUrl(): ClubhouseTab | null {
  const value = new URLSearchParams(window.location.search).get("tab");
  return value === "activity" || value === "club" || value === "posts" ? value : null;
}

/**
 * Global social feed (docs/social-growth.mdx "Clubhouse (née Plaza)") - guest play
 * works fully for posting/replying; connecting a wallet only unlocks
 * attaching an owned skill to a post ("Show off your skills"). Nickname
 * comes from the same localStorage key /play and /daily use (lib/storage.ts)
 * - if it's empty, this page asks for one inline rather than bouncing to "/"
 * (same ask-for-it-inline pattern as /daily's inline nickname field), so a
 * first-time visitor can land straight on /clubhouse and still read/join
 * the feed.
 */
export default function PlazaPage() {
  const locale = useLocale();
  const t = strings[locale].clubhouse;
  const wallet = useWallet();
  const plaza = usePlaza();
  const feed = useFeed();
  const clubs = useClubs();
  const mutes = useMutedPlayers();
  // `?tab=` opens a tab (Share to Clubhouse lands on Posts) and survives a
  // reload. Read after hydration: the server render has no URL to go by.
  const urlTab = useSyncExternalStore(subscribeNoop, tabFromUrl, () => null);
  const [pickedTab, setPickedTab] = useState<ClubhouseTab | null>(null);
  const tab = pickedTab ?? urlTab ?? "activity";
  function selectTab(key: ClubhouseTab) {
    setPickedTab(key);
    window.history.replaceState(null, "", key === "activity" ? "/clubhouse" : `/clubhouse?tab=${key}`);
  }

  // Session-scoped identity (Phase 17): posts/replies carry the ACTIVE
  // account's nickname (components/SessionProvider.tsx). The draft below is
  // only the inline "pick one first" gate's uncommitted text - the gate only
  // renders while the session nickname is empty, so it starts empty too.
  const session = useSession();
  const nickname = session.nickname;
  const moderation = {
    onReport: plaza.report,
    onMute: (author: { readonly nickname: string; readonly wallet?: string }) => mutes.toggle(muteKey(author)),
    self: nickname,
  };
  const [nicknameDraft, setNicknameDraft] = useState("");
  // Last-played board, if any (lib/storage.ts, saved by /play/match once a match
  // finishes - see lib/matchShare.ts) - powers the composer's "Attach
  // board" option below. Same lazy-useState-from-localStorage pattern as
  // `nickname` above.
  const [lastBoard] = useState(() => getStoredLastBoard());

  // Catalog is fetched regardless of wallet connection: any post/reply in
  // history may reference a skillId owned by someone ELSE, and rendering
  // its card (name/tier/art) needs the catalog either way. Only *which*
  // skills populate the "attach" dropdown depends on the connected
  // wallet's ownership (see ownership below).
  const catalog = useSkillCatalog();
  const catalogSkillIds = useMemo(() => catalog.catalog?.map((entry) => entry.skillId) ?? [], [catalog.catalog]);
  const sales = useMarketplaceSales(catalogSkillIds); // maxSupply -> tier, see skillTier() below
  const ownership = useSkillOwnership(wallet.address, catalogSkillIds);
  // GET /metadata/:id.json per catalog skill - real artwork/name for the
  // big PlazaSkillAttachment card (docs/social-growth.mdx), same source /market
  // uses (hooks/useSkillMetadata.ts).
  const metadata = useSkillMetadata(catalogSkillIds);

  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const catalogById = useMemo(
    () => new Map((catalog.catalog ?? []).map((entry) => [entry.skillId, entry] as const)),
    [catalog.catalog],
  );
  const ownedSkills = (catalog.catalog ?? []).filter((entry) => (ownership.balances.get(entry.skillId) ?? 0n) > 0n);

  /** Prefers the off-chain metadata's `name` (same precedence as /market's SkillMarketCard) - falls back to the effectType-derived name, then a bare "Skill #<id>" if the catalog hasn't loaded that id (yet). */
  function skillName(skillId: number): string {
    const metaName = metadata.metadata.get(skillId)?.name;
    if (metaName) return metaName;
    const entry = catalogById.get(skillId);
    if (!entry) return `Skill #${skillId}`;
    return effectNames[entry.effectType] ?? entry.effectType;
  }

  function skillTier(skillId: number): SkillTier | undefined {
    const sale = sales.sales.get(skillId);
    return sale ? tierForMaxSupply(sale.maxSupply) : undefined;
  }

  function skillImage(skillId: number): string | undefined {
    return metadata.metadata.get(skillId)?.image;
  }

  function handleSaveNickname(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = nicknameDraft.trim();
    if (!trimmed) return;
    session.setNickname(trimmed);
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 py-4 sm:py-6">
      {/* Shared content-surface header (components/shell/PageHeader.tsx) -
          same micro-label + display title as /market, /daily and /profile. */}
      <PageHeader label={t.headerLabel} title={t.title}>
        {t.subtitle}
      </PageHeader>

      {/* Calm state (spec 2026-09-04 §2): a muted note in a hall-deep well with
          its dismiss as a plain secondary pill - no red box, `role="alert"` kept. */}
      {plaza.error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted"
        >
          <span>{errorMessage(strings[locale], plaza.error.code, plaza.error.message)}</span>
          <button
            type="button"
            onClick={plaza.clearError}
            className="shrink-0 rounded-full bg-card-raised px-3 py-0.5 font-display text-xs font-semibold text-cream transition-colors hover:bg-arctic-deep"
          >
            {strings[locale].common.dismiss}
          </button>
        </div>
      )}

      {feed.error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted"
        >
          <span>{errorMessage(strings[locale], feed.error.code, feed.error.message)}</span>
          <button
            type="button"
            onClick={feed.clearError}
            className="shrink-0 rounded-full bg-card-raised px-3 py-0.5 font-display text-xs font-semibold text-cream transition-colors hover:bg-arctic-deep"
          >
            {strings[locale].common.dismiss}
          </button>
        </div>
      )}

      <div role="tablist" aria-label={t.title} className="flex gap-2 rounded-full bg-hall-deep/80 p-1">
        {(["activity", "club", "posts"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
            className={`flex-1 rounded-full px-4 py-2 font-display text-sm font-bold transition-colors ${
              tab === key
                ? "bg-arctic-deep text-cream shadow-[0_0_18px_-6px_rgb(198_160_84/0.6)]"
                : "text-cream-muted hover:text-cream"
            }`}
          >
            {key === "activity" ? t.feed.tabActivity : key === "club" ? t.clubs.tab : t.feed.tabPosts}
          </button>
        ))}
      </div>

      {mutes.muted.size > 0 && (
        <p className="px-1 text-xs text-cream-muted">
          {countText(t.mutedNote, mutes.muted.size)}{" "}
          <button
            type="button"
            onClick={mutes.clear}
            className="font-bold text-cream underline-offset-2 hover:underline"
          >
            {t.unmuteAll}
          </button>
        </p>
      )}

      {tab === "activity" && (
        <ActivityFeed
          events={feed.events}
          hasMore={feed.hasMore}
          muted={mutes.muted}
          onLoadMore={feed.loadMore}
          onStamp={feed.react}
        />
      )}

      {tab === "club" && (
        <ClubPanel clubs={clubs} nickname={nickname} muted={mutes.muted} onSetNickname={session.setNickname} />
      )}

      {tab === "posts" && (
        <>
          {/* Nickname gate closes ONLY the composer, never the feed below - see
          this page's doc + web/README.md: a first-time visitor without a
          nickname still sees every post/reply, just can't post/reply yet. */}
          {!nickname ? (
            <form onSubmit={handleSaveNickname} className="relative space-y-3 rounded-3xl bg-card p-5 card-lit">
              {/* While the gate is up it IS the page's primary card, so it wears
              the same frame the composer it replaces does. */}
              <GiltFrame className="rounded-3xl" />
              <label htmlFor="plaza-nickname" className="block font-display text-sm font-bold text-cream">
                {t.nicknamePrompt}
              </label>
              <div className="flex gap-2">
                <input
                  id="plaza-nickname"
                  value={nicknameDraft}
                  onChange={(event) => setNicknameDraft(event.target.value)}
                  placeholder={t.nicknameLabel}
                  maxLength={24}
                  className="flex-1 rounded-full bg-hall-deep px-4 py-2 text-cream placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                />
                {/* Same `type="submit"`, same disabled gate - the gate's primary
                action becomes the plaque (spec 2026-09-04 §4). */}
                <GiltButton type="submit" disabled={!nicknameDraft.trim()}>
                  {t.nicknameSave}
                </GiltButton>
              </div>
            </form>
          ) : (
            <div className="space-y-2">
              {wallet.isConnected ? (
                ownedSkills.length === 0 && <p className="px-1 text-xs text-cream-muted">{t.noSkillsOwned}</p>
              ) : (
                <p className="px-1 text-xs text-cream-muted">{t.connectForSkills}</p>
              )}

              <PlazaComposer
                nickname={nickname}
                placeholder={t.composerPlaceholder}
                submitLabel={t.send}
                sending={plaza.sending}
                onSubmit={(text, attachment) => plaza.send(nickname, text, attachment)}
                removeAttachmentLabel={t.removeAttachment}
                quickPhrases={Object.values(t.quickPhrases)}
                skillPicker={
                  ownedSkills.length > 0
                    ? {
                        label: t.attachSkillLabel,
                        noneLabel: t.attachSkillNone,
                        options: ownedSkills.map((entry) => ({
                          skillId: entry.skillId,
                          label: `${skillName(entry.skillId)} (#${entry.skillId})`,
                          name: skillName(entry.skillId),
                          tier: skillTier(entry.skillId),
                          imageUrl: skillImage(entry.skillId),
                        })),
                      }
                    : undefined
                }
                boardOption={
                  lastBoard
                    ? {
                        label: t.attachBoardLabel,
                        activeLabel: t.attachBoardActive,
                        numbers: lastBoard.numbers,
                        marked: lastBoard.marked,
                      }
                    : undefined
                }
              />
            </div>
          )}

          <PlazaFeed
            threads={plaza.threads}
            skillName={skillName}
            skillTier={skillTier}
            skillImage={skillImage}
            nickname={nickname}
            sending={plaza.sending}
            onReply={(parentId, text, attachment) => plaza.reply(nickname, text, parentId, attachment)}
            moderation={moderation}
            muted={mutes.muted}
          />
        </>
      )}
    </main>
  );
}
