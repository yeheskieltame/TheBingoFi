"use client";

import { skillArtUrl } from "@thebingofi/ui";
import { formatEther } from "viem";
import type { SkillMetadataResponse } from "@thebingofi/protocol";

import AmountStepper from "@/components/AmountStepper";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import SkillMedia from "@/components/SkillMedia";
import SkillTierBadge from "@/components/SkillTierBadge";
import { useLocale } from "@thebingofi/i18n/react";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import type { SaleInfo } from "@/hooks/useMarketplaceSales";
import { strings } from "@/i18n";
import type { BuyErrorKind } from "@/lib/buyError";
import { explorerTxUrl } from "@/lib/chain";
import { buyGate, maxBuyAmount } from "@/lib/skillPurchase";
import { tierForMaxSupply } from "@/lib/skillTier";
import type { BuyStatus } from "@/components/SkillMarketCard";

export interface SkillDetailProps {
  readonly entry: SkillCatalogEntry;
  readonly sale: SaleInfo | undefined;
  readonly currentPrice: bigint | undefined;
  readonly metadata: SkillMetadataResponse | undefined;
  readonly ownedBalance: bigint;
  readonly amount: number;
  readonly onAmountChange: (amount: number) => void;
  readonly walletConnected: boolean;
  /** Connected to a chain other than GIWA Sepolia: the Buy button becomes a network switch. */
  readonly wrongNetwork: boolean;
  readonly switchingNetwork: boolean;
  readonly onSwitchNetwork: () => void;
  readonly buyDisabled: boolean;
  readonly buyStatus: BuyStatus;
  readonly buyErrorKind: BuyErrorKind | null;
  readonly txHash: string | undefined;
  readonly onBuy: () => void;
}

/**
 * Dumb: contents of a single skill's detail dialog - large art + the ENTIRE
 * set of stats that the catalog card deliberately hides (rarity,
 * metadata description, base price vs. current price), plus the buy action
 * so the player doesn't need to close the dialog first.
 */
