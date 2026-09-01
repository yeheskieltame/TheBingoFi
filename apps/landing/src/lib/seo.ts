import type { Locale } from "@thebingofi/i18n/locale";

import { localePath } from "./links.ts";

/**
 * `alternates.languages` for every page: one entry per locale plus the
 * `x-default` that search engines serve to unmatched languages. The paths are
 * relative — Next resolves them against `metadataBase`.
 */
export function localeAlternates(): Record<"en" | "ko" | "x-default", string> {
  return { en: localePath("en"), ko: localePath("ko"), "x-default": localePath("en") };
}

/** Open Graph wants a language_TERRITORY tag, not a bare language code. */
export function ogLocale(locale: Locale): "en_US" | "ko_KR" {
  return locale === "ko" ? "ko_KR" : "en_US";
}
