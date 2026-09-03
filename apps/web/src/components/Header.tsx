"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LuChevronDown, LuLogOut, LuUser } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";
import { setLocale } from "@thebingofi/i18n";
import { Logo } from "@thebingofi/ui";
import { truncateAddress } from "@/lib/chain";

/**
 * Small site-wide nav + wallet connect/disconnect + language switcher,
 * mounted once in app/layout.tsx so it shows up on every page. Not a "dumb"
 * components/ entry in the README's table sense - wallet/locale state is
 * genuinely cross-cutting (not owned by any one page's hook), so it reads
 * wagmi/useLocale directly rather than needing props threaded from a
 * layout-level fetch.
 */

/**
 * Nav links, in display order - a single source so the markup isn't repeated 4x.
 * "Play" points to the landing page (which still carries a mode picker of its
 * own), but `also` keeps it lit on the Play hub (/play) and inside a live
 * room (/play/match), which the `${href}/` prefix match below covers.
 */
const NAV_ITEMS = [
  { href: "/", key: "play", also: "/play" },
  { href: "/daily", key: "daily" },
  { href: "/quests", key: "quests" },
  { href: "/market", key: "market" },
  { href: "/plaza", key: "plaza" },
] as const;

export default function Header() {
  const locale = useLocale();
  const t = strings[locale];
  const wallet = useWallet();
  const pathname = usePathname();

  /** Landing site origin (see apps/web/.env.example). Set → the logo is a
   *  plain external link to the marketing site; unset → it stays an internal
   *  "/" link, so the header keeps working before the landing app exists. */
  const landingUrl = process.env.NEXT_PUBLIC_LANDING_URL;

  /** Wallet menu (profile + disconnect). Used to be two separate pills for
   *  address and Disconnect; merged so the right-hand bar isn't cramped and
   *  the actions are grouped together. */
  /** Stores the pathname the menu was opened at; the menu is considered closed
   *  as soon as the pathname changes (e.g. clicking "My Profile") — derived,
   *  not an effect. */
  const [openedAtPath, setOpenedAtPath] = useState<string | null>(null);
  const walletMenuOpen = openedAtPath === pathname;
  const setWalletMenuOpen = useCallback((next: boolean) => setOpenedAtPath(next ? pathname : null), [pathname]);
  const walletMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!walletMenuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!walletMenuRef.current?.contains(event.target as Node)) setWalletMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setWalletMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [walletMenuOpen, setWalletMenuOpen]);

  function toggleLocale() {
    setLocale(locale === "en" ? "ko" : "en");
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-night/85 text-frost backdrop-blur-md">
      {/* 3 columns (logo | center nav | actions). On mobile it becomes 2 rows:
          logo + actions on the first row, nav fills the second row (can be
          scrolled horizontally if cramped) - if everything were left to wrap,
          the sticky header would eat up 3 rows of screen. */}
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 px-3 py-2.5 sm:px-6 md:grid-cols-[1fr_auto_1fr] md:gap-4 md:py-3">
        {/* Logo stays a Home link, with no active indicator - the "Play" nav
            entry marks "/" so there aren't two lit markers at once. */}
        {landingUrl ? (
          <a
            href={landingUrl}
            title={t.nav.home}
            className="flex items-center gap-2 justify-self-start font-display text-xl font-bold tracking-tight text-frost transition-opacity hover:opacity-80 sm:text-2xl"
          >
            {/* Decorative mark: the wordmark next to it already serves as the link's accessible name. */}
            <Logo className="size-7" />
            {t.landing.title}
          </a>
        ) : (
          <Link
            href="/"
            title={t.nav.home}
            className="flex items-center gap-2 justify-self-start font-display text-xl font-bold tracking-tight text-frost transition-opacity hover:opacity-80 sm:text-2xl"
          >
            {/* Decorative mark: the wordmark next to it already serves as the link's accessible name. */}
            <Logo className="size-7" />
            {t.landing.title}
          </Link>
        )}

        <nav
          aria-label={t.nav.home}
          className="order-last col-span-2 -mx-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:order-none md:col-span-1 md:mx-0 md:overflow-visible md:px-0 md:justify-self-center"
        >
          <ul className="flex items-center justify-center gap-0.5 lg:gap-1">
            {NAV_ITEMS.map((item) => {
              // startsWith catches sub-routes (e.g. /market/xyz will also light up);
              // `also` catches other pages that still "belong" to this entry (/play).
              const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
              const active = matches(item.href) || ("also" in item && matches(item.also));
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`relative block whitespace-nowrap rounded-full px-2 py-1.5 font-display text-sm transition-colors sm:px-2.5 sm:text-[0.95rem] lg:px-3 lg:text-base after:absolute after:inset-x-3 after:-bottom-0.5 after:h-0.5 after:rounded-full after:transition-colors after:content-[''] ${
                      active
                        ? "font-bold text-frost after:bg-frost"
                        : "font-semibold text-ice/60 after:bg-transparent hover:text-frost"
                    }`}
                  >
                    {t.nav[item.key]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 justify-self-end">
          <button
            type="button"
            onClick={toggleLocale}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/15 pl-2.5 pr-3 text-ice transition-colors hover:border-white/30 hover:text-frost"
            aria-label={t.nav.langSwitch}
            title={t.nav.langSwitch}
          >
            {/* Indicates the language that is CURRENTLY active; its action ("switch to ...")
                lives in aria-label/title. Flag emoji don't render on Windows Chrome (they
                fall back to the letters "GB"/"KR"), which is why the language code is
                still shown next to it. */}
            <span aria-hidden className="text-base leading-none">
              {t.nav.langFlag}
            </span>
            <span className="font-display text-sm font-bold leading-none">{t.nav.langToggle}</span>
          </button>

          {wallet.isConnected ? (
            <>
              {wallet.wrongNetwork && (
                <button
                  type="button"
                  onClick={wallet.switchToGiwaSepolia}
                  disabled={wallet.isSwitchingNetwork}
                  className="flex h-9 shrink-0 items-center whitespace-nowrap rounded-full bg-amber-500 px-4 font-display text-sm font-bold text-night transition-colors hover:bg-amber-400 disabled:opacity-60"
                >
                  {wallet.isSwitchingNetwork ? t.wallet.switching : t.wallet.switchNetwork}
                </button>
              )}
              {/* One address pill + menu: profile and disconnect become the dropdown's contents. */}
              <div ref={walletMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setWalletMenuOpen(!walletMenuOpen)}
                  aria-haspopup="menu"
                  aria-expanded={walletMenuOpen}
                  className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 pl-3 pr-2 font-mono text-xs text-ice transition-colors hover:border-white/30 hover:text-frost"
                >
                  {truncateAddress(wallet.address ?? "")}
                  <LuChevronDown
                    aria-hidden
                    className={`size-3.5 transition-transform ${walletMenuOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {walletMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-11 z-50 w-48 overflow-hidden rounded-2xl border border-white/12 bg-night/95 py-1 shadow-2xl shadow-black/60 backdrop-blur-md"
                  >
                    <Link
                      role="menuitem"
                      href={`/profile/${wallet.address}`}
                      className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-ice transition-colors hover:bg-white/10 hover:text-frost"
                    >
                      <LuUser aria-hidden className="size-4" />
                      {t.nav.profile}
                    </Link>
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setWalletMenuOpen(false);
                        wallet.disconnect();
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-ice transition-colors hover:bg-white/10 hover:text-frost"
                    >
                      <LuLogOut aria-hidden className="size-4" />
                      {t.wallet.disconnect}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={wallet.connect}
              disabled={wallet.isConnecting || !wallet.hasConnector}
              title={wallet.hasConnector ? undefined : t.wallet.notInstalled}
              className="flex h-9 shrink-0 items-center whitespace-nowrap rounded-full bg-frost px-4 font-display text-sm font-bold text-glacier-ink sm:px-5 transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {wallet.isConnecting ? t.wallet.connecting : t.wallet.connect}
            </button>
          )}
        </div>
      </div>
      {!wallet.hasConnector && (
        <p className="mx-auto max-w-6xl px-4 pb-2 text-center text-xs text-amber-300 sm:px-6">
          {t.wallet.notInstalled}
        </p>
      )}
    </header>
  );
}
