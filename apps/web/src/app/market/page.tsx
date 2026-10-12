"use client";

import { skillArtUrl } from "@thebingofi/ui";
import Image from "next/image";
import { useEffect, useState } from "react";

import { formatEther } from "viem";
import { LuExternalLink } from "react-icons/lu";

import Dialog from "@/components/Dialog";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import SkillDetail from "@/components/SkillDetail";
import SkillMarketCard, { type BuyStatus } from "@/components/SkillMarketCard";
import SkillCardSkeleton from "@/components/SkillCardSkeleton";
import SkillMedia from "@/components/SkillMedia";
import SkillTierBadge from "@/components/SkillTierBadge";
import PageHeader from "@/components/shell/PageHeader";
import { useBuySkill } from "@/hooks/useBuySkill";
import { useLocale } from "@thebingofi/i18n/react";
import { useMarketplaceSales } from "@/hooks/useMarketplaceSales";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillMetadata } from "@/hooks/useSkillMetadata";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useSkillPrices } from "@/hooks/useSkillPrices";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { contractAddresses, explorerAddressUrl } from "@/lib/chain";
import { tierForMaxSupply } from "@/lib/skillTier";

/** Shared by the hero and its loading state so the two never differ in height. */
const HERO_SHELL = "relative overflow-hidden rounded-3xl bg-card card-lit min-h-80 sm:min-h-[22rem]";

/**
 * Primary-sale storefront (contracts/README.md's "Purchase flow (user)"):
 * on-chain catalog (SkillRegistry) + dynamic price (Marketplace.priceOf,
 * refreshed periodically - hooks/useSkillPrices.ts) + stock (Marketplace.
 * sales) + your balance (SkillCollection.balanceOfBatch) + off-chain
 * metadata (GET /metadata/:id.json), all read-only and visible without a
 * wallet - buying (Marketplace.buy) needs one connected.
 */
