import { formatEther } from "viem";
import type { SkillMetadataResponse } from "@thebingofi/protocol";

import AmountStepper from "@/components/AmountStepper";
import SkillMedia from "@/components/SkillMedia";
import SkillTierBadge from "@/components/SkillTierBadge";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import type { SaleInfo } from "@/hooks/useMarketplaceSales";
import { strings } from "@/i18n";
import { explorerTxUrl } from "@/lib/chain";
import { tierForMaxSupply } from "@/lib/skillTier";

export type BuyStatus = "idle" | "submitting" | "confirming" | "success" | "error";

export interface SkillMarketCardProps {
  readonly entry: SkillCatalogEntry;
  readonly sale: SaleInfo | undefined;
  /** Marketplace.priceOf(skillId) - the current dynamic price, THE quote source (contracts/README.md's Dynamic Pricing). */
  readonly currentPrice: bigint | undefined;
  readonly priceLoading: boolean;
  readonly metadata: SkillMetadataResponse | undefined;
  readonly ownedBalance: bigint;
  readonly amount: number;
  readonly onAmountChange: (amount: number) => void;
  readonly walletConnected: boolean;
  readonly buyDisabled: boolean;
  readonly buyStatus: BuyStatus;
  readonly buyError: string | null;
  readonly txHash: string | undefined;
  readonly onBuy: () => void;
  /** Opens the skill detail dialog (large art + full stats) - see /market's page.tsx. */
  readonly onViewDetails: () => void;
}

/**
 * Dumb: one skill's marketplace listing - catalog metadata (on-chain +
 * GET /metadata/:id.json), dynamic price (`priceOf`) vs. base listing price
 * (discount/premium badge), stock + scarcity tier, and a simple amount
 * picker + buy action. Used by /market's page.tsx, which owns all the
 * on-chain reads/writes + metadata fetch.
 */
