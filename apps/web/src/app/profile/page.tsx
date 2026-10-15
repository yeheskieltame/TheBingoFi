"use client";

import Link from "next/link";
import { useMemo } from "react";
import { LuChevronRight, LuPlus, LuUser, LuWallet } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { SkillArt } from "@thebingofi/ui";

import NicknameField from "@/components/NicknameField";
import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import GiltRing from "@/components/ornament/GiltRing";
import { useSession } from "@/components/SessionProvider";
import { CardError, CardSkeleton } from "@/components/home/HomeCard";
import PageHeader from "@/components/shell/PageHeader";
import { useProgression } from "@/hooks/useProgression";
import { useQuests } from "@/hooks/useQuests";
import { useSkillCatalog } from "@/hooks/useSkillCatalog";
import { useSkillOwnership } from "@/hooks/useSkillOwnership";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { truncateAddress } from "@/lib/chain";
import { usePoints } from "@/hooks/usePoints";
import PointsCard from "@/components/PointsCard";
import { playerChipDisplay } from "@/lib/playerChip";
import { questSummary, winRatePercent } from "@/lib/profileStats";
import { dailyCapPercent } from "@/lib/points";
import Tilt3D from "@/components/Tilt3D";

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

/** The hero medallion's diameter in px (GiltRing insets the disc to 78%). */
const MEDALLION_SIZE = 220;

/** Skill slots shown even when empty - the loadout holds two, the extra slots invite a purchase. */
const SKILL_SLOTS = 4;

/** The gold `font-regal` 10px micro-label every card on this page titles itself with (the same rank of heading `home/HomeCard` prints in gold). */
const CARD_LABEL_CLASS = "font-regal text-[10px] font-bold uppercase tracking-[0.2em] text-gold";

