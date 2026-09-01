import { isLocale, negotiateLocale, type Locale } from "@thebingofi/i18n/locale";

import { localePath } from "./links.ts";

/** Remembers the visitor's last resolved locale so `/` stops re-negotiating. */
export const LOCALE_COOKIE = "NEXT_LOCALE";

export type LocaleRoute =
  { readonly kind: "pass"; readonly locale: Locale } | { readonly kind: "redirect"; readonly to: string };

/**
 * Pure routing decision behind `proxy.ts` (spec §8.3): a path that already
 * carries a supported locale prefix is served as-is, anything else is
 * redirected under the visitor's locale — cookie first, then Accept-Language,
 * then English — with the rest of the path preserved.
 */
export function resolveLocaleRoute(
  pathname: string,
  cookieLocale: string | undefined,
  acceptLanguage: string | null,
): LocaleRoute {
  const first = pathname.split("/")[1];
  if (isLocale(first)) return { kind: "pass", locale: first };
  const locale = isLocale(cookieLocale) ? cookieLocale : negotiateLocale(acceptLanguage);
  return { kind: "redirect", to: localePath(locale, pathname) };
}