export default function MarketPage() {
  const locale = useLocale();
  const t = strings[locale].market;
  const wallet = useWallet();

  const catalog = useSkillCatalog();
  const skillIds = catalog.catalog?.map((entry) => entry.skillId) ?? [];
  const ownership = useSkillOwnership(wallet.address, skillIds);
  const sales = useMarketplaceSales(skillIds);
  const prices = useSkillPrices(skillIds);
  const metadata = useSkillMetadata(skillIds);
  const buy = useBuySkill();

  const [amounts, setAmounts] = useState<Record<number, number>>({});
  const [buyingSkillId, setBuyingSkillId] = useState<number | null>(null);
  /** Skill whose detail dialog is open; null = closed. */
  const [detailSkillId, setDetailSkillId] = useState<number | null>(null);

  useEffect(() => {
    // Ownership refreshes itself: useBuySkill invalidates it on confirmation.
    if (buy.isConfirmed && buyingSkillId !== null) {
      sales.reload();
      prices.reload();
    }
    // Only re-run when the tx actually confirms - sales/prices.reload are stable-enough setters, re-including them would just re-trigger on every catalog refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buy.isConfirmed]);

  function amountFor(skillId: number): number {
    return amounts[skillId] ?? 1;
  }

  function statusFor(skillId: number): BuyStatus {
    if (buyingSkillId !== skillId) return "idle";
    if (buy.errorKind) return "error";
    if (buy.isConfirmed) return "success";
    if (buy.isConfirming) return "confirming";
    if (buy.isSubmitting) return "submitting";
    return "idle";
  }

  const anyBuyInFlight = buy.isSubmitting || buy.isConfirming;

  function handleBuy(skillId: number, priceWei: bigint) {
    if (anyBuyInFlight) return;
    setBuyingSkillId(skillId);
    buy.buy(skillId, amountFor(skillId), priceWei).catch(() => {
      // Surfaced via buy.errorKind / statusFor above - avoid an unhandled rejection.
    });
  }

  const detailEntry = (catalog.catalog ?? []).find((entry) => entry.skillId === detailSkillId);

  // Spotlight: the skill with the smallest maxSupply whose sale has already
  // loaded - the rarest is the most worth featuring at the top of the page.
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const spotlight = (catalog.catalog ?? [])
    .filter((entry) => sales.sales.has(entry.skillId))
    .sort((a, b) => Number(sales.sales.get(a.skillId)!.maxSupply - sales.sales.get(b.skillId)!.maxSupply))[0];
  const spotlightSale = spotlight ? sales.sales.get(spotlight.skillId) : undefined;
  const spotlightMetadata = spotlight ? metadata.metadata.get(spotlight.skillId) : undefined;
  const spotlightTier = spotlightSale ? tierForMaxSupply(spotlightSale.maxSupply) : undefined;
  const spotlightPrice = spotlight ? prices.prices.get(spotlight.skillId) : undefined;
  const spotlightName = spotlight
    ? (spotlightMetadata?.name ?? effectNames[spotlight.effectType] ?? spotlight.effectType)
    : "";
  const spotlightSoldOut = spotlightSale ? spotlightSale.maxSupply - spotlightSale.minted <= 0n : false;
  // Same gate the cards use, minus the price read - the hero's CTA only OPENS
  // the detail dialog (where the real, wallet-gated buy button lives), so it
  // stays clickable for guests and only its styling reflects the gate.
  const spotlightBuyable =
    wallet.isConnected &&
    !wallet.wrongNetwork &&
    spotlightSale?.active === true &&
    !spotlightSoldOut &&
    spotlight?.active === true;

  return (
    // The shell's container (max-w-7xl, inset by the icon rail and, from
    // xl:, the right rail) is the whole width budget now. This page used to
    // break out of it with `left-1/2 w-screen -translate-x-1/2` for a wider
    // showcase row, which slid straight underneath the right rail.
    <main className="w-full pb-12 pt-4 sm:pb-16 sm:pt-6">
      {/* Hero: ONE art-filled panel featuring the spotlight skill, the way a
          game storefront leads with a key art slot. It is a promo, not the
          page heading - the surface is titled by the PageHeader below, so the
          page keeps exactly one h1. */}
      {spotlight ? (
        <section className={`${HERO_SHELL} flex flex-col justify-end`}>
          {/* Two art layers: a local key-art plate that always resolves, and
              the skill's own illustration on top. Skill art comes from
              GET /metadata/:id.json, whose URLs are still placeholders that
              may not resolve (apps/server/API.md's ASSET_BASE_URL) - when
              SkillMedia falls back to its initials tile, the plate below
              keeps the hero from becoming a flat rectangle. */}
          <Image
            src="/images/world.webp"
            alt=""
            fill
            priority
            sizes="(max-width: 1280px) 100vw, 1100px"
            className="object-cover object-bottom"
          />
          {/* SkillMedia hard-codes `object-top`, which is right for a portrait
              tile and wrong for a wide hero band - it would show nothing but
              the art's top edge. A descendant selector outranks that utility
              (0,1,1 vs 0,1,0) without changing the shared component. */}
          <div aria-hidden className="absolute inset-0 [&_img]:object-center [&_video]:object-center">
            <SkillMedia
              imageUrl={spotlightMetadata?.image ?? skillArtUrl(spotlight.effectType)}
              animationUrl={spotlightMetadata?.animation_url}
              label={spotlightName}
              className="h-full w-full"
            />
          </div>
          {/* Both scrims are `hall-deep` now: the art sits INSIDE the card and
              the copy reads over a hall-deep well, never over the raw illustration
              (spec 2026-09-04 §1). */}
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-r from-hall-deep via-hall-deep/85 to-hall-deep/20"
          />
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-t from-hall-deep via-hall-deep/30 to-transparent"
          />

          {/* GILT (spec 2026-09-04 §4): the storefront's key-art slot is this
              page's one showcase moment, so it takes the full ornate frame -
              hairline, aura and the four filigree corners - as a
              pointer-transparent overlay over the art and its scrims. */}
          <GiltFrame className="rounded-3xl" />

          <p className="absolute left-5 top-5 max-w-xs font-display text-sm font-bold leading-snug text-cream sm:left-8 sm:top-8">
            {t.heroTitle}
          </p>

          <div className="relative max-w-lg space-y-2 p-5 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              {/* Gold micro-label, the same rank of heading `home/HomeCard`
                  and the shell's right-rail modules print in gold. */}
              <p className="font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">
                {t.spotlightLabel}
              </p>
              {spotlightTier && <SkillTierBadge tier={spotlightTier} />}
            </div>
            {/* The featured skill's name is the hero's DISPLAY moment (spec
                2026-09-04 §3): `font-regal` tracked caps in gilt gradient
                TEXT - `.text-gilt`, whose stops all clear AA, never
                `--gradient-gilt`, whose dark stop would fail as text. It is
                one of the four display moments LUMEN (spec 2026-09-04 §5)
                gives the strong bloom to. */}
            <h2 className="font-regal text-3xl font-bold uppercase leading-none tracking-[0.04em] text-gilt text-gilt-bloom sm:text-5xl">
              {spotlightName}
            </h2>
            <p className="text-xs leading-relaxed text-cream-muted">{t.spotlightNote}</p>
            <p className="flex items-baseline gap-1.5 pt-1">
              {/* The price is the hero's one big numeral, which spec §3 lists
                  among the display moments that go gilt; the ETH unit beside
                  it stays a quiet cream-muted label. */}
              <span className="font-regal text-2xl font-bold text-gilt">
                {spotlightPrice === undefined ? "—" : formatEther(spotlightPrice)}
              </span>
              <span className="text-sm text-cream-muted">ETH</span>
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {/* The hero CTA becomes the ornate plaque (spec §4). Same
                  `onClick`, same label, same never-disabled behaviour - it
                  only OPENS the detail dialog, where the real wallet-gated
                  buy button lives, so a guest must still be able to press it.
                  The gate that used to be carried by the arctic-vs-muted fill
                  is now carried by the plaque's weight: gold is frame, never
                  fill, so an ungated CTA reads at full strength and a gated
                  one dims. */}
              <GiltButton
                type="button"
                onClick={() => setDetailSkillId(spotlight.skillId)}
                className={spotlightBuyable ? "" : "opacity-70"}
              >
                {spotlightSoldOut ? t.soldOut : t.buy}
              </GiltButton>
              <a
                href="#catalog"
                className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 font-display text-sm font-semibold text-cream-muted transition-colors hover:text-cream"
              >
                {t.heroCta} →
              </a>
            </div>
          </div>
        </section>
      ) : (
        <section aria-hidden className={`${HERO_SHELL} animate-pulse`}>
          <div className="absolute inset-x-5 bottom-5 space-y-3 sm:inset-x-8 sm:bottom-8">
            <div className="h-3 w-24 rounded bg-card-raised/40" />
            <div className="h-10 w-2/3 max-w-sm rounded bg-card-raised/40" />
            <div className="h-3 w-1/2 max-w-xs rounded bg-card-raised/40" />
            <div className="h-8 w-32 rounded-full bg-card-raised/40" />
          </div>
        </section>
      )}

      {/* The surface's header proper (components/shell/PageHeader.tsx - the
          hero above is a promo, not the heading): the contract link is its
          right-side action. The wrapper keeps the #catalog anchor the hero
          CTA scrolls to. */}
      <div id="catalog" className="mt-8 scroll-mt-24">
        <PageHeader
          label={t.title}
          title={t.catalogTitle}
          action={
            <a
              href={explorerAddressUrl(contractAddresses.marketplace)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-cream-muted transition-colors hover:text-cream"
            >
              {t.viewOnExplorer}
              <LuExternalLink aria-hidden className="size-3.5" />
            </a>
          }
        >
          {t.subtitle}
        </PageHeader>
      </div>

      <div className="space-y-3">
        {/* Credit is real-money backed and opens once a payment rail exists (server CREDIT_OPEN). */}
        <p className="rounded-2xl bg-hall-deep px-4 py-2.5 text-center text-xs text-cream-muted">{t.creditSoon}</p>
        {!wallet.isConnected && (
          /* A nudge, not an alarm: a gold line in a hall-deep well, the same
             treatment NicknameField's "you still owe a nickname" hint uses. */
          <p className="rounded-2xl bg-hall-deep px-4 py-2.5 text-center text-xs text-gold">{t.connectPrompt}</p>
        )}
        {wallet.wrongNetwork && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl bg-hall-deep px-4 py-2.5 text-center text-xs text-gold">
            <span>{t.wrongNetworkPrompt}</span>
            <button
              type="button"
              onClick={wallet.switchToGiwaSepolia}
              disabled={wallet.isSwitchingNetwork}
              className="font-display font-semibold text-cream underline underline-offset-2 disabled:opacity-60"
            >
              {wallet.isSwitchingNetwork ? strings[locale].shell.switching : strings[locale].shell.switchNetwork}
            </button>
          </div>
        )}

        {/* Card-shaped skeleton: grid height doesn't jump once the on-chain
            data lands, and the count approximates the existing catalog. */}
        {catalog.loading && !catalog.catalog && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {Array.from({ length: 5 }, (_, index) => (
              <SkillCardSkeleton key={index} />
            ))}
          </ul>
        )}
        {/* Page-level failures get the same calm treatment as a Home card's
            (spec 2026-09-04 §2): a muted note in a hall-deep well, `role="alert"`
            kept - quiet to look at, not hidden from assistive tech. */}
        {/* useSkillCatalog/useMarketplaceSales read on-chain (viem RPC calls,
            not the server's ApiEnvelope), so they only ever carry an English
            diagnostic - no wire ErrorCode exists to look up. Routed through
            errorMessage() anyway (code always undefined here, so this is a
            same-text passthrough) rather than interpolated raw, so the line
            uses the same shared localizer every other page's error line does -
            see the task-3 report for why the hooks' `error` state itself stays
            a plain string instead of being reshaped to UiError (spec
            2026-09-04 §3). */}
        {catalog.error && (
          <p role="alert" className="rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted">
            {t.error}: {errorMessage(strings[locale], undefined, catalog.error)}
          </p>
        )}
        {sales.error && (
          <p role="alert" className="rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted">
            {t.error}: {errorMessage(strings[locale], undefined, sales.error)}
          </p>
        )}

        {catalog.catalog && catalog.catalog.length === 0 && (
          <p className="text-center text-xs text-cream-muted">{t.empty}</p>
        )}

        {catalog.catalog && catalog.catalog.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {catalog.catalog.map((entry) => (
              <SkillMarketCard
                key={entry.skillId}
                entry={entry}
                sale={sales.sales.get(entry.skillId)}
                currentPrice={prices.prices.get(entry.skillId)}
                priceLoading={prices.loading && !prices.prices.has(entry.skillId)}
                metadata={metadata.metadata.get(entry.skillId)}
                onBuy={() => setDetailSkillId(entry.skillId)}
              />
            ))}
          </ul>
        )}

        <p className="pt-1 text-center text-[0.7rem] text-cream-muted">{t.refundNote}</p>
      </div>

      <Dialog open={detailEntry !== undefined} size="lg" title={t.detailsTitle} onClose={() => setDetailSkillId(null)}>
        {detailEntry && (
          <SkillDetail
            entry={detailEntry}
            sale={sales.sales.get(detailEntry.skillId)}
            currentPrice={prices.prices.get(detailEntry.skillId)}
            metadata={metadata.metadata.get(detailEntry.skillId)}
            ownedBalance={ownership.balances.get(detailEntry.skillId) ?? 0n}
            amount={amountFor(detailEntry.skillId)}
            onAmountChange={(amount) => setAmounts((prev) => ({ ...prev, [detailEntry.skillId]: amount }))}
            walletConnected={wallet.isConnected}
            wrongNetwork={wallet.wrongNetwork}
            switchingNetwork={wallet.isSwitchingNetwork}
            onSwitchNetwork={wallet.switchToGiwaSepolia}
            buyDisabled={anyBuyInFlight}
            buyStatus={statusFor(detailEntry.skillId)}
            buyErrorKind={buyingSkillId === detailEntry.skillId ? buy.errorKind : null}
            txHash={buyingSkillId === detailEntry.skillId ? buy.hash : undefined}
            onBuy={() => {
              const price = prices.prices.get(detailEntry.skillId);
              if (price !== undefined) handleBuy(detailEntry.skillId, price);
            }}
          />
        )}
      </Dialog>
    </main>
  );
}
