import Link from "next/link";
import { brandVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import { Logo } from "@thebingofi/ui";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { localePath, WHITEPAPER_URL } from "@/lib/links";

export interface SiteHeaderProps {
  readonly locale: Locale;
}

/** In-page section anchors, in nav order, paired with their `t.nav` key. */
const NAV_LINKS = [
  { id: "how-to-play", key: "howToPlay" },
  { id: "modes", key: "modes" },
  { id: "skills", key: "skills" },
  { id: "social", key: "social" },
  { id: "onchain", key: "onchain" },
] as const;

/**
 * Sticky site header: skip link, brand mark, in-page nav, whitepaper link,
 * locale switcher, and the Launch App CTA. Plain anchors for the fragment
 * links (no client router involved), a horizontal-scroll row on narrow
 * screens instead of a JS-driven menu — this is a Server Component.
 */
export function SiteHeader({ locale }: SiteHeaderProps) {
  const t = getDictionary(locale);
  const brand = brandVocabulary[locale];

  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-frost focus:px-4 focus:py-2 focus:font-display focus:text-sm focus:font-bold focus:text-glacier-ink focus:outline-none focus:ring-2 focus:ring-frost focus:ring-offset-2 focus:ring-offset-night"
      >
        {t.nav.skipToContent}
      </a>
      <header className="sticky top-0 z-40 border-b border-white/5 bg-night/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link
            href={localePath(locale)}
            className="flex shrink-0 items-center gap-2 font-display text-lg font-bold text-frost transition-opacity hover:opacity-80"
          >
            <Logo size={28} />
            {brand.productName}
          </Link>

          <nav
            aria-label={t.nav.primaryLabel}
            className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <ul className="flex items-center gap-4 whitespace-nowrap font-display text-sm font-semibold text-ice/70">
              {NAV_LINKS.map(({ id, key }) => (
                <li key={id}>
                  <a href={`#${id}`} className="transition-colors hover:text-frost">
                    {t.nav[key]}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href={WHITEPAPER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition-colors hover:text-frost"
                >
                  {t.nav.whitepaper}
                </a>
              </li>
            </ul>
          </nav>

          <div className="flex shrink-0 items-center gap-3">
            <LocaleSwitcher locale={locale} />
            <a
              href={APP_URL}
              className="rounded-full bg-frost px-4 py-2 font-display text-sm font-bold text-glacier-ink transition-opacity hover:opacity-85"
            >
              {brand.launchApp}
            </a>
          </div>
        </div>
      </header>
    </>
  );
}
