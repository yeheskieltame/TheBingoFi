/**
 * The game shell's navigation model - pure data + the two path rules the
 * chrome asks about. Kept out of components/shell/GameShell.tsx so both rules
 * are unit-testable (this app has no DOM test harness; see web/README.md's
 * "Division of work": pure logic belongs in lib/, components just render).
 */

/** i18n key under `shell` for each destination's label; also the icon lookup key in GameShell. */
export type ShellNavKey = "home" | "play" | "quests" | "market" | "clubhouse" | "learn";

export interface ShellNavItem {
  readonly href: string;
  readonly key: ShellNavKey;
}

/**
 * The six launcher destinations, in display order - the same list feeds the
 * desktop sidebar and the mobile tab bar, so they can never drift apart.
 *
 * `/daily` is deliberately absent: the Daily Challenge is a HOME-page card
 * (components/home/DashboardCards.tsx's `DailyCard`), not a permanent tab,
 * and six short tabs is the most a phone-width bar can hold without
 * shrinking the labels to noise.
 * "clubhouse" labels `/clubhouse` (née `/plaza`; the old path permanently
 * redirects, see next.config.ts) - the route and the copy now share the
 * social hub's product name.
 */
export const SHELL_NAV_ITEMS: readonly ShellNavItem[] = [
  { href: "/", key: "home" },
  { href: "/play", key: "play" },
  { href: "/quests", key: "quests" },
  { href: "/market", key: "market" },
  { href: "/clubhouse", key: "clubhouse" },
  { href: "/learn", key: "learn" },
];

/**
 * Is `href` the nav item the current pathname belongs to? Exact match for
 * "/" (every path starts with it, so a prefix rule would keep Home lit
 * everywhere), prefix match on a "/" BOUNDARY for the rest - so /market/12
 * lights Market while /marketplace does not.
 */
export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * A live match is immersive: the shell renders its children and nothing else,
 * so the board owns the whole viewport (no sidebar, no tab bar, no chip).
 * The Play hub at /play keeps its chrome - only /play/match and anything
 * under it loses it.
 */
export function isImmersive(pathname: string): boolean {
  return pathname === "/play/match" || pathname.startsWith("/play/match/");
}
