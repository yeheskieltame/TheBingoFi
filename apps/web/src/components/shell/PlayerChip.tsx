"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LuChevronDown, LuLanguages, LuLogIn, LuLogOut, LuTriangleAlert, LuUser, LuWallet } from "react-icons/lu";

import { setLocale } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
import { X_URL, XLogo } from "@thebingofi/ui";

import GiltFrame from "@/components/ornament/GiltFrame";
import GiltRing from "@/components/ornament/GiltRing";
import { useSession } from "@/components/SessionProvider";
import { useProgression } from "@/hooks/useProgression";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { truncateAddress } from "@/lib/chain";
import { playerChipDisplay } from "@/lib/playerChip";

/**
 * The account chip the shell pins: who you are (avatar, nickname, level, XP
 * bar) plus the menu that used to be the header's right-hand side - My
 * Profile, connect/disconnect, the wrong-network switch and the language
 * toggle. Two presentations of the SAME component: the right rail's full
 * chip (`compact` off, shell/RightRail.tsx's top card) and the floating
 * avatar button pinned to the top-right corner below `xl:` (`compact` on).
 *
 * Like the header before it, this is not a "dumb" components/ entry in the
 * README's sense: wallet, locale and progression are cross-cutting state that
 * belongs to no single page, so it reads its own hooks instead of having
 * props threaded down from a layout.
 *
 * Honesty (CLAUDE.md - the server is authoritative): the level and bar are
 * whatever GET /progression served, or the genuinely-zero level-1 state of a
 * guest who has never played. While a known account's fetch is in flight
 * there is simply no level line - nothing is guessed.
 */

interface PlayerChipProps {
  /** Mobile presentation: avatar disc only, menu opens downward from the top-right corner. */
  readonly compact?: boolean;
}

