import { skillArtUrl } from "@thebingofi/ui";
import Link from "next/link";

import { formatEther } from "viem";
import type { SkillMetadataResponse } from "@thebingofi/protocol";

import GiltFrame from "@/components/ornament/GiltFrame";
import Tilt3D from "@/components/Tilt3D";
import SkillMedia from "@/components/SkillMedia";
import SkillTierBadge from "@/components/SkillTierBadge";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import type { SaleInfo } from "@/hooks/useMarketplaceSales";
import { strings } from "@/i18n";
import { tierForMaxSupply } from "@/lib/skillTier";

/** Buy lifecycle for the detail dialog (SkillDetail) - re-exported here so /market's page.tsx keeps one import site. */
export type BuyStatus = "idle" | "submitting" | "confirming" | "success" | "error";

export interface SkillMarketCardProps {
  readonly entry: SkillCatalogEntry;
  readonly sale: SaleInfo | undefined;
  /** Marketplace.priceOf(skillId) - the current dynamic price, THE quote source (contracts/README.md's Dynamic Pricing). */
  readonly currentPrice: bigint | undefined;
  readonly priceLoading: boolean;
  readonly metadata: SkillMetadataResponse | undefined;
  /** Opens the skill detail dialog, where the wallet-gated purchase lives - see /market's page.tsx. */
  readonly onBuy: () => void;
}

/**
 * Dumb: one skill's marketplace listing - catalog metadata (on-chain +
 * GET /metadata/:id.json), dynamic price (`priceOf`) vs. base listing price
 * (discount/premium badge), and stock + scarcity tier. Used by /market's
 * page.tsx, which owns all the on-chain reads + metadata fetch.
 *
 * Exactly TWO actions on a card (user ruling 2026-09-05, replacing the
 * original three-affordance layout that was judged confusing):
 *   - "View details" - the whole art block is a link to the skill's own
 *     codex page (/market/[skillId]): story, how to use, strengths, live sale.
 *   - "Buy" - opens the detail dialog, where the real, wallet-gated buy
 *     button lives (so it stays clickable for guests, like /market's hero CTA).
 * The card itself never submits a transaction any more - amount picking,
 * wallet gating and tx feedback all live in the dialog.
 */
