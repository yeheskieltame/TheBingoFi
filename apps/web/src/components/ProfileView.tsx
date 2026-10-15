"use client";

import { useMemo, useState } from "react";
import type { Address } from "viem";

import { LuAward, LuCopy, LuCheck, LuSend } from "react-icons/lu";
import { FaXTwitter } from "react-icons/fa6";

import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import PlazaAvatar from "@/components/PlazaAvatar";
import ProfileSkillCard from "@/components/ProfileSkillCard";
import { useLocale } from "@thebingofi/i18n/react";
import { useMarketplaceSales } from "@/hooks/useMarketplaceSales";
import { usePublicProfile } from "@/hooks/usePublicProfile";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { strings } from "@/i18n";
import { truncateAddress } from "@/lib/chain";
import { winRatePercent } from "@/lib/profileStats";
import { tierForMaxSupply } from "@/lib/skillTier";

export interface ProfileViewProps {
  /** Already validated with viem's isAddress by the parent Server Component (app/profile/[address]/page.tsx). */
  readonly address: string;
}

/**
 * Public shareable collection profile (docs/social-growth.mdx: "/profile/<address>
 * — on-chain skill collection ... every share is free acquisition
 * (K-factor)"). Read-only and works for ANY address, connected wallet or not -
 * this is someone else's public page as often as it's your own.
 */