export default function PlayerChip({ compact = false }: PlayerChipProps) {
  const locale = useLocale();
  const t = strings[locale].shell;
  const wallet = useWallet();
  const pathname = usePathname();
  // The compact chip prints no level, so it opts out of the fetch (see the hook's `enabled` note).
  const { progression, accountId } = useProgression(!compact);
  // Session-scoped identity (Phase 17, components/SessionProvider.tsx): the
  // nickname belongs to the ACTIVE account, so a wallet-bound account's name
  // renders only while its wallet is connected - disconnect and the chip is
  // a guest again instantly (the user ruling 2026-09-05).
  const session = useSession();
  const nickname = session.nickname;

  const display = playerChipDisplay(progression, accountId, nickname);

  /**
   * Ported from the removed header: the menu stores the pathname it was
   * opened at and counts as closed the moment the pathname changes (e.g.
   * clicking "My Profile") - derived state, not an effect.
   */
  const [openedAtPath, setOpenedAtPath] = useState<string | null>(null);
  const menuOpen = openedAtPath === pathname;
  const setMenuOpen = useCallback((next: boolean) => setOpenedAtPath(next ? pathname : null), [pathname]);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, setMenuOpen]);

  function toggleLocale() {
    setLocale(locale === "en" ? "ko" : "en");
  }

  // GILT (spec 2026-09-04 §4): the tinted initial disc is unchanged - it just
  // now sits inside the jewelled ring. `GiltRing` insets its child to 78% of
  // the ring, so the disc draws at ~36px inside a 46px frame; the avatar box
  // grew from 36px to 46px, so the expanded chip stands ~10px taller than the
  // pre-GILT chip - deliberate (the ring needs breathing room).
  const avatar = (
    <GiltRing size={46}>
      <span
        aria-hidden
        className={`grid size-full place-items-center rounded-full font-display text-sm font-bold text-cream ${display.tint}`}
      >
        {display.initial ?? <LuUser className="size-4" />}
      </span>
    </GiltRing>
  );

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={t.accountMenu}
        className={
          compact
            ? "relative grid place-items-center rounded-full bg-card p-1 card-lit transition-colors hover:bg-card-raised"
            : "relative flex w-full items-center gap-2.5 rounded-2xl bg-card p-2 text-left card-lit transition-colors hover:bg-card-raised"
        }
      >
        {/* The compact chip is already a ring around a ring - it takes the
            hairline-only frame so the two do not fight. */}
        <GiltFrame corners={!compact} className={compact ? "rounded-full" : "rounded-2xl"} />
        {avatar}
        {!compact && (
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1">
              <span className="truncate font-display text-sm font-bold text-cream">{display.name ?? t.guest}</span>
              <LuChevronDown
                aria-hidden
                className={`ml-auto size-3.5 shrink-0 text-cream-muted transition-transform ${menuOpen ? "rotate-180" : ""}`}
              />
            </span>
            {display.level !== null && (
              <>
                <span className="block text-[0.7rem] leading-tight text-cream-muted">
                  {t.level.replace("{level}", String(display.level))}
                </span>
                {/* 2px XP bar: xpIntoLevel / xpForNextLevel, where xpForNextLevel is the level's SIZE (see lib/playerChip.ts). */}
                <span aria-hidden className="mt-1 block h-0.5 w-full overflow-hidden rounded-full bg-hall-deep">
                  <span className="block h-full rounded-full bar-gilt" style={{ width: `${display.xpPercent}%` }} />
                </span>
              </>
            )}
          </span>
        )}
      </button>

      {menuOpen && (
        <div
          role="menu"
          // Both presentations now sit at the TOP of their container (the
          // right rail's first card, the floating corner button), so both
          // menus open downward - the full chip used to open upward when it
          // was pinned to the old sidebar's bottom edge. The card tint sits on
          // an opaque hall ground: `.world`'s card colour is translucent, and
          // the page showed through the menu.
          className={`absolute z-50 w-52 overflow-hidden rounded-2xl bg-hall bg-[linear-gradient(var(--color-card),var(--color-card))] py-1 shadow-2xl shadow-black/60 ${
            compact ? "right-0 top-12" : "left-0 top-full mt-2"
          }`}
        >
          {wallet.isConnected && (
            <p className="px-4 pb-1.5 pt-1 font-mono text-[0.7rem] text-cream-muted">
              {truncateAddress(wallet.address ?? "")}
            </p>
          )}

          {/* Always shown: /profile is the player's OWN account page and needs
              no wallet (app/profile/page.tsx). It used to be the public
              /profile/<address> card, which left a guest with no way to reach
              their own profile at all - that page is now linked FROM /profile,
              once a wallet is actually linked. */}
          <Link
            role="menuitem"
            href="/profile"
            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-cream-muted transition-colors hover:bg-card-raised hover:text-cream"
          >
            <LuUser aria-hidden className="size-4" />
            {t.myProfile}
          </Link>

          {wallet.isConnected && wallet.wrongNetwork && (
            <button
              role="menuitem"
              type="button"
              onClick={wallet.switchToGiwaSepolia}
              disabled={wallet.isSwitchingNetwork}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gold transition-colors hover:bg-card-raised disabled:opacity-60"
            >
              <LuTriangleAlert aria-hidden className="size-4" />
              {wallet.isSwitchingNetwork ? t.switching : t.switchNetwork}
            </button>
          )}

          {/* Connected wallet with a linked account but no live session here
              (spec 2026-09-05 §4.3): the automatic sign-in already ran once
              this page-load, so this entry is the MANUAL retry - e.g. after a
              rejected signature. Renders only while the probe says an account
              exists, so an unlinked wallet is never prompted. */}
          {session.canSignInWithWallet && (
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                setMenuOpen(false);
                session.signInWithWallet();
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-cream-muted transition-colors hover:bg-card-raised hover:text-cream"
            >
              <LuLogIn aria-hidden className="size-4" />
              {t.signInWithWallet}
            </button>
          )}

          {wallet.isConnected ? (
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                setMenuOpen(false);
                wallet.disconnect();
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-cream-muted transition-colors hover:bg-card-raised hover:text-cream"
            >
              <LuLogOut aria-hidden className="size-4" />
              {t.disconnect}
            </button>
          ) : (
            <button
              role="menuitem"
              type="button"
              onClick={wallet.connect}
              disabled={wallet.isConnecting || !wallet.hasConnector}
              // Guest play never needs a wallet (CLAUDE.md), so a missing
              // extension is a disabled item with an explanation, not a blocker.
              title={wallet.hasConnector ? undefined : t.notInstalled}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-cream-muted transition-colors hover:bg-card-raised hover:text-cream disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LuWallet aria-hidden className="size-4" />
              {wallet.isConnecting ? t.connecting : t.connect}
            </button>
          )}

          <button
            role="menuitem"
            type="button"
            onClick={toggleLocale}
            aria-label={t.langSwitch}
            title={t.langSwitch}
            className="flex w-full items-center gap-2.5 border-t border-cream/10 px-4 py-2.5 text-left text-sm text-cream-muted transition-colors hover:bg-card-raised hover:text-cream"
          >
            <LuLanguages aria-hidden className="size-4" />
            {/* Names the language CURRENTLY active; what clicking does is in aria-label/title. */}
            <span aria-hidden>{t.langFlag}</span>
            <span className="font-display font-bold">{t.langToggle}</span>
          </button>
          <a
            role="menuitem"
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.followX}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-cream-muted transition-colors hover:bg-card-raised hover:text-cream"
          >
            <XLogo className="size-4" />
            {t.followX}
          </a>
        </div>
      )}
    </div>
  );
}
