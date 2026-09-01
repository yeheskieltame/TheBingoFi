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
 * links (no client router involved) — this is a Server Component.
 *
 * Three things always fit, at every width from 390 px up: the mark, the
 * language pair, and Launch App. What gives way, in the order it costs the
 * least, is the section nav (under `lg`, where six labels plus the controls no
 * longer fit on one line — the same anchors are one scroll away) and then the
 * wordmark, which drops to `sr-only` under `sm` so the brand link keeps its
 * accessible name while the logo carries the brand.
 *
 * The bar's height is load-bearing: `py-3` around a 36 px control row plus the
 * hairline border is the 61 px the hero stage slides under (`-mt-15` in
 * HeroStage.tsx). Anything added here has to fit that row.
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
      <header className="glass sticky top-0 z-40 rounded-none border-b border-white/5 bg-night/80">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link
            href={localePath(locale)}
            className="flex shrink-0 items-center gap-2 font-display text-lg font-bold text-frost transition-opacity hover:opacity-80"
          >
            <Logo size={28} />
            <span className="sr-only sm:not-sr-only">{brand.productName}</span>
          </Link>

          {/* `overflow-x-auto` is the safety net, not the layout: the six
              labels fit at 1024 px with room to spare, and if a font swap ever
              takes that room the row scrolls instead of pushing Launch App
              off the bar. */}
          <nav
            aria-label={t.nav.primaryLabel}
            className="hidden min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] lg:block [&::-webkit-scrollbar]:hidden"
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

          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <LocaleSwitcher locale={locale} />
            <a
              href={APP_URL}
              className="whitespace-nowrap rounded-full bg-frost px-4 py-2 font-display text-sm font-bold text-glacier-ink transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost focus-visible:ring-offset-2 focus-visible:ring-offset-night"
            >
              {brand.launchApp}
            </a>
          </div>
        </div>
      </header>
    </>
  );
}
