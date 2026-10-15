"use client";

import { skillArtUrl } from "@thebingofi/ui";
import Link from "next/link";
import { useEffect, useState } from "react";

import { formatEther } from "viem";
import { LuChevronLeft, LuExternalLink } from "react-icons/lu";

import AmountStepper from "@/components/AmountStepper";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import SkillMedia from "@/components/SkillMedia";
import SkillSimulation from "@/components/SkillSimulation";
import { SKILL_SIMS } from "@/lib/skillSim";
import SkillTierBadge from "@/components/SkillTierBadge";
import type { BuyStatus } from "@/components/SkillMarketCard";
import { useLocale } from "@thebingofi/i18n/react";
import { useBuySkill } from "@/hooks/useBuySkill";
import { useMarketplaceSales } from "@/hooks/useMarketplaceSales";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillMetadata } from "@/hooks/useSkillMetadata";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useSkillPrices } from "@/hooks/useSkillPrices";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { contractAddresses, explorerAddressUrl, explorerTxUrl } from "@/lib/chain";
import { buyGate, maxBuyAmount } from "@/lib/skillPurchase";
import { tierForMaxSupply } from "@/lib/skillTier";

/** Every section of the codex is one card, in the launcher's shared card language (spec 2026-09-04 §1). */
const CARD_CLASS = "relative rounded-3xl bg-card p-4 card-lit sm:p-6";

/** The gold `font-regal` micro-label every card on a content surface titles itself with (the same rank `/profile` and `home/HomeCard` print). */
const SECTION_LABEL_CLASS = "font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold";

/** One stat cell of the identity strip, in `SkillDetail`'s rule-under-the-row shape so the two surfaces read a skill's numbers identically. */
const STAT_ROW_CLASS = "flex items-baseline justify-between gap-2 border-b border-cream/10 pb-1";

export interface SkillCodexViewProps {
  /** The on-chain skill id from the route (already parsed, see lib/skillIdParam.ts). */
  readonly skillId: number;
}

/**
 * A single skill's codex page (spec 2026-09-05 §2): the media stage, its
 * identity + stats, the codex lore, how to use it, its strengths and honest
 * counterplay, and the live on-chain sale.
 *
 * Owns the data plumbing for exactly ONE id with the SAME hooks `/market`
 * uses - no new data source, no server round-trip the storefront does not
 * already make. The buy wiring (quote from `priceOf`, the wallet/sold-out/
 * inactive gates, the status labels, the refund note) is `SkillDetail`'s,
 * for one id instead of a dialog's.
 *
 * An id the live catalog does not carry is NOT an error: the catalog grows
 * with every drop, so a missing id renders the calm not-found treatment plus
 * a way back, and the very same page starts working the moment that skill is
 * registered on chain.
 */