export default function SkillMarketCard({
  entry,
  sale,
  currentPrice,
  priceLoading,
  metadata,
  ownedBalance,
  amount,
  onAmountChange,
  walletConnected,
  buyDisabled,
  buyStatus,
  buyError,
  txHash,
  onBuy,
  onViewDetails,
}: SkillMarketCardProps) {
  const locale = useLocale();
  const t = strings[locale].market;
  // Typed as Record<string, string>, see LoadoutPicker.tsx's same note.
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const fallbackName = effectNames[entry.effectType] ?? entry.effectType;
  const displayName = metadata?.name ?? fallbackName;
  /** Default art until the skill's metadata points to its own illustration. */
  const artUrl = metadata?.image ?? "/images/card/card-marketplace.webp";

  const remaining = sale ? sale.maxSupply - sale.minted : 0n;
  const soldOut = sale ? remaining <= 0n : false;
  const canBuy = walletConnected && sale?.active === true && !soldOut && entry.active && currentPrice !== undefined;
  const tier = sale ? tierForMaxSupply(sale.maxSupply) : undefined;
  const stockPct = sale && sale.maxSupply > 0n ? Number((sale.minted * 100n) / sale.maxSupply) : 0;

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
    /* Art-first storefront card: a full-width 3:4 art block carrying the name
       and tier, then a compact commerce block underneath. The previous card
       stacked EVERYTHING on top of the art as an overlay, which forced the
       text over the illustration and left the buy row fighting the artwork
       for contrast. */
    <li className="group relative flex flex-col overflow-hidden rounded-2xl bg-night-soft/70 ring-1 ring-white/10 transition hover:-translate-y-1 hover:ring-glacier/50">
      <div className="relative aspect-[3/4] w-full overflow-hidden">
        <SkillMedia
          imageUrl={artUrl}
          animationUrl={metadata?.animation_url}
          label={displayName}
          className="absolute inset-0 h-full w-full transition-transform duration-500 group-hover:scale-105"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-night via-night/85 to-transparent"
        />

        {!entry.active && (
          <span className="absolute left-2 top-2 rounded-full bg-night/85 px-2 py-0.5 text-[0.7rem] text-ice ring-1 ring-white/15">
            {t.inactive}
          </span>
        )}

        <div className="absolute inset-x-0 bottom-0 space-y-1 p-2.5">
          <div className="flex items-center gap-1.5">
            {tier && <SkillTierBadge tier={tier} />}
            <span className="truncate text-[0.65rem] text-ice/45">#{entry.skillId}</span>
          </div>
          <p className="truncate font-display text-sm font-bold leading-tight text-frost sm:text-base">{displayName}</p>
          {/* Visible details affordance; the accessible one is the overlay
              button's own label below, so this copy is not announced twice. */}
          <p aria-hidden className="text-[0.65rem] font-semibold text-ice/50 transition-colors group-hover:text-frost">
            {t.viewDetails} →
          </p>
        </div>

        {/* The whole art block opens the detail dialog. It is an overlay
            button rather than a <button> wrapped around the art because
            SkillMedia's initials fallback renders a <div>, which is not valid
            content for a button. */}
        <button
          type="button"
          onClick={onViewDetails}
          className="absolute inset-0 rounded-t-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-glacier"
        >
          <span className="sr-only">
            {t.viewDetails}: {displayName}
          </span>
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-2.5 sm:p-3">
        {sale ? (
          <>
            {/* flex-wrap: the price pill and its discount/premium badge don't
                fit on one line on phone-sized cards. */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="inline-flex items-baseline gap-1.5 rounded-full bg-white/8 px-2.5 py-1 ring-1 ring-white/10">
                <span className="font-display text-sm font-bold leading-none text-frost sm:text-base">
                  {priceLoading || currentPrice === undefined ? "—" : formatEther(currentPrice)}
                </span>
                <span className="text-[0.65rem] text-ice/45">ETH</span>
                {priceBadge === "discount" && (
                  <span className="text-[0.65rem] text-ice/35 line-through">{formatEther(sale.basePrice)}</span>
                )}
              </span>
              {priceBadge === "discount" && (
                <span className="font-display text-[0.7rem] font-bold text-emerald-300">▼ {pricePct}%</span>
              )}
              {priceBadge === "premium" && (
                <span className="font-display text-[0.7rem] font-bold text-amber-300">▲ {pricePct}%</span>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-[0.7rem]">
                <span className="text-ice/40">{t.stock}</span>
                <span className={soldOut ? "text-red-300" : "text-ice/55"}>
                  {soldOut ? t.soldOut : `${remaining.toString()}/${sale.maxSupply.toString()}`}
                </span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/15" aria-hidden="true">
                <div
                  className={`h-full ${soldOut ? "bg-red-400" : "bg-glacier"}`}
                  style={{ width: `${Math.min(100, Math.max(0, stockPct))}%` }}
                />
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-ice/45">{t.loading}</p>
        )}

        {/* mt-auto: the buy row sits on the card's bottom edge, so a card
            still waiting for its sale doesn't misalign the grid's action row.
            flex-wrap: on narrow cards (2 columns on phone) the stepper + buy
            button don't fit on one line, so the button wraps to a full row. */}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <AmountStepper
            id={`amount-${entry.skillId}`}
            label={t.amountLabel}
            value={amount}
            max={Number(remaining > 0n ? remaining : 1n)}
            disabled={!canBuy}
            onChange={onAmountChange}
          />
          <button
            type="button"
            onClick={onBuy}
            disabled={!canBuy || buyDisabled}
            className="min-w-20 flex-1 truncate rounded-full bg-glacier-deep px-2 py-1.5 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
          >
            {soldOut
              ? t.soldOut
              : buyStatus === "submitting"
                ? t.buying
                : buyStatus === "confirming"
                  ? t.confirming
                  : `${t.buy} · ${ownedBalance.toString()}`}
          </button>
        </div>

        {buyStatus === "success" && txHash && (
          <p className="text-[0.7rem] text-frost">
            {t.buySuccess} ·{" "}
            <a href={explorerTxUrl(txHash)} target="_blank" rel="noreferrer" className="underline">
              {t.viewTx}
            </a>
          </p>
        )}
        {buyStatus === "error" && buyError && (
          <p role="alert" className="text-[0.7rem] text-red-300">
            {t.buyError}: {buyError}
          </p>
        )}
      </div>
    </li>
  );
}