export default function ProfileView({ address }: ProfileViewProps) {
  const locale = useLocale();
  const t = strings[locale].profile;

  const catalog = useSkillCatalog();
  const catalogSkillIds = useMemo(() => catalog.catalog?.map((entry) => entry.skillId) ?? [], [catalog.catalog]);
  const ownership = useSkillOwnership(address as Address, catalogSkillIds);
  const sales = useMarketplaceSales(catalogSkillIds);
  const { profile, notFound } = usePublicProfile(address);
  const name = profile?.nickname ?? truncateAddress(address);
  // `?? []`: a server deployed before quest cosmetics sends no such field.
  const cosmetics = profile?.cosmetics ?? [];
  const winRate = profile ? winRatePercent(profile.wins, profile.matchesPlayed) : null;
  const stats = profile
    ? [
        { label: t.statLevel, value: String(profile.level) },
        { label: t.statWins, value: `${profile.wins}/${profile.matchesPlayed}` },
        { label: t.statWinRate, value: winRate === null ? "-" : `${winRate}%` },
        {
          label: t.statPoints,
          value: profile.seasonRank ? `${profile.seasonPoints} · #${profile.seasonRank}` : String(profile.seasonPoints),
        },
        { label: t.statStreak, value: String(profile.dailyStreak) },
      ]
    : [];

  const [copied, setCopied] = useState(false);

  const owned = (catalog.catalog ?? []).filter((entry) => (ownership.balances.get(entry.skillId) ?? 0n) > 0n);
  const totalItems = owned.reduce((sum, entry) => sum + (ownership.balances.get(entry.skillId) ?? 0n), 0n);

  // Read window.location fresh at click time rather than stashing it in
  // state on mount - this is a Client Component but still gets an initial
  // SSR pass (no `window`), so seeding state from `window.location.href` in
  // an effect would both trip the set-state-in-effect lint rule and risk a
  // hydration mismatch on the share <a href>s. Reading it inside each click
  // handler needs neither.
  function currentUrl(): string {
    return typeof window !== "undefined" ? window.location.href : "";
  }

  function handleCopyLink() {
    const url = currentUrl();
    if (!url) return;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  }

  function handleShareX() {
    const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(t.shareText)}&url=${encodeURIComponent(currentUrl())}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function handleShareTelegram() {
    const url = `https://t.me/share/url?url=${encodeURIComponent(currentUrl())}&text=${encodeURIComponent(t.shareText)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 py-6">
      {/* Identity card: this is the "business card" that gets shared out, so the
          address, collection count, and share button all sit in one block. */}
      <section className="relative rounded-3xl bg-card p-4 card-lit sm:p-6">
        {/* GILT (spec 2026-09-04 §4): this card is the thing that gets shared
            outward, so it is the one on the page that earns the full frame. */}
        <GiltFrame className="rounded-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3">
            <PlazaAvatar nickname={name} className="size-14 text-lg sm:size-16 sm:text-xl" />
            <div className="min-w-0 space-y-1">
              {/* The player's name is the page title; the address stays as the verifiable id under it. */}
              {/* Caps for a nickname only: an address set in caps reads "0X..." and stops matching the wallet. */}
              <h1
                className={`truncate font-regal text-xl font-bold tracking-[0.06em] text-cream sm:text-3xl ${
                  profile?.nickname ? "uppercase" : ""
                }`}
              >
                {name}
              </h1>
              <p className="font-mono text-sm text-cream-muted" title={address}>
                {truncateAddress(address)}
              </p>
            </div>
          </div>

          <div className="text-right">
            {/* The collection count is the card's display numeral (spec §3):
                gilt gradient text rather than the flat `text-gold` it was. */}
            <p className="font-regal text-3xl font-bold leading-none text-gilt">{totalItems.toString()}</p>
            <p className="font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{t.totalItemsLabel}</p>
          </div>
        </div>

        {/* Cosmetics earned from quests (the Bot Lv10 badge, the weekly champion frame). */}
        {cosmetics.length > 0 && (
          <ul aria-label={t.cosmeticsLabel} className="relative mt-4 flex flex-wrap gap-2">
            {cosmetics.map((id) => (
              <li
                key={id}
                className="inline-flex items-center gap-1.5 rounded-full bg-hall-deep/70 px-3 py-1 font-display text-xs font-bold text-cream ring-1 ring-[#ffd66b]/40"
              >
                <LuAward aria-hidden className="size-4 text-gold" />
                {t.cosmetics[id] ?? t.cosmeticFallback}
              </li>
            ))}
          </ul>
        )}

        {notFound && (
          <p role="status" className="relative mt-4 rounded-2xl bg-hall-deep/70 px-4 py-2.5 text-sm text-cream-muted">
            {t.notPlayed}
          </p>
        )}

        {stats.length > 0 && (
          <dl className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {stats.map((stat) => (
              <div key={stat.label} className="rounded-2xl bg-hall-deep/70 px-3 py-2.5 text-center">
                <dt className="font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{stat.label}</dt>
                <dd className="mt-1 font-display text-lg font-bold text-cream tabular-nums">{stat.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="relative mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-2 rounded-full bg-card-raised px-4 py-2 font-display text-sm font-semibold text-cream transition-colors hover:bg-arctic-deep"
          >
            {copied ? <LuCheck aria-hidden className="size-4" /> : <LuCopy aria-hidden className="size-4" />}
            {copied ? t.linkCopied : t.copyLink}
          </button>
          {/* Sharing IS this page's purpose (docs/social-growth.mdx: "every share is
              free acquisition"), so the primary share becomes the plaque -
              same `onClick`, same label and icon. Copy-link and Telegram stay
              quiet card-raised pills: three plaques in a row would make the
              row read as three primary actions. */}
          <GiltButton type="button" onClick={handleShareX}>
            <FaXTwitter aria-hidden className="size-4" />
            {t.shareX}
          </GiltButton>
          <button
            type="button"
            onClick={handleShareTelegram}
            className="inline-flex items-center gap-2 rounded-full bg-card-raised px-4 py-2 font-display text-sm font-semibold text-cream transition-colors hover:bg-arctic-deep"
          >
            <LuSend aria-hidden className="size-4" />
            {t.shareTelegram}
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold">{t.heading}</h2>
        {catalog.loading && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <li key={index} aria-hidden className="aspect-[3/4] animate-pulse rounded-2xl bg-card-raised/40" />
            ))}
          </ul>
        )}

        {/* Calm state (spec 2026-09-04 §2): a muted note in a hall-deep well,
            `role="alert"` kept - a collection that could not load is not an
            alarming moment. */}
        {catalog.error && (
          <p role="alert" className="rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream-muted">
            {t.error}
          </p>
        )}

        {catalog.catalog && owned.length === 0 && (
          <p className="rounded-2xl bg-hall-deep px-4 py-8 text-center text-sm text-cream-muted">{t.empty}</p>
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
      </section>
    </main>
  );
}