export default function SkillDetail({
  entry,
  sale,
  currentPrice,
  metadata,
  ownedBalance,
  amount,
  onAmountChange,
  walletConnected,
  wrongNetwork,
  switchingNetwork,
  onSwitchNetwork,
  buyDisabled,
  buyStatus,
  buyErrorKind,
  txHash,
  onBuy,
}: SkillDetailProps) {
  const locale = useLocale();
  const t = strings[locale].market;
  const shellT = strings[locale].shell;
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const displayName = metadata?.name ?? effectNames[entry.effectType] ?? entry.effectType;
  const artUrl = metadata?.image ?? skillArtUrl(entry.effectType);

  const remaining = sale ? sale.maxSupply - sale.minted : 0n;
  const soldOut = sale ? remaining <= 0n : false;
  const gate = buyGate({
    walletConnected,
    wrongNetwork,
    saleActive: sale?.active,
    remaining: sale ? remaining : undefined,
    entryActive: entry.active,
    priceKnown: currentPrice !== undefined,
  });
  const tier = sale ? tierForMaxSupply(sale.maxSupply) : undefined;

  const stats: readonly (readonly [string, string])[] = [
    [t.charges, String(entry.charges)],
    [t.maxPerLoadout, String(entry.maxPerLoadout)],
    // No raw on-chain `rarity` row: it read "1" next to every tier badge; the badge is the rarity.
    [t.yourBalance, ownedBalance.toString()],
    [t.stock, sale ? `${remaining.toString()} / ${sale.maxSupply.toString()}` : "—"],
  ];

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
      {/* The art sits in a hall-deep well inside the dialog's card, so a skill
          whose illustration has not resolved still reads as a deliberate slot
          rather than a hole (spec 2026-09-04 §1). */}
      <div className="relative mx-auto aspect-square w-40 overflow-hidden rounded-2xl bg-hall-deep sm:mx-0 sm:w-full">
        {/* The art keeps the stage; the dialog's one big illustration takes
            the thin gilt edge only (spec 2026-09-04 §4), as an OVERLAY -
            `.gilt-edge` on this box would mask the artwork away. */}
        <GiltFrame corners={false} className="z-10 rounded-2xl" />
        <SkillMedia
          imageUrl={artUrl}
          animationUrl={metadata?.animation_url}
          label={displayName}
          className="absolute inset-0 h-full w-full"
        />
      </div>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-xl font-bold text-cream">{displayName}</h3>
            {tier && <SkillTierBadge tier={tier} />}
            {!entry.active && (
              <span className="rounded-full bg-hall-deep px-2.5 py-0.5 text-xs text-cream-muted">{t.inactive}</span>
            )}
          </div>
          <p className="text-xs text-cream-muted">#{entry.skillId}</p>
          {metadata?.description && <p className="text-sm leading-relaxed text-cream">{metadata.description}</p>}
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          {stats.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-2 border-b border-cream/10 pb-1">
              <dt className="text-xs text-cream-muted">{label}</dt>
              <dd className="font-display text-sm font-bold text-cream">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="space-y-1">
          <div className="flex items-baseline gap-2">
            {/* The same gilt numeral the /market hero prints its price in
                (spec 2026-09-04 §3's display numerals). */}
            <span className="font-regal text-2xl font-bold text-gilt">
              {currentPrice === undefined ? "—" : formatEther(currentPrice)}
            </span>
            <span className="text-sm text-cream-muted">ETH</span>
          </div>
          {/* Struck through only for a real discount; a price above base just names the base. */}
          {sale && currentPrice !== undefined && currentPrice !== sale.basePrice && (
            <p className="text-xs text-cream-muted">
              {t.basePrice}:{" "}
              <span className={currentPrice < sale.basePrice ? "line-through" : undefined}>
                {formatEther(sale.basePrice)} ETH
              </span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <AmountStepper
            id={`detail-amount-${entry.skillId}`}
            label={t.amountLabel}
            value={amount}
            max={maxBuyAmount(remaining, sale?.maxPerTx)}
            disabled={gate !== "ready"}
            onChange={onAmountChange}
          />
          {/* THE buy action of the whole storefront, so it is the plaque
              (spec 2026-09-04 §4). Same `onClick`, same `disabled` gate and
              the same status-driven label - GiltButton renders a real
              `<button>` and forwards every prop, so the wallet gate, the
              in-flight lock and the sold-out state all behave as before; only
              the pill's arctic fill is replaced. */}
          {gate === "wrongNetwork" ? (
            <GiltButton type="button" onClick={onSwitchNetwork} disabled={switchingNetwork} className="flex-1">
              {switchingNetwork ? shellT.switching : shellT.switchNetwork}
            </GiltButton>
          ) : (
            <GiltButton type="button" onClick={onBuy} disabled={gate !== "ready" || buyDisabled} className="flex-1">
              {soldOut
                ? t.soldOut
                : buyStatus === "submitting"
                  ? t.buying
                  : buyStatus === "confirming"
                    ? t.confirming
                    : t.buy}
            </GiltButton>
          )}
        </div>

        {!walletConnected && <p className="text-xs text-gold">{t.connectPrompt}</p>}
        {gate === "wrongNetwork" && <p className="text-xs text-gold">{t.wrongNetworkPrompt}</p>}
        <p className="text-[0.7rem] text-cream-muted">{t.refundNote}</p>

        {buyStatus === "success" && txHash && (
          <p className="text-xs text-cream">
            {t.buySuccess} ·{" "}
            <a href={explorerTxUrl(txHash)} target="_blank" rel="noreferrer" className="underline">
              {t.viewTx}
            </a>
          </p>
        )}
        {buyStatus === "error" && buyErrorKind && (
          <p role="alert" className="text-xs text-gold">
            {t.buyError}: {t.buyErrors[buyErrorKind]}
          </p>
        )}
      </div>
    </div>
  );
}