export default function MyProfilePage() {
  const locale = useLocale();
  const t = strings[locale];
  const wallet = useWallet();

  const { progression, accountId, error: progressionError } = useProgression();
  const points = usePoints(accountId);
  const quests = useQuests();

  // A guest owns nothing on chain, so the catalog RPC is skipped entirely
  // until a wallet is connected (the hook's `enabled` flag, as on Home).
  const catalog = useSkillCatalog(wallet.isConnected);
  const catalogSkillIds = useMemo(() => catalog.catalog?.map((entry) => entry.skillId) ?? [], [catalog.catalog]);
  const ownership = useSkillOwnership(wallet.address, catalogSkillIds);

  // Session-scoped identity (Phase 17): the nickname is the ACTIVE
  // account's (components/SessionProvider.tsx) - a wallet-bound account's
  // name renders only while its wallet is connected. The session snapshot
  // is hydration-safe by construction (its server snapshot is the
  // fresh-guest constant), so no mount gate is needed here any more.
  const session = useSession();
  const shownNickname = session.nickname;
  // The same derivation the shell chip prints (name, avatar initial, and the
  // tint seeded on the accountId so the disc survives a rename) - one tested
  // rule, two surfaces, rather than a second copy of it here.
  const display = playerChipDisplay(progression, accountId, shownNickname);
  const summary = questSummary(quests.progress, quests.quests);

  const owned = (catalog.catalog ?? []).filter((entry) => (ownership.balances.get(entry.skillId) ?? 0n) > 0n);
  const chainError = catalog.error ?? ownership.error;

  // Writes into the active account's scope - see lib/storage.ts's setNicknameFor.
  const handleNicknameChange = session.setNickname;
  const effectNames: Record<string, string> = t.play.skills.effectNames;

  const winRate = progression ? winRatePercent(progression.wins, progression.matchesPlayed) : null;
  const stats: readonly StatRow[] = progression
    ? [
        {
          label: t.myProfile.xpLabel,
          value: `${progression.xpIntoLevel} / ${progression.xpForNextLevel}`,
          percent: display.xpPercent,
        },
        {
          label: t.myProfile.winRate,
          value: `${winRate === null ? "—" : `${winRate}%`}  ·  ${t.home.recordValue
            .replace("{wins}", String(progression.wins))
            .replace("{played}", String(progression.matchesPlayed))}`,
          percent: winRate ?? 0,
        },
        {
          label: t.home.quests,
          value: summary ? `${summary.completed} / ${summary.total}` : "—",
          percent: summary && summary.total > 0 ? (summary.completed / summary.total) * 100 : 0,
          href: "/quests",
        },
        {
          label: t.home.seasonPoints,
          value: points.summary ? `${points.summary.balance} BP` : "—",
          percent: points.summary?.eligible ? dailyCapPercent(points.summary) : 0,
        },
      ]
    : [];

  return (
    <main className="mx-auto max-w-5xl space-y-8 py-2 sm:py-4">
      <PageHeader label={t.shell.myProfile} title={display.name ?? t.myProfile.guestTitle}>
        {t.myProfile.subtitle}
      </PageHeader>

      {/*
       * The player card, laid out after the Robot Battle Arena reference: the
       * hero object on one side (here the jewelled medallion, under a warm
       * lamp), and on the other a giant level numeral over its LEVEL plaque,
       * thin stat rows, and a row of skill slots. Open stage - no box around it.
       */}
      <section className="relative grid items-center gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="relative flex flex-col items-center gap-5">
          <div
            aria-hidden
            // Never wider than the screen: on a phone a 26rem glow widened the page into a sideways scroll.
            className="pointer-events-none absolute left-1/2 top-[38%] size-[min(26rem,100vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgb(198_160_84/0.2),transparent_65%)]"
          />
          <Tilt3D maxY={12} maxX={10} className="relative">
            <GiltRing size={MEDALLION_SIZE}>
              <span
                aria-hidden
                className={`grid size-full place-items-center rounded-full font-regal text-7xl font-black text-gold-bright shadow-[inset_0_6px_24px_rgb(0_0_0/0.55)] ${display.tint}`}
              >
                {display.initial ?? <LuUser className="size-16" />}
              </span>
            </GiltRing>
          </Tilt3D>
          <div className="relative w-full max-w-xs space-y-1.5">
            <NicknameField
              id="nickname-profile"
              value={shownNickname}
              onChange={handleNicknameChange}
              hint={t.home.nicknameHint}
            />
            {wallet.isConnected && wallet.address && (
              <p className="text-center font-mono text-xs text-cream-muted" title={wallet.address}>
                {truncateAddress(wallet.address)}
              </p>
            )}
          </div>
        </div>

        <div className="relative space-y-7">
          {progression ? (
            <>
              <div className="flex items-end gap-5">
                <div className="flex flex-col items-center">
                  <span className="font-regal text-[clamp(5rem,12vw,8.5rem)] font-black leading-[0.8] text-gilt text-gilt-bloom">
                    {progression.level}
                  </span>
                  <span className="mt-2 bg-[image:var(--gradient-gilt)] px-3 py-0.5 font-regal text-xs font-bold uppercase tracking-[0.4em] text-hall-deep">
                    {t.myProfile.levelPlaque}
                  </span>
                </div>
                <div className="min-w-0 pb-1">
                  <p className="truncate font-regal text-2xl font-bold text-cream sm:text-3xl">
                    {display.name ?? t.myProfile.guestTitle}
                  </p>
                  <p className="font-regal text-[10px] font-bold uppercase tracking-[0.3em] text-gold">
                    {points.summary?.seasonName ?? t.shell.myProfile}
                    {points.summary?.rank !== undefined && ` · #${points.summary.rank}`}
                  </p>
                </div>
              </div>

              <dl className="space-y-4">
                {stats.map((row) => (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="font-regal text-xs font-bold uppercase tracking-[0.2em] text-cream">
                        {row.href ? (
                          <Link href={row.href} className="inline-flex items-center gap-1 hover:text-gold-bright">
                            {row.label}
                            <LuChevronRight aria-hidden className="size-3.5" />
                          </Link>
                        ) : (
                          row.label
                        )}
                      </dt>
                      <dd className="whitespace-pre font-mono text-sm tabular-nums text-cream">{row.value}</dd>
                    </div>
                    <div aria-hidden className="h-[3px] w-full bg-hall-deep">
                      <div className="bar-gilt h-full" style={{ width: `${Math.min(100, row.percent)}%` }} />
                    </div>
                  </div>
                ))}
              </dl>
            </>
          ) : progressionError ? (
            <CardError error={progressionError} />
          ) : (
            <CardSkeleton rows={4} />
          )}

          <div className="space-y-2.5">
            <h2 className={CARD_LABEL_CLASS}>{t.myProfile.skillsTitle}</h2>
            <ul className="flex flex-wrap gap-3">
              {owned.map((entry) => {
                const balance = ownership.balances.get(entry.skillId) ?? 0n;
                const name = effectNames[entry.effectType] ?? entry.effectType;
                return (
                  <li key={entry.skillId}>
                    <Link
                      href={`/market/${entry.skillId}`}
                      title={name}
                      className="relative grid size-20 place-items-center overflow-hidden rounded-xl bg-card ring-1 ring-gold/45 transition hover:-translate-y-0.5 hover:ring-gold-bright"
                    >
                      <SkillArt effectType={entry.effectType} size={80} alt={name} className="size-full object-cover" />
                      {balance > 1n && (
                        <span className="absolute bottom-1 right-1 rounded-full bg-gold px-1.5 font-display text-[10px] font-bold text-hall-deep">
                          ×{balance.toString()}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
              {Array.from({ length: Math.max(0, SKILL_SLOTS - owned.length) }, (_, index) => (
                <li key={`empty-${index}`}>
                  <Link
                    href="/market"
                    aria-label={index === 0 ? t.myProfile.addSkill : undefined}
                    tabIndex={index === 0 ? undefined : -1}
                    className="grid size-20 place-items-center rounded-xl border border-dashed border-gold/35 text-gold/60 transition-colors hover:border-gold hover:text-gold-bright"
                  >
                    <LuPlus aria-hidden className="size-6" />
                  </Link>
                </li>
              ))}
            </ul>
            {chainError && <CardError error={{ message: chainError }} />}
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <PointsCard summary={points.summary} leaderboard={points.leaderboard} error={points.error} />

        <section className="relative flex flex-col rounded-3xl bg-card p-4 card-lit sm:p-6">
          <GiltFrame corners={false} className="rounded-3xl" />
          <h2 className={CARD_LABEL_CLASS}>{t.myProfile.walletTitle}</h2>
          {wallet.isConnected ? (
            <div className="mt-3 flex flex-1 flex-col gap-3">
              <p className="text-sm leading-relaxed text-cream-muted">{t.myProfile.shareNote}</p>
              {wallet.address && (
                <Link
                  href={`/profile/${wallet.address}`}
                  className="mt-auto flex items-center gap-1.5 font-display text-sm font-semibold text-gold transition-colors hover:text-gold-bright"
                >
                  {t.myProfile.viewPublicProfile}
                  <LuChevronRight aria-hidden className="size-4 shrink-0" />
                </Link>
              )}
            </div>
          ) : (
            <div className="mt-3 flex flex-1 flex-col items-start gap-3">
              <p className="font-display text-sm font-semibold text-cream">{t.home.linkWalletNudge}</p>
              <p className="text-xs leading-relaxed text-cream-muted">{t.myProfile.walletGuestNote}</p>
              <GiltButton
                type="button"
                onClick={wallet.connect}
                disabled={wallet.isConnecting || !wallet.hasConnector}
                title={wallet.hasConnector ? undefined : t.shell.notInstalled}
                className="mt-auto"
              >
                <LuWallet aria-hidden className="size-4" />
                {wallet.isConnecting ? t.shell.connecting : t.shell.connect}
              </GiltButton>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

interface StatRow {
  readonly label: string;
  readonly value: string;
  /** Bar fill, 0-100. */
  readonly percent: number;
  readonly href?: string;
}
