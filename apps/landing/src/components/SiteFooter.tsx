import { brandVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { EXPLORER_URL, GITHUB_URL, WHITEPAPER_URL } from "@/lib/links";

export interface SiteFooterProps {
  readonly locale: Locale;
}

/** Off-site links, the Launch App CTA, the locale switcher, disclaimer, and copyright. */
export function SiteFooter({ locale }: SiteFooterProps) {
  const t = getDictionary(locale);
  const brand = brandVocabulary[locale];
  const copyright = t.footer.copyright.replace("{year}", String(new Date().getFullYear()));

  return (
    <footer className="border-t border-white/5 py-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <a
            href={WHITEPAPER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-ice/70 transition-colors hover:text-frost"
          >
            {t.footer.whitepaper}
          </a>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-ice/70 transition-colors hover:text-frost"
          >
            {t.footer.github}
          </a>
          <a
            href={EXPLORER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-ice/70 transition-colors hover:text-frost"
          >
            {t.footer.explorer}
          </a>
          <a href={APP_URL} className="text-sm text-ice/70 transition-colors hover:text-frost">
            {brand.launchApp}
          </a>
          <LocaleSwitcher locale={locale} />
        </div>

        <p className="max-w-2xl text-xs text-ice/50">{t.footer.disclaimer}</p>
        <p className="text-xs text-ice/40">{copyright}</p>
      </div>
    </footer>
  );
}
