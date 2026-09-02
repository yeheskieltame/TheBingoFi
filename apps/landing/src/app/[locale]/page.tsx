import { notFound } from "next/navigation";
import { isLocale } from "@thebingofi/i18n/locale";

import { Hero } from "@/components/Hero";
import { HowToPlay } from "@/components/HowToPlay";
import { Marquee } from "@/components/Marquee";
import { Modes } from "@/components/Modes";
import { OnChain } from "@/components/OnChain";
import { Skills } from "@/components/Skills";
import { Social } from "@/components/Social";
import { getDictionary } from "@/i18n";
import type { LocaleParams } from "@/lib/routeTypes";

/**
 * The one marketing page. Every section is a real component now (Tasks 4
 * and 5). The section `id`s and the single `<h1>` (owned by `Hero`) are the
 * contract the header nav anchors and the Playwright suite rely on, so they
 * stay stable across both tasks.
 */
export default async function LandingPage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <main id="content" className="flex-1">
      <Hero locale={locale} />
      <Marquee words={getDictionary(locale).marquee.words} />
      <HowToPlay locale={locale} />
      <Modes locale={locale} />
      <Skills locale={locale} />
      <Social locale={locale} />
      <OnChain locale={locale} />
    </main>
  );
}
