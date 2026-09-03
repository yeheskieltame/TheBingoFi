"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { IconType } from "react-icons";
import { LuGamepad2, LuHouse, LuScrollText, LuStore, LuUsersRound } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";
import { Logo } from "@thebingofi/ui";

import PlayerChip from "@/components/shell/PlayerChip";
import { strings } from "@/i18n";
import { isImmersive, isNavActive, SHELL_NAV_ITEMS, type ShellNavKey } from "@/lib/shellNav";

/**
 * The app's ONE chrome owner, mounted once in app/layout.tsx (it replaced
 * components/Header.tsx): a launcher frame around every page.
 *
 * - Desktop (`lg:`): a fixed 14rem sidebar - brand, the nav list, the
 *   PlayerChip pinned at the bottom - with the content area inset by the
 *   same width.
 * - Mobile: the SAME <nav> element re-lays-out as a fixed bottom tab bar
 *   (one element, not two, so there is exactly one navigation landmark for
 *   assistive tech), and the PlayerChip floats as a compact avatar button in
 *   the top-right corner.
 * - Inside a live match (lib/shellNav.ts's `isImmersive`) it renders its
 *   children and nothing else: the board owns the viewport.
 *
 * Content width/padding lives here now. Pages keep their own inner layout,
 * so the max-w-6xl container the removed header's sibling used to provide is
 * preserved rather than letting every page reflow.
 */

/** Icon per nav entry - kept out of lib/shellNav.ts so that module stays pure data, testable without React. */
const NAV_ICONS: Record<ShellNavKey, IconType> = {
  home: LuHouse,
  play: LuGamepad2,
  quests: LuScrollText,
  market: LuStore,
  clubhouse: LuUsersRound,
};

export default function GameShell({ children }: { readonly children: React.ReactNode }) {
  const locale = useLocale();
  const t = strings[locale];
  const pathname = usePathname();

  /**
   * Landing site origin (see apps/web/.env.example). Set → the brand is a
   * plain external link to the marketing site; unset → it stays an internal
   * "/" link, so the shell keeps working before the landing app exists.
   */
  const landingUrl = process.env.NEXT_PUBLIC_LANDING_URL;
  const brandClass =
    "flex items-center gap-2 font-display text-xl font-bold tracking-tight text-frost transition-opacity hover:opacity-80";
  const brandContent = (
    <>
      {/* Decorative mark: the wordmark next to it already serves as the link's accessible name. */}
      <Logo className="size-7" />
      {t.landing.title}
    </>
  );

  if (isImmersive(pathname)) return <div className="flex-1 px-3 py-4 sm:px-6 sm:py-6">{children}</div>;

  return (
    <>
      <nav
        aria-label={t.shell.navLabel}
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/8 bg-night-soft/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:right-auto lg:top-0 lg:flex lg:w-56 lg:flex-col lg:border-r lg:border-t-0 lg:pb-0"
      >
        <div className="hidden shrink-0 px-4 py-5 lg:block">
          {landingUrl ? (
            <a href={landingUrl} title={t.shell.home} className={brandClass}>
              {brandContent}
            </a>
          ) : (
            <Link href="/" title={t.shell.home} className={brandClass}>
              {brandContent}
            </Link>
          )}
        </div>

        <ul className="grid grid-cols-5 px-1 py-1 lg:flex lg:flex-col lg:gap-1 lg:px-3 lg:py-0">
          {SHELL_NAV_ITEMS.map((item) => {
            const active = isNavActive(pathname, item.href);
            const Icon = NAV_ICONS[item.key];
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-2 transition-colors lg:flex-row lg:gap-3 lg:px-3 lg:py-2.5 ${
                    active ? "bg-glacier/30 text-frost" : "text-ice/60 hover:bg-white/5 hover:text-frost"
                  }`}
                >
                  <Icon aria-hidden className="size-5 shrink-0" />
                  <span className="truncate font-display text-[0.65rem] font-bold lg:text-sm">{t.shell[item.key]}</span>
                </Link>
              </li>
            );
          })}
        </ul>

        {/* mt-auto pins the chip to the sidebar's bottom edge; on mobile it is the floating button below instead. */}
        <div className="mt-auto hidden px-3 pb-4 lg:block">
          <PlayerChip />
        </div>
      </nav>

      <div className="fixed right-3 top-3 z-40 lg:hidden">
        <PlayerChip compact />
      </div>

      {/* pb clears the tab bar (plus its safe-area inset), pt clears the floating chip. */}
      <div className="flex-1 lg:pl-56">
        <div className="mx-auto w-full max-w-6xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-16 sm:px-6 lg:px-8 lg:pb-8 lg:pt-6">
          {children}
        </div>
      </div>
    </>
  );
}
