"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { LuChevronRight, LuUser, LuWallet } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import NicknameField from "@/components/NicknameField";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import GiltRing from "@/components/ornament/GiltRing";
import ProfileSkillCard from "@/components/ProfileSkillCard";
import { CardError, CardSkeleton } from "@/components/home/HomeCard";
import PageHeader from "@/components/shell/PageHeader";
import { useMarketplaceSales } from "@/hooks/useMarketplaceSales";
import { useProgression } from "@/hooks/useProgression";
import { useQuests } from "@/hooks/useQuests";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { truncateAddress } from "@/lib/chain";
import { playerChipDisplay } from "@/lib/playerChip";
import { questSummary } from "@/lib/profileStats";
import { tierForMaxSupply } from "@/lib/skillTier";
import { getStoredNickname, setStoredNickname } from "@/lib/storage";

/**
 * The player's OWN account page - "who am I here": nickname (editable in
 * place), progress off GET /progression, a quest-progress summary, and the
 * on-chain collection once a wallet is linked. Deliberately NOT the same
 * surface as app/profile/[address]/page.tsx, which is the public,
 * shareable collection card for any wallet address and stays exactly that;
 * this one is private, needs no address in the URL, and works for a guest.
 *
 * Privacy rule (wave-2 spec §3, "Risks"): the stable accountId is an
 * identifier for this browser's account, not a handle - it NEVER goes into a
 * URL, a share text, or any rendered string. The only shareable identity here
 * is the linked wallet, and sharing is done from /profile/<address>, which is
 * where the share buttons already live.
 *
 * Honesty (CLAUDE.md - the server is authoritative): a known account whose
 * progression has not landed yet renders a skeleton, and a quest summary the
 * server has said nothing about renders a dash. No zero is printed unless the
 * server (or the genuinely-zero guest state, see lib/progression.ts) said so.
 */

/** Mount-state never changes after hydrate, so there is nothing to subscribe to (same trick as app/page.tsx). */
const subscribeNoop = () => () => {};

/**
 * The identity disc's jewelled frame. `GiltRing` sizes in px and insets its
 * child to 78%, so 80px puts the existing `size-16` (64px) disc exactly inside
 * the band - the same medallion diameter Home's banner uses.
 */
const AVATAR_RING_SIZE = 80;

/** The gold `font-regal` 10px micro-label every card on this page titles itself with (the same rank of heading `home/HomeCard` prints in gold). */
const CARD_LABEL_CLASS = "font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold";

