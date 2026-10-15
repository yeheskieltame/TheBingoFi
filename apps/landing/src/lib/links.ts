import { giwaSepolia } from "@thebingofi/chain";
import type { Locale } from "@thebingofi/i18n/locale";

import { APP_URL } from "./env.ts";

export const WHITEPAPER_URL = "https://the-bingo-fi-a4951ed8.mintlify.site";
export const EXPLORER_URL = giwaSepolia.blockExplorers.default.url;

/** Deep link into the game app; the query string travels with the path. */
export function appPath(path: string): string {
  return `${APP_URL}${path}`;
}

/** `/en`, `/ko/anything` — the root path collapses to the bare prefix. */
export function localePath(locale: Locale, path = "/"): string {
  return path === "/" ? `/${locale}` : `/${locale}${path}`;
}
