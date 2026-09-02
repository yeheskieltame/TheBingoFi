import type { Locale } from "@thebingofi/i18n/locale";

import { ScrollVideoHero } from "@/components/motion/ScrollVideoHero";
import { getDictionary } from "@/i18n";

export interface HeroProps {
  readonly locale: Locale;
}

/**
 * The hero's server shell. It exists only to resolve the dictionary and hand
 * `ScrollVideoHero` finished strings, so the island stays a leaf that imports
 * nothing from `@thebingofi/i18n` and the copy never reaches the client bundle
 * as data.
 */
export function Hero({ locale }: HeroProps) {
  const t = getDictionary(locale);
  return <ScrollVideoHero headline={t.hero.headline} caption={t.hero.caption} beats={t.beats} />;
}
