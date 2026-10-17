"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { IconType } from "react-icons";
import { LuGamepad2, LuGraduationCap, LuHouse, LuLanguages, LuScrollText, LuStore, LuUsersRound } from "react-icons/lu";

import { setLocale } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
import { Logo, X_URL, XLogo } from "@thebingofi/ui";

import GiltFrame from "@/components/ornament/GiltFrame";
import GiltRing from "@/components/ornament/GiltRing";
import PlayerChip from "@/components/shell/PlayerChip";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import OpeningFilm from "@/components/OpeningFilm";
import WorldBackdrop from "@/components/home/WorldBackdrop";
import RightRail from "@/components/shell/RightRail";
import TourGuide from "@/components/tour/TourGuide";
import { strings } from "@/i18n";
import { isImmersive, isNavActive, SHELL_NAV_ITEMS, type ShellNavKey } from "@/lib/shellNav";

/**
 * The app's ONE chrome owner, mounted once in app/layout.tsx (it replaced
 * components/Header.tsx): a launcher frame around every page.
 *
 * - Desktop (`lg:`): a fixed 4.5rem rail of ICONS ONLY - the logo mark, the
 *   nav as square pills, and the language toggle at the bottom. Labels are
 *   still there for assistive tech (`aria-label` + `title` on every pill),
 *   they just no longer take a column of width away from the content.
 * - Wide desktop (`xl:`): a second, right-hand rail (shell/RightRail.tsx)
 *   carrying the account chip and the social/summary modules.
 * - Mobile: the SAME <nav> element re-lays-out as a fixed bottom tab bar
 *   (one element, not two, so there is exactly one navigation landmark for
 *   assistive tech), with the icon over its label as before.
 * - Inside a live match (lib/shellNav.ts's `isImmersive`) it renders its
 *   children and the background art, and nothing else: the board owns the
 *   viewport. The art lives HERE rather than in app/layout.tsx because the
 *   launcher canvas is flat (spec 2026-09-04 §1) - the photo is part of the
 *   match's night world, not of the app frame.
 *
 * The PlayerChip is wherever it can actually be reached: the right rail from
 * `xl:`, and the floating compact button in the top-right corner below that
 * (mobile AND the `lg:` band, where the icon rail has no room for it and the
 * right rail is not mounted yet) - so connect/disconnect and "My Profile"
 * are one click away at every width.
 *
 * Content width/padding lives here now. Pages keep their own inner layout,
 * so the container the removed header's sibling used to provide is
 * preserved rather than letting every page reflow.
 */