export default function MyProfilePage() {
  const locale = useLocale();
  const t = strings[locale];
  const wallet = useWallet();

  const { progression, accountId, error: progressionError } = useProgression();
  const quests = useQuests();

  // A guest owns nothing on chain, so the catalog RPC is skipped entirely
  // until a wallet is connected (the hook's `enabled` flag, as on Home).
  const catalog = useSkillCatalog(wallet.isConnected);
  const catalogSkillIds = useMemo(() => catalog.catalog?.map((entry) => entry.skillId) ?? [], [catalog.catalog]);
  const ownership = useSkillOwnership(wallet.address, catalogSkillIds);
  // maxSupply -> rarity tier, the same source /market and the public profile use.
  const sales = useMarketplaceSales(catalogSkillIds);

  // Lazy initializer (not an effect): the stored nickname only exists in the
  // browser, so it is read once at first render...
  const [nickname, setNickname] = useState(() => getStoredNickname());
  // ...but it is rendered in the PAGE BODY (title + input), so the first
  // client render has to match server HTML produced without localStorage.
  // useSyncExternalStore, not setState-in-effect: the server snapshot is
  // false, the client snapshot true, and the real value swaps in right after
  // hydration (same pattern as app/page.tsx).
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  const shownNickname = mounted ? nickname : "";
  // The same derivation the shell chip prints (name, avatar initial, and the
  // tint seeded on the accountId so the disc survives a rename) - one tested
  // rule, two surfaces, rather than a second copy of it here.
  const display = playerChipDisplay(progression, accountId, shownNickname);
  const summary = questSummary(quests.progress);

  const owned = (catalog.catalog ?? []).filter((entry) => (ownership.balances.get(entry.skillId) ?? 0n) > 0n);
  const chainError = catalog.error ?? ownership.error;

  function handleNicknameChange(value: string) {
    setNickname(value);
    setStoredNickname(value);
  }

  return (
    <main className="mx-auto max-w-4xl space-y-4 py-2 sm:py-4">
      {/* The header's micro-label is the very menu item that leads here
          (shell.myProfile), and the title is the player themself. */}
      <PageHeader label={t.shell.myProfile} title={display.name ?? t.myProfile.guestTitle}>
        {t.myProfile.subtitle}
      </PageHeader>

      {/* Identity: the avatar disc plus the nickname field, editable in place
          rather than behind a "settings" detour - the nickname is the one
          thing a player actually owns before a wallet. The PageHeader above
          already NAMES them, so the card deliberately does not repeat it. */}
      <section className="relative rounded-3xl bg-card p-4 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] sm:p-6">
        <GiltFrame className="rounded-3xl" />
        <div className="relative flex flex-wrap items-center gap-4 sm:gap-6">
          {/* GILT (spec 2026-09-04 §4): the tinted initial disc sits inside the
              jewelled ring, exactly as Home's banner and the shell chip wear
              it - the ring is `aria-hidden` decoration drawn on top, so the
              disc keeps its own box. */}
          <GiltRing size={AVATAR_RING_SIZE}>
            <span
              aria-hidden
              className={`grid size-16 shrink-0 place-items-center rounded-full font-display text-2xl font-bold text-cream ${display.tint}`}
            >
              {display.initial ?? <LuUser className="size-6" />}
            </span>
          </GiltRing>

          <div className="min-w-[12rem] flex-1 space-y-2">
            {/* Home's reason ("every match needs one"), not the /play hub's
                mode-picking default - this page picks no mode either. */}
            <NicknameField
              id="nickname-profile"
              value={shownNickname}
              onChange={handleNicknameChange}
              hint={t.home.nicknameHint}
            />
            {wallet.isConnected && wallet.address && (
              <p className="font-mono text-xs text-cream-muted" title={wallet.address}>
                {truncateAddress(wallet.address)}
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Progress: every number straight off GET /progression. The bar is
            the same xpIntoLevel/xpForNextLevel fraction the shell chip's bar
            and Home's ring fill from (lib/playerChip.ts's xpPercent) - one
            rule, three shapes. */}
        <section className="relative rounded-3xl bg-card p-4 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] sm:p-6">
          <GiltFrame className="rounded-3xl" />
          <h2 className={CARD_LABEL_CLASS}>{t.myProfile.statsTitle}</h2>

          {progression ? (
            <div className="mt-3 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  {/* The level is this page's display numeral (spec §3), so it
                      takes the regal face and the gilt gradient; the XP
                      fraction beside it stays mono cream-muted, and the bar
                      below stays arctic - gold frames, arctic progresses. */}
                  <span className="font-regal text-2xl font-bold text-gilt">
                    {t.shell.level.replace("{level}", String(progression.level))}
                  </span>
                  <span className="font-mono text-xs text-cream-muted">
                    {progression.xpIntoLevel}/{progression.xpForNextLevel} XP
                  </span>
                </div>
                <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-hall-deep">
                  <div className="h-full rounded-full bg-arctic" style={{ width: `${display.xpPercent}%` }} />
                </div>
              </div>

              <dl className="flex flex-wrap gap-6">
                {/* Gold micro-labels over cream values - the same split
                    `home/PlayerBanner` prints these two glory stats with. */}
                <div>
                  <dt className={CARD_LABEL_CLASS}>{t.home.seasonPoints}</dt>
                  <dd className="font-display text-xl font-bold text-cream">{progression.seasonPoints}</dd>
                </div>
                <div>
                  <dt className={CARD_LABEL_CLASS}>{t.home.record}</dt>
                  <dd className="font-display text-xl font-bold text-cream">
                    {t.home.recordValue
                      .replace("{wins}", String(progression.wins))
                      .replace("{played}", String(progression.matchesPlayed))}
                  </dd>
                </div>
              </dl>
            </div>
          ) : progressionError ? (
            <div className="mt-3">
              <CardError error={progressionError} />
            </div>
          ) : (
            // A known account whose fetch is still in flight: shapes only.
            <div className="mt-3">
              <CardSkeleton rows={3} />
            </div>
          )}
        </section>

        {/* Quests: a count, not a claim - what the fraction actually counts is
            spelled out under it, and the full list stays on /quests. */}
        <section className="relative flex flex-col rounded-3xl bg-card p-4 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] sm:p-6">
          <GiltFrame className="rounded-3xl" />
          <h2 className={CARD_LABEL_CLASS}>{t.home.quests}</h2>

          {quests.error && !summary ? (
            <div className="mt-3">
              <CardError error={quests.error} />
            </div>
          ) : (
            <div className="mt-3 space-y-1">
              <p className="font-regal text-2xl font-bold text-gilt">
                {summary
                  ? t.myProfile.questsValue
                      .replace("{completed}", String(summary.completed))
                      .replace("{total}", String(summary.total))
                  : // No progress rows yet (a guest, or a fetch still in
                    // flight) - a dash, never a "0 / 0" that would read as earned.
                    "—"}
              </p>
              <p className="text-xs leading-relaxed text-cream-muted">{t.myProfile.questsCaption}</p>
            </div>
          )}

          <Link
            href="/quests"
            className="mt-auto flex items-center gap-1.5 pt-4 font-display text-xs font-semibold text-cream-muted transition-colors hover:text-cream"
          >
            {t.myProfile.viewQuests}
            <LuChevronRight aria-hidden className="size-4 shrink-0" />
          </Link>
        </section>
      </div>

      {/* Wallet: the on-chain half of the account. Linked, it shows the same
          collection the public page does (ProfileSkillCard) and points at
          that page for sharing - the accountId above is never part of a URL.
          Unlinked, it is a nudge and nothing more: guest play is complete
          without a wallet (CLAUDE.md). */}
      <section className="relative rounded-3xl bg-card p-4 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)] sm:p-6">
        {/* Hairline only: this card holds the collection GRID, and each tile
            already carries its own gilt edge - filigree corners around a wall
            of framed tiles is the overdose the spec's Risks name. */}
        <GiltFrame corners={false} className="rounded-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <h2 className={CARD_LABEL_CLASS}>{t.myProfile.walletTitle}</h2>
          {wallet.isConnected && wallet.address && (
            <Link
              href={`/profile/${wallet.address}`}
              className="flex items-center gap-1.5 font-display text-xs font-semibold text-cream-muted transition-colors hover:text-cream"
            >
              {t.myProfile.viewPublicProfile}
              <LuChevronRight aria-hidden className="size-4 shrink-0" />
            </Link>
          )}
        </div>

        {wallet.isConnected ? (
          <div className="mt-3 space-y-3">
            <p className="text-xs leading-relaxed text-cream-muted">{t.myProfile.shareNote}</p>

            {catalog.loading && !catalog.catalog && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 4 }, (_, index) => (
                  <li key={index} aria-hidden className="aspect-[3/4] animate-pulse rounded-2xl bg-card-raised/40" />
                ))}
              </ul>
            )}

            {chainError && <CardError error={{ message: chainError }} />}

            {catalog.catalog && owned.length === 0 && (
              <p className="rounded-2xl bg-hall-deep px-4 py-6 text-center text-sm text-cream-muted">
                {t.home.skillsEmpty}
              </p>
            )}

            {owned.length > 0 && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {owned.map((entry) => {
                  const sale = sales.sales.get(entry.skillId);
                  return (
                    <ProfileSkillCard
                      key={entry.skillId}
                      entry={entry}
                      balance={ownership.balances.get(entry.skillId) ?? 0n}
                      tier={sale ? tierForMaxSupply(sale.maxSupply) : undefined}
                    />
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <p className="font-display text-sm font-semibold text-cream">{t.home.linkWalletNudge}</p>
            <p className="text-xs leading-relaxed text-cream-muted">{t.myProfile.walletGuestNote}</p>
            {/* The guest card's one action, so it becomes the plaque - same
                `onClick`, same disabled gate and the same `title` explaining a
                missing extension (a disabled button, never a blocker: nothing
                on this page needs a wallet). */}
            <GiltButton
              type="button"
              onClick={wallet.connect}
              disabled={wallet.isConnecting || !wallet.hasConnector}
              title={wallet.hasConnector ? undefined : t.shell.notInstalled}
            >
              <LuWallet aria-hidden className="size-4" />
              {wallet.isConnecting ? t.shell.connecting : t.shell.connect}
            </GiltButton>
          </div>
        )}
      </section>
    </main>
  );
}