export default function SkillMarketCard({
  entry,
  sale,
  currentPrice,
  priceLoading,
  metadata,
  onBuy,
}: SkillMarketCardProps) {
  const locale = useLocale();
  const t = strings[locale].market;
  // Typed as Record<string, string>, see LoadoutPicker.tsx's same note.
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const fallbackName = effectNames[entry.effectType] ?? entry.effectType;
  const displayName = metadata?.name ?? fallbackName;
  /** Default art until the skill's metadata points to its own illustration. */
  const artUrl = metadata?.image ?? skillArtUrl(entry.effectType);

  const remaining = sale ? sale.maxSupply - sale.minted : 0n;
  const soldOut = sale ? remaining <= 0n : false;
  const tier = sale ? tierForMaxSupply(sale.maxSupply) : undefined;
  const stockPct = sale && sale.maxSupply > 0n ? Number((sale.minted * 100n) / sale.maxSupply) : 0;
  // The Buy button only OPENS the dialog (never submits a tx), so there is no
  // wallet gate here - like the hero CTA, it stays pressable for guests and
  // only dims when the sale can't currently sell (mirrors that CTA's rule).
  const buyable = sale?.active === true && !soldOut && entry.active;

  // Dynamic price vs. base listing price (contracts/README.md's Dynamic
  // Pricing: scarcity ramp pushes it up, demand decay pulls it down) - only
  // meaningful once both reads have resolved.
  let priceBadge: "discount" | "premium" | null = null;
  let pricePct = 0;
  if (sale && sale.basePrice > 0n && currentPrice !== undefined) {
    if (currentPrice < sale.basePrice) {
      pricePct = Number(((sale.basePrice - currentPrice) * 100n) / sale.basePrice);
      if (pricePct >= 1) priceBadge = "discount";
    } else if (currentPrice > sale.basePrice) {
      pricePct = Number(((currentPrice - sale.basePrice) * 100n) / sale.basePrice);
      if (pricePct >= 1) priceBadge = "premium";
    }
  }

  return (
    /* Art-first storefront card: the full square art, the name and tier
       under it, then a compact commerce block. The previous card
       stacked EVERYTHING on top of the art as an overlay, which forced the
       text over the illustration and left the buy row fighting the artwork
       for contrast. */
    <li className="list-none">
      {/* Tilts after the pointer like the play hub's mode cards, but gentler
          (8 / 6 degrees against their 15 / 12): this card carries a buy row. */}
      <Tilt3D className="h-full" radius="rounded-2xl" depth={8} maxY={8} maxX={6}>
        <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl bg-card card-lit transition hover:bg-card-raised">
          {/* GILT (spec 2026-09-04 §4): a storefront card is ART FIRST, so it gets
          the thin gilt edge and no filigree - the corners would compete with
          the illustration they frame. `z-10` puts the hairline over the art
          block; the frame is `pointer-events-none`, so the art's overlay
          link and the buy row underneath keep their whole hit areas. */}
          <GiltFrame corners={false} className="z-10 rounded-2xl" />
          <div className="relative w-full">
            {/* Skill art is a square card with its own gilt frame: shown whole, never cropped or scrimmed. */}
            <div className="relative aspect-square w-full overflow-hidden">
              <SkillMedia
                imageUrl={artUrl}
                animationUrl={metadata?.animation_url}
                label={displayName}
                className="absolute inset-0 h-full w-full transition-transform duration-500 group-hover:scale-105"
              />
            </div>

            {!entry.active && (
              <span className="absolute left-2 top-2 rounded-full bg-hall-deep/90 px-2 py-0.5 text-[0.7rem] text-cream-muted">
                {t.inactive}
              </span>
            )}

            <div className="space-y-1 p-2.5">
              <div className="flex items-center gap-1.5">
                {tier && <SkillTierBadge tier={tier} />}
                <span className="truncate text-[0.65rem] text-cream-muted">#{entry.skillId}</span>
              </div>
              <p className="truncate font-display text-sm font-bold leading-tight text-cream sm:text-base">
                {displayName}
              </p>
              {/* Visible details affordance; the accessible one is the overlay
              link's own label below, so this copy is not announced twice. */}
              <p
                aria-hidden
                className="text-[0.65rem] font-semibold text-cream-muted transition-colors group-hover:text-cream"
              >
                {t.viewDetails} →
              </p>
            </div>

            {/* "View details": the whole art block navigates to the skill's own
            codex page. An overlay link rather than a <Link> wrapped around
            the art because SkillMedia's initials fallback renders a <div>
            layout that shouldn't be re-parented inside an anchor. */}
            <Link
              href={`/market/${entry.skillId}`}
              className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold"
            >
              <span className="sr-only">
                {t.viewDetails}: {displayName}
              </span>
            </Link>
          </div>

          <div className="flex flex-1 flex-col gap-2 p-2.5 sm:p-3">
            {sale ? (
              <>
                {/* flex-wrap: the price pill and its discount/premium badge don't
                fit on one line on phone-sized cards. */}
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  {/* The price is the card's headline FACT, and the Buy button
                  right below it is the card's ACTION - so under the GILT rule
                  (gold frames, arctic acts) the pill hands its arctic fill
                  over to that button and becomes a gold-framed well with a
                  gilt numeral instead. Gold still marks a discount, the
                  calmer muted tone a premium. */}
                  <span className="relative inline-flex items-baseline gap-1.5 rounded-full bg-hall-deep px-2.5 py-1">
                    <GiltFrame corners={false} className="rounded-full" />
                    <span className="font-regal text-sm font-bold leading-none text-gilt sm:text-base">
                      {priceLoading || currentPrice === undefined ? "—" : formatEther(currentPrice)}
                    </span>
                    <span className="text-sm text-cream-muted">ETH</span>
                  </span>
                  {priceBadge === "discount" && (
                    <span className="flex items-baseline gap-1.5 font-display text-[0.7rem] font-bold">
                      <span className="text-gold">▼ {pricePct}%</span>
                      <span className="font-normal text-cream-muted line-through">{formatEther(sale.basePrice)}</span>
                    </span>
                  )}
                  {priceBadge === "premium" && (
                    <span className="font-display text-[0.7rem] font-bold text-cream-muted">▲ {pricePct}%</span>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[0.7rem]">
                    <span className="text-cream-muted">{t.stock}</span>
                    <span className={soldOut ? "text-gold" : "text-cream-muted"}>
                      {soldOut ? t.soldOut : `${remaining.toString()}/${sale.maxSupply.toString()}`}
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-hall-deep" aria-hidden="true">
                    <div
                      className={`h-full ${soldOut ? "bg-cream-muted/50" : "bar-gilt"}`}
                      style={{ width: `${Math.min(100, Math.max(0, stockPct))}%` }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-cream-muted">{t.loading}</p>
            )}

            {/* mt-auto: the buy row sits on the card's bottom edge, so a card
            still waiting for its sale doesn't misalign the grid's action row.
            "Buy" opens the detail dialog - it stays enabled for guests and
            for sold-out/inactive sales it dims (the dialog explains why). */}
            <div className="mt-auto pt-1">
              <button
                type="button"
                onClick={onBuy}
                disabled={!sale}
                className={`w-full truncate rounded-full bg-arctic px-2 py-1.5 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep disabled:cursor-not-allowed disabled:opacity-30 ${
                  buyable ? "" : "opacity-70"
                }`}
              >
                {soldOut ? t.soldOut : t.buy}
              </button>
            </div>
          </div>
        </div>
      </Tilt3D>
    </li>
  );
}