/** Icon per nav entry - kept out of lib/shellNav.ts so that module stays pure data, testable without React. */
const NAV_ICONS: Record<ShellNavKey, IconType> = {
  home: LuHouse,
  play: LuGamepad2,
  quests: LuScrollText,
  market: LuStore,
  clubhouse: LuUsersRound,
  learn: LuGraduationCap,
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
  const brandClass = "grid size-11 place-items-center rounded-xl transition-opacity hover:opacity-80";
  // The wordmark is gone with the rail's width, so the link's accessible
  // name now comes from aria-label/title instead of from visible text.
  // GILT (spec 2026-09-04 §4): the logo slot is an EMBLEM - the mark sits
  // inside the same jewelled ring the player avatars wear, which is what
  // turns a 28px icon at the top of a dark rail into the crest of the house.
  //
  // LUMEN (spec 2026-09-04 §5): the emblem is the brightest thing on the
  // rail. The ring already blooms (GiltRing), so the MARK inside it gets its
  // own small halo - otherwise a lit ring around a flat icon reads as an
  // empty frame.
  const brandContent = (
    <GiltRing size={40}>
      <Logo className="size-6 drop-shadow-[0_0_7px_rgb(198_160_84/0.6)]" />
    </GiltRing>
  );

  function toggleLocale() {
    setLocale(locale === "en" ? "ko" : "en");
  }

  if (isImmersive(pathname))
    return (
      <>
        {/* The match stage (phase 22): the launcher's black hall under one
            warm lamp, with the 3D Collectible Hero reference's film grain.
            `fixed inset-0` here (not in a page) because /market's full-bleed
            <main> uses -translate-x-1/2, and a transformed element becomes
            the containing block for `fixed` children. */}
        <div aria-hidden className="fixed inset-0 -z-10 bg-hall-deep">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_42%,rgb(198_160_84/0.16),transparent_72%)]" />
          <div className="stage-grain absolute inset-0" />
        </div>

        {/* `.stage` remaps the match's night/frost tokens onto the hall
            palette (globals.css); overflow-x-clip keeps the ghost BINGO
            from ever growing a horizontal scrollbar. */}
        <div className="stage flex-1 overflow-x-clip px-3 py-4 text-cream sm:px-6 sm:py-6">{children}</div>
      </>
    );

  return (
    // `.world` (globals.css) remaps the launcher's tokens onto the lobby
    // palette; `contents` keeps this wrapper out of layout while its custom
    // properties still reach every page, the rail and the tab bar.
    <div className="world contents">
      {/* The lobby's world behind every launcher page; the live match keeps its own stage. */}
      <WorldBackdrop />
      <OpeningFilm />

      <nav
        aria-label={t.shell.navLabel}
        // No hairline borders: the rail/tab bar reads as chrome because it is
        // DARKER than the hall canvas it sits against (spec §1's value contrast).
        className="fixed bottom-0 left-0 right-0 z-40 bg-hall-deep pb-[env(safe-area-inset-bottom)] lg:right-auto lg:top-0 lg:flex lg:w-[4.5rem] lg:flex-col lg:pb-0"
      >
        <div className="hidden shrink-0 justify-center py-5 lg:flex">
          {landingUrl ? (
            <a href={landingUrl} aria-label={t.shell.home} title={t.shell.home} className={brandClass}>
              {brandContent}
            </a>
          ) : (
            <Link href="/" aria-label={t.shell.home} title={t.shell.home} className={brandClass}>
              {brandContent}
            </Link>
          )}
        </div>

        {/*
         * LUMEN (spec 2026-09-04 §5) - a faint gilt separator. The rail has
         * never had a hairline border (elevation here is value contrast, spec
         * §1) and this is not one: it is a 36px rule that fades to nothing at
         * both ends, so it groups the rail into crest / navigation / settings
         * without drawing a box around anything. `lg:` only - the bottom tab
         * bar is a single row and has nothing to separate.
         */}
        <div
          aria-hidden
          className="mx-auto mb-3 hidden h-px w-9 bg-[linear-gradient(90deg,transparent,rgb(198_160_84/0.4),transparent)] lg:block"
        />

        <ul className="grid grid-cols-6 px-1 py-1 lg:flex lg:flex-col lg:gap-1 lg:px-0 lg:py-0">
          {SHELL_NAV_ITEMS.map((item) => {
            const active = isNavActive(pathname, item.href);
            const Icon = NAV_ICONS[item.key];
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  data-tour={`nav-${item.key}`}
                  aria-current={active ? "page" : undefined}
                  // Named for assistive tech at every width; from lg: the
                  // label stops rendering as text, so this is all there is.
                  aria-label={t.shell[item.key]}
                  title={t.shell[item.key]}
                  // Only the ICON wears the arctic pill. On phone the 10px label
                  // sits OUTSIDE it on the hall-deep bar (cream-on-hall-deep clears
                  // AA). Cream-on-arctic is 4.86:1, which clears WCAG AA-normal
                  // outright now - the label just stays off the pill for layout
                  // consistency with the lg: breakpoint below.
                  // From lg: the label is gone and the pill is all icon, exactly as before.
                  // The LABEL keeps the cream ramp; the gold treatment below
                  // applies to the icon alone, so the 10px phone label never
                  // has to carry text in a metal tint.
                  className={`group flex flex-col items-center gap-0.5 py-1.5 transition-colors lg:py-0 ${
                    active ? "text-cream" : "text-cream-muted hover:text-cream"
                  }`}
                >
                  <span
                    aria-hidden
                    // GILT (spec 2026-09-04 §4). Idle icons are gold at 70%
                    // (4.4:1 on hall-deep, clearing WCAG 1.4.11's 3:1 for a
                    // non-text control) and go full gold on hover (8.0:1).
                    // Both numbers ROSE under the MIDNIGHT retune: `hall-deep`
                    // dropped further than `gold` did.
                    //
                    // JUDGMENT CALL - the ACTIVE state stays an ARCTIC FILL,
                    // not the reference's lit-gold plaque. Navigation is
                    // ACTION, and the kit's rule is gold = frame, arctic =
                    // fill; a gold-filled pill would also have forced the icon
                    // to dark metal to stay legible, which reads as disabled.
                    // Instead the active pill is FRAMED: the arctic fill keeps
                    // its cream icon (4.86:1) and gains the gilt hairline plus
                    // the gold aura, so it is unmistakably the lit one while
                    // gold stays where it belongs - on the frame.
                    className={`relative grid h-8 w-12 place-items-center rounded-xl transition-colors lg:size-11 ${
                      active
                        ? "bg-arctic-deep text-cream shadow-[0_0_22px_-4px_rgb(198_160_84/0.5)]"
                        : "text-gold/70 group-hover:bg-card group-hover:text-gold"
                    }`}
                  >
                    {active && <GiltFrame corners={false} className="rounded-xl" />}
                    {/*
                     * LUMEN (spec 2026-09-04 §5) - the rail's SIDE INDICATOR:
                     * a short glowing gold bar in the rail's gutter, beside
                     * the lit pill. It is the launcher's clearest "you are
                     * here" mark and the one place gold is allowed to sit
                     * next to an arctic fill, because it is FRAME, not fill -
                     * the pill's own surface stays arctic and its icon stays
                     * cream (spec §2's gold/arctic division, unchanged).
                     *
                     * `lg:` only, and `-left-2` puts it in the 14px of rail
                     * that the 44px pill leaves over inside the 72px column,
                     * so it never overflows the rail. Below `lg:` the same nav
                     * is a bottom tab bar where a left-hand bar would read as
                     * pointing at the neighbouring tab - there, the aura on
                     * the pill and the cream label carry the state instead.
                     */}
                    {active && (
                      <span
                        aria-hidden
                        className="absolute -left-2 top-1/2 hidden h-6 w-[3px] -translate-y-1/2 rounded-full bg-[image:var(--gradient-gilt)] shadow-[var(--glow-gilt-strong)] lg:block"
                      />
                    )}
                    <Icon aria-hidden className="size-5 shrink-0" />
                  </span>
                  <span className="truncate font-display text-[0.65rem] font-bold lg:hidden">{t.shell[item.key]}</span>
                </Link>
              </li>
            );
          })}
        </ul>

        {/* mt-auto pins the language toggle (and the separator that now opens
            its group) to the rail's bottom edge. The PlayerChip menu KEEPS its
            own copy of this toggle: the rail is hidden below lg, so it is the
            only way to switch on a phone. */}
        <div
          aria-hidden
          className="mx-auto mb-4 mt-auto hidden h-px w-9 bg-[linear-gradient(90deg,transparent,rgb(198_160_84/0.4),transparent)] lg:block"
        />
        <div className="hidden flex-col items-center gap-1 pb-4 lg:flex">
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.shell.followX}
            title={t.shell.followX}
            className="grid size-11 place-items-center rounded-xl text-gold/70 transition-colors hover:bg-card hover:text-gold"
          >
            <XLogo className="size-[18px]" />
          </a>
          <button
            type="button"
            onClick={toggleLocale}
            // aria-label names the control, title what clicking it does -
            // and langSwitch names the other language IN that language
            // first, so a Korean speaker stuck on the English build can
            // still find the switch (same wording as PlayerChip's item).
            aria-label={t.shell.language}
            title={t.shell.langSwitch}
            className="grid size-11 place-items-center rounded-xl text-gold/70 transition-colors hover:bg-card hover:text-gold"
          >
            <LuLanguages aria-hidden className="size-5" />
          </button>
        </div>
      </nav>

      <div data-tour="player-chip" className="absolute right-3 top-3 z-40 xl:hidden">
        <PlayerChip compact />
      </div>

      <RightRail />
      <TourGuide />

      {/* pb clears the tab bar (plus its safe-area inset), pt clears the floating chip. */}
      <div className="flex-1 lg:pl-[4.5rem] xl:pr-72">
        <div className="mx-auto w-full max-w-7xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-16 sm:px-6 lg:px-8 lg:pb-8 xl:pt-6">
          <AnnouncementBanner />
          {children}
        </div>
      </div>
    </div>
  );
}
