/**
 * Supported UI locales. English is the default (and the SSR snapshot);
 * Korean is the market language for the GIWA launch (design spec §8).
 * Indonesian was dropped in Phase 2 - a stored "id" preference is rejected by
 * isLocale, so it falls back to English rather than crashing a lookup.
 */
export const LOCALES = ["en", "ko"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * Picks the best supported locale from an HTTP Accept-Language header
 * (RFC 9110 §12.5.4): entries are ranked by their q-value (default 1), region
 * subtags are ignored (`ko-KR` matches `ko`), wildcards and unsupported tags are
 * skipped, and anything unparsable falls back to DEFAULT_LOCALE.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;

  const ranked = acceptLanguage
    .split(",")
    .map((entry, index) => {
      const [tagPart = "", ...params] = entry.trim().split(";");
      const tag = tagPart.trim().toLowerCase();
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam ? Number.parseFloat(qParam.slice(2)) : 1;
      return { tag, q: Number.isFinite(q) ? q : 0, index };
    })
    .filter((entry) => entry.tag.length > 0 && entry.tag !== "*" && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const { tag } of ranked) {
    const base = tag.split("-")[0] ?? tag;
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