export default function SkillCodexView({ skillId }: SkillCodexViewProps) {
  const locale = useLocale();
  const t = strings[locale].market;
  const wallet = useWallet();

  // Every one of these hooks keys its effect off `skillIds.join(",")`, so a
  // fresh single-element array per render costs nothing.
  const skillIds = [skillId];
  const catalog = useSkillCatalog();
  const ownership = useSkillOwnership(wallet.address, skillIds);
  const sales = useMarketplaceSales(skillIds);
  const prices = useSkillPrices(skillIds);
  const metadata = useSkillMetadata(skillIds);
  const buy = useBuySkill();

  const [amount, setAmount] = useState(1);

  useEffect(() => {
    // Ownership refreshes itself: useBuySkill invalidates it on confirmation.
    if (buy.isConfirmed) {
      sales.reload();
      prices.reload();
    }
    // Only re-run when the tx actually confirms - the reload setters are stable enough, re-including them would just re-trigger on every refresh (same note as app/market/page.tsx).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buy.isConfirmed]);

  const entry = catalog.catalog?.find((candidate) => candidate.skillId === skillId);
  const backLink = (
    <Link
      href="/market"
      className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-cream-muted transition-colors hover:text-cream"
    >
      <LuChevronLeft aria-hidden className="size-4 shrink-0" />
      {t.codex.backToMarket}
    </Link>
  );

  // Waiting is CALM (spec 2026-09-04 §2): the page's own silhouette pulsing
  // one value step above the card, so nothing jumps once the reads land.
  if (!catalog.catalog && !catalog.error) {
    return (
      <main className="mx-auto w-full max-w-5xl space-y-4 py-2 sm:py-4">
        {backLink}
        <div aria-hidden className="grid animate-pulse gap-5 sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <div className="mx-auto aspect-square w-full max-w-[17rem] rounded-3xl bg-card sm:mx-0 sm:max-w-none" />
          <div className="space-y-3">
            <div className="h-3 w-24 rounded bg-card-raised/40" />
            <div className="h-9 w-2/3 rounded bg-card-raised/40" />
            <div className="h-3 w-1/3 rounded bg-card-raised/40" />
            <div className="h-24 w-full rounded-2xl bg-card-raised/40" />
          </div>
        </div>
        <div aria-hidden className="h-40 animate-pulse rounded-3xl bg-card" />
      </main>
    );
  }

  // The catalog read itself failed - say so, rather than claiming this skill
  // does not exist (the same calm error line every other surface prints).
  if (!catalog.catalog) {
    return (
      <main className="mx-auto w-full max-w-3xl space-y-4 py-2 sm:py-4">
        {backLink}
        <section className={CARD_CLASS}>
          <GiltFrame corners={false} className="rounded-3xl" />
          <div className="relative space-y-2">
            {/* The page still needs its one h1, and the surface - not the
                failure - is what it is called. */}
            <h1 className="font-regal text-2xl font-bold uppercase tracking-[0.06em] text-cream">{t.title}</h1>
            <p role="alert" className="text-sm text-cream-muted">
              {t.error}
            </p>
          </div>
        </section>
      </main>
    );
  }

  if (!entry) {
    return (
      <main className="mx-auto w-full max-w-3xl space-y-4 py-2 sm:py-4">
        {backLink}
        <section className={`${CARD_CLASS} text-center`}>
          <GiltFrame className="rounded-3xl" />
          <div className="relative space-y-2">
            <h1 className="font-regal text-2xl font-bold uppercase tracking-[0.06em] text-cream">
              {t.codex.notFoundTitle}
            </h1>
            <p className="text-xs text-cream-muted">#{skillId}</p>
            <p className="mx-auto max-w-prose text-sm leading-relaxed text-cream-muted">{t.codex.notFoundBody}</p>
          </div>
        </section>
      </main>
    );
  }

  // Typed as Record<string, string>, see LoadoutPicker.tsx's same note.
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;
  const skillMetadata = metadata.metadata.get(skillId);
  const displayName = skillMetadata?.name ?? effectNames[entry.effectType] ?? entry.effectType;
  const artUrl = skillMetadata?.image ?? skillArtUrl(entry.effectType);
  // An effectType with no page of its own (a brand-new drop) still gets the
  // generic entry rather than an empty page - spec 2026-09-05 §3.
  const codexEntry = t.codex.entries[entry.effectType] ?? t.codex.fallback;

  const sale = sales.sales.get(skillId);
  const currentPrice = prices.prices.get(skillId);
  const ownedBalance = ownership.balances.get(skillId) ?? 0n;
  const remaining = sale ? sale.maxSupply - sale.minted : 0n;
  const soldOut = sale ? remaining <= 0n : false;
  const gate = buyGate({
    walletConnected: wallet.isConnected,
    wrongNetwork: wallet.wrongNetwork,
    saleActive: sale?.active,
    remaining: sale ? remaining : undefined,
    entryActive: entry.active,
    priceKnown: currentPrice !== undefined,
  });
  const tier = sale ? tierForMaxSupply(sale.maxSupply) : undefined;
  const buyInFlight = buy.isSubmitting || buy.isConfirming;
  const buyStatus: BuyStatus = buy.errorKind
    ? "error"
    : buy.isConfirmed
      ? "success"
      : buy.isConfirming
        ? "confirming"
        : buy.isSubmitting
          ? "submitting"
          : "idle";

  const stats: readonly (readonly [string, string])[] = [
    [t.charges, String(entry.charges)],
    [t.maxPerLoadout, String(entry.maxPerLoadout)],
    // No raw on-chain `rarity` row: it read "1" next to every tier badge; the badge is the rarity.
  ];

  function handleBuy() {
    // priceOf() is the ONLY correct quote source (contracts/README.md's Dynamic Pricing) - never sale.basePrice.
    if (currentPrice === undefined || buyInFlight) return;
    buy.buy(skillId, amount, currentPrice).catch(() => {
      // Surfaced via buy.errorKind / buyStatus above - avoid an unhandled rejection.
    });
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 pb-12 pt-2 sm:pt-4">
      {backLink}

      {/* 1 + 2 - the media stage and the identity beside it (spec §2). */}
      <section className="grid gap-5 sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        {/* The page's ONE showcase moment, so it takes the full ornate frame -
            hairline, aura and the four filigree corners - as a
            pointer-transparent OVERLAY over the art (`.gilt-edge` on this box
            would mask the artwork away). `SkillMedia` already prefers
            `animation_url` over `image`, so the day the server starts
            returning intro videos this stage plays them with no further work
            (spec §2.1). */}
        <div className="relative mx-auto aspect-square w-full max-w-[17rem] overflow-hidden rounded-3xl bg-card card-lit sm:mx-0 sm:max-w-none">
          <GiltFrame className="z-10 rounded-3xl" />
          <SkillMedia
            imageUrl={artUrl}
            animationUrl={skillMetadata?.animation_url}
            label={displayName}
            className="absolute inset-0 h-full w-full"
          />
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            {/* No context micro-label above the name: the back link already
                names the surface this page sits in, and the live-sale card
                below carries the same word as its own heading - printing it
                twice on one page reads as a stutter, not as structure. */}
            <div className="flex flex-wrap items-center gap-2">
              {tier && <SkillTierBadge tier={tier} />}
              {!entry.active && (
                <span className="rounded-full bg-hall-deep px-2.5 py-0.5 text-xs text-cream-muted">{t.inactive}</span>
              )}
            </div>
            {/* The skill's name is this page's DISPLAY moment (spec
                2026-09-04 §3): `font-regal` tracked caps in the gilt gradient
                TEXT - `.text-gilt`, whose stops all clear AA. It is the
                page's single h1. */}
            <h1 className="font-regal text-3xl font-bold uppercase leading-tight tracking-[0.04em] text-gilt sm:text-4xl">
              {displayName}
            </h1>
            <p className="text-xs text-cream-muted">#{entry.skillId}</p>
            {skillMetadata?.description && (
              <p className="max-w-prose text-sm leading-relaxed text-cream">{skillMetadata.description}</p>
            )}
          </div>

          {/* Capped: the identity column is the full page width on a desktop,
              and a label/value pair stretched across 1100px stops reading as
              one row. */}
          <dl className="grid max-w-xl grid-cols-2 gap-x-4 gap-y-2">
            {stats.map(([label, value]) => (
              <div key={label} className={STAT_ROW_CLASS}>
                <dt className="text-xs text-cream-muted">{label}</dt>
                <dd className="font-display text-sm font-bold text-cream">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 2b - the skill played out on a board: what it does and when it pays. */}
      {SKILL_SIMS[entry.effectType] && (
        <section className={CARD_CLASS}>
          <GiltFrame corners={false} className="rounded-3xl" />
          <h2 className={SECTION_LABEL_CLASS}>{t.codex.sim.title}</h2>
          <div className="mt-4">
            <SkillSimulation effectType={entry.effectType} />
          </div>
        </section>
      )}

      {/* 3 - the lore. */}
      <section className={CARD_CLASS}>
        <GiltFrame corners={false} className="rounded-3xl" />
        <h2 className={SECTION_LABEL_CLASS}>{t.codex.storyTitle}</h2>
        <p className="relative mt-3 max-w-prose text-sm leading-relaxed text-cream">{codexEntry.story}</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* 4 - how to use it, in order, with the modes rule as the footnote. */}
        <section className={CARD_CLASS}>
          <GiltFrame corners={false} className="rounded-3xl" />
          <h2 className={SECTION_LABEL_CLASS}>{t.codex.howToTitle}</h2>
          {/* A real <ol>: the numbered discs are decoration on top of the
              list's own ordering, never the thing that carries it. */}
          <ol className="relative mt-3 space-y-2.5">
            {codexEntry.howTo.map((step, index) => (
              <li key={step} className="flex gap-3 text-sm leading-relaxed text-cream">
                <span
                  aria-hidden
                  className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-hall-deep font-display text-[0.7rem] font-bold text-gold"
                >
                  {index + 1}
                </span>
                <span className="min-w-0">{step}</span>
              </li>
            ))}
          </ol>
          <p className="relative mt-4 text-xs leading-relaxed text-cream-muted">{t.codex.modesNote}</p>
        </section>

        {/* 5 - strengths, and the honest counterplay under them. */}
        <section className={CARD_CLASS}>
          <GiltFrame corners={false} className="rounded-3xl" />
          <h2 className={SECTION_LABEL_CLASS}>{t.codex.strengthsTitle}</h2>
          <ul className="relative mt-3 space-y-2.5">
            {codexEntry.strengths.map((strength) => (
              <li key={strength} className="flex gap-3 text-sm leading-relaxed text-cream">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-gold" />
                <span className="min-w-0">{strength}</span>
              </li>
            ))}
          </ul>
          {/* What beats it sits in a hall-deep well, one tone quieter than
              the strengths above - the page sells the skill, it does not hide
              the answer to it. */}
          <div className="relative mt-4 rounded-2xl bg-hall-deep px-4 py-3">
            <h3 className={SECTION_LABEL_CLASS}>{t.codex.counterTitle}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-cream-muted">{codexEntry.counter}</p>
          </div>
        </section>
      </div>

      {/* 6 - the live sale: the exact wiring of the /market detail dialog
          (quote from `priceOf`, wallet gate, sold-out/inactive gate, the
          buffer refund note), for this one id. */}
      <section className={CARD_CLASS}>
        <GiltFrame corners={false} className="rounded-3xl" />
        <div className="relative space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 className={SECTION_LABEL_CLASS}>{t.title}</h2>
            <a
              href={explorerAddressUrl(contractAddresses.marketplace)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-cream-muted transition-colors hover:text-cream"
            >
              {t.viewOnExplorer}
              <LuExternalLink aria-hidden className="size-3.5" />
            </a>
          </div>

          {sales.error && (
            <p role="alert" className="rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted">
              {t.error}
            </p>
          )}

          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="space-y-1">
              {/* The same gilt numeral the /market hero and the detail dialog
                  print a price in (spec 2026-09-04 §3's display numerals). */}
              <p className="flex items-baseline gap-2">
                <span className="font-regal text-3xl font-bold text-gilt">
                  {currentPrice === undefined ? "—" : formatEther(currentPrice)}
                </span>
                <span className="text-sm text-cream-muted">ETH</span>
              </p>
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

            <dl className="flex flex-wrap gap-x-6 gap-y-2">
              <div>
                <dt className="text-xs text-cream-muted">{t.stock}</dt>
                <dd className={`font-display text-sm font-bold ${soldOut ? "text-gold" : "text-cream"}`}>
                  {sale ? `${remaining.toString()} / ${sale.maxSupply.toString()}` : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-cream-muted">{t.yourBalance}</dt>
                <dd className="font-display text-sm font-bold text-cream">{ownedBalance.toString()}</dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AmountStepper
              id={`codex-amount-${entry.skillId}`}
              label={t.amountLabel}
              value={amount}
              max={maxBuyAmount(remaining, sale?.maxPerTx)}
              disabled={gate !== "ready"}
              onChange={setAmount}
            />
            {/* THE action of this page, so it is the plaque (spec
                2026-09-04 §4) - same gate and the same status-driven label the
                dialog's buy button carries. Unlike the dialog's, it does NOT
                grow to fill the row: this card is page-wide, and a plaque
                stretched across it reads as a banner rather than a button. */}
            {gate === "wrongNetwork" ? (
              <GiltButton
                type="button"
                onClick={wallet.switchToGiwaSepolia}
                disabled={wallet.isSwitchingNetwork}
                className="min-w-40"
              >
                {wallet.isSwitchingNetwork ? strings[locale].shell.switching : strings[locale].shell.switchNetwork}
              </GiltButton>
            ) : (
              <GiltButton
                type="button"
                onClick={handleBuy}
                disabled={gate !== "ready" || buyInFlight}
                className="min-w-40"
              >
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

          {!wallet.isConnected && <p className="text-xs text-gold">{t.connectPrompt}</p>}
          {gate === "wrongNetwork" && <p className="text-xs text-gold">{t.wrongNetworkPrompt}</p>}
          <p className="text-[0.7rem] text-cream-muted">{t.refundNote}</p>

          {buyStatus === "success" && buy.hash && (
            <p className="text-xs text-cream">
              {t.buySuccess} ·{" "}
              <a href={explorerTxUrl(buy.hash)} target="_blank" rel="noreferrer" className="underline">
                {t.viewTx}
              </a>
            </p>
          )}
          {buyStatus === "error" && buy.errorKind && (
            <p role="alert" className="text-xs text-gold">
              {t.buyError}: {t.buyErrors[buy.errorKind]}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
