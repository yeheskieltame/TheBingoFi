import Link from "next/link";
import { LOCALES, type Locale } from "@thebingofi/i18n/locale";

import { getDictionary } from "@/i18n";
import { localePath } from "@/lib/links";

export interface LocaleSwitcherProps {
  readonly locale: Locale;
}

/**
 * Plain links to the other locale prefixes — no client-side state, the proxy
 * persists the choice via the `NEXT_LOCALE` cookie on the next request. Each
 * locale name is printed in its own language (`languageNames`), so the pair
 * reads the same regardless of which locale's dictionary supplies it.
 */
export function LocaleSwitcher({ locale }: LocaleSwitcherProps) {
  const t = getDictionary(locale);
  return (
    <nav aria-label={t.nav.languageLabel} className="flex items-center gap-1 font-display text-sm font-semibold">
      {LOCALES.map((target) => (
        <Link
          key={target}
          href={localePath(target)}
          hrefLang={target}
          lang={target}
          aria-current={target === locale ? "page" : undefined}
          className="rounded-full px-2 py-1 text-ice/70 transition-colors hover:text-frost aria-[current=page]:text-frost aria-[current=page]:underline aria-[current=page]:underline-offset-4"
        >
          {t.nav.languageNames[target]}
        </Link>
      ))}
    </nav>
  );
}
