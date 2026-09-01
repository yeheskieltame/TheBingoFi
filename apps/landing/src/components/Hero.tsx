import type { Locale } from "@thebingofi/i18n/locale";

import { getDictionary } from "@/i18n";
import { APP_URL } from "@/lib/env";
import { WHITEPAPER_URL } from "@/lib/links";

export interface HeroProps {
  readonly locale: Locale;
}

/**
 * The page's hero: eyebrow, the one `<h1>` on the page, subheadline, primary
 * (Launch App) and secondary (whitepaper) CTAs, and a row of quick facts.
 * Sits directly inside `<main>`, above the `Section`-wrapped content, so it
 * is not itself a `Section` — it owns the page's single top-level heading.
 */
export function Hero({ locale }: HeroProps) {
  const t = getDictionary(locale);
  const facts = Object.values(t.hero.facts);

  return (
    <div className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6 sm:py-28">
      <p className="font-display text-sm font-semibold uppercase tracking-wide text-ice/70">{t.hero.eyebrow}</p>
      <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-frost sm:text-5xl">{t.hero.headline}</h1>
      <p className="mx-auto mt-5 max-w-2xl text-lg text-ice/80">{t.hero.subheadline}</p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <a
          href={APP_URL}
          data-testid="launch-app"
          className="rounded-full bg-frost px-6 py-3 font-display text-base font-bold text-glacier-ink transition-opacity hover:opacity-85"
        >
          {t.hero.ctaPrimary}
        </a>
        <a
          href={WHITEPAPER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full border border-white/15 px-6 py-3 font-display text-base font-semibold text-ice transition-colors hover:border-white/30 hover:text-frost"
        >
          {t.hero.ctaSecondary}
        </a>
      </div>

      <ul className="mx-auto mt-10 flex max-w-3xl flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-ice/60">
        {facts.map((fact) => (
          <li key={fact} className="whitespace-nowrap">
            {fact}
          </li>
        ))}
      </ul>
    </div>
  );
}
