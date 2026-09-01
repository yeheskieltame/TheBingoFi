import { brandVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { EXPLORER_URL, GITHUB_URL, WHITEPAPER_URL } from "@/lib/links";

export interface SiteFooterProps {
  readonly locale: Locale;
}

/** One row of links, and one link's worth of styling for all of them. */
const LINK_CLASS = "text-sm text-ice/80 transition-colors hover:text-frost";

/**
 * Off-site links, the Launch App CTA, the locale switcher, disclaimer, and
 * copyright — the page's quietest surface. Glass, like the header, so the two
 * ends of the page are made of the same material; no hover lift, no accent.
 */
export function SiteFooter({ locale }: SiteFooterProps) {
  const t = getDictionary(locale);
  const brand = brandVocabulary[locale];
  const copyright = t.footer.copyright.replace("{year}", String(new Date().getFullYear()));

  return (
    <footer className="glass mt-auto rounded-none border-t border-white/5 bg-night/60 py-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <a href={WHITEPAPER_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            {t.footer.whitepaper}
          </a>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            {t.footer.github}
          </a>
          <a href={EXPLORER_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            {t.footer.explorer}
          </a>
          <a href={APP_URL} className={LINK_CLASS}>
            {brand.launchApp}
          </a>
          <LocaleSwitcher locale={locale} />
        </div>

        {/* Never under text-ice/70: at /50 and /40 these two lines were the
            page's only sub-4.5:1 text, and a disclaimer is exactly the kind of
            line that has to be readable. */}
        <p className="max-w-2xl text-xs text-ice/70">{t.footer.disclaimer}</p>
        <p className="text-xs text-ice/70">{copyright}</p>
      </div>
    </footer>
  );
}
