import type { MetadataRoute } from "next";
import { LOCALES } from "@thebingofi/i18n/locale";

import { SITE_URL } from "@/lib/env";
import { localePath } from "@/lib/links";

/** One entry per locale, each cross-linking the others through `alternates`. */
export default function sitemap(): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(LOCALES.map((locale) => [locale, `${SITE_URL}${localePath(locale)}`]));
  return LOCALES.map((locale) => ({
    url: `${SITE_URL}${localePath(locale)}`,
    changeFrequency: "weekly",
    priority: locale === "en" ? 1 : 0.9,
    alternates: { languages },
  }));
}
