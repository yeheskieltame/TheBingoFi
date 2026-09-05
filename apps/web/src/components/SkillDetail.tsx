"use client";

import Link from "next/link";
import { LuChevronRight } from "react-icons/lu";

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
import { explorerTxUrl } from "@/lib/chain";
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
  readonly buyDisabled: boolean;
  readonly buyStatus: BuyStatus;
  readonly buyError: string | null;
  readonly txHash: string | undefined;
  readonly onBuy: () => void;
}

/**
 * Dumb: contents of a single skill's detail dialog - large art + the ENTIRE
 * set of stats that the catalog card deliberately hides (cooldown, rarity,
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
  buyDisabled,
  buyStatus,
  buyError,
  txHash,
  onBuy,
}: SkillDetailProps) {
  const locale = useLocale();
  const t = strings[locale].market;
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const displayName = metadata?.name ?? effectNames[entry.effectType] ?? entry.effectType;
  const artUrl = metadata?.image ?? "/images/card/card-marketplace.webp";

  const remaining = sale ? sale.maxSupply - sale.minted : 0n;
  const soldOut = sale ? remaining <= 0n : false;
  const canBuy = walletConnected && sale?.active === true && !soldOut && entry.active && currentPrice !== undefined;
  const tier = sale ? tierForMaxSupply(sale.maxSupply) : undefined;

  const stats: readonly (readonly [string, string])[] = [
    [t.charges, String(entry.charges)],
    [t.cooldown, String(entry.cooldown)],
    [t.maxPerLoadout, String(entry.maxPerLoadout)],
    [t.rarity, String(entry.rarity)],
    [t.yourBalance, ownedBalance.toString()],
    [t.stock, sale ? `${remaining.toString()} / ${sale.maxSupply.toString()}` : "—"],
  ];

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
      {/* The art sits in a hall-deep well inside the dialog's card, so a skill
          whose illustration has not resolved still reads as a deliberate slot
          rather than a hole (spec 2026-09-04 §1). */}
      <div className="relative mx-auto aspect-[344/568] w-40 overflow-hidden rounded-2xl bg-hall-deep sm:mx-0 sm:w-full">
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

        {/* The dialog is a summary; the full codex page (story, how to use
            it, strengths, counterplay) is one link away - spec 2026-09-05 §1.
            Additive only: nothing about the dialog's existing behaviour
            changes. */}
        <Link
          href={`/market/${entry.skillId}`}
          className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-cream-muted transition-colors hover:text-cream"
        >
          {t.codex.openPage}
          <LuChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>

        <div className="space-y-1">
          <div className="flex items-baseline gap-2">
            {/* The same gilt numeral the /market hero prints its price in
                (spec 2026-09-04 §3's display numerals). */}
            <span className="font-regal text-2xl font-bold text-gilt">
              {currentPrice === undefined ? "—" : formatEther(currentPrice)}
            </span>
            <span className="text-sm text-cream-muted">ETH</span>
          </div>
          {sale && currentPrice !== undefined && currentPrice !== sale.basePrice && (
            <p className="text-xs text-cream-muted">
              {t.price}: <span className="line-through">{formatEther(sale.basePrice)} ETH</span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <AmountStepper
            id={`detail-amount-${entry.skillId}`}
            label={t.amountLabel}
            value={amount}
            max={Number(remaining > 0n ? remaining : 1n)}
            disabled={!canBuy}
            onChange={onAmountChange}
          />
          {/* THE buy action of the whole storefront, so it is the plaque
              (spec 2026-09-04 §4). Same `onClick`, same `disabled` gate and
              the same status-driven label - GiltButton renders a real
              `<button>` and forwards every prop, so the wallet gate, the
              in-flight lock and the sold-out state all behave as before; only
              the pill's arctic fill is replaced. */}
          <GiltButton type="button" onClick={onBuy} disabled={!canBuy || buyDisabled} className="flex-1">
            {soldOut
              ? t.soldOut
              : buyStatus === "submitting"
                ? t.buying
                : buyStatus === "confirming"
                  ? t.confirming
                  : t.buy}
          </GiltButton>
        </div>

        {!walletConnected && <p className="text-xs text-gold">{t.connectPrompt}</p>}
        <p className="text-[0.7rem] text-cream-muted">{t.refundNote}</p>

        {buyStatus === "success" && txHash && (
          <p className="text-xs text-cream">
            {t.buySuccess} ·{" "}
            <a href={explorerTxUrl(txHash)} target="_blank" rel="noreferrer" className="underline">
              {t.viewTx}
            </a>
          </p>
        )}
        {buyStatus === "error" && buyError && (
          <p role="alert" className="text-xs text-gold">
            {t.buyError}: {buyError}
          </p>
        )}
      </div>
    </div>
  );
}
