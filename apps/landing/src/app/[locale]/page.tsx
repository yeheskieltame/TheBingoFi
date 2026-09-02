import { notFound } from "next/navigation";
import { isLocale } from "@thebingofi/i18n/locale";

import { ClosingSection } from "@/components/ClosingSection";
import { Hero } from "@/components/Hero";
import { HowToPlay } from "@/components/HowToPlay";
import { Modes } from "@/components/Modes";
import { OnChain } from "@/components/OnChain";
import { Skills } from "@/components/Skills";
import { Social } from "@/components/Social";
import type { LocaleParams } from "@/lib/routeTypes";

/**
 * The one marketing page: the pinned hero, the five editorial sections, and
 * the black closing manifesto that ends the page and carries the site's
 * footer. The section `id`s and the single `<h1>` (owned by `Hero`) are the
 * contract the curtain menu's anchors and the Playwright suite rely on.
 */
export default async function LandingPage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <>
      <main id="content">
        <Hero locale={locale} />
        <HowToPlay locale={locale} />
        <Modes locale={locale} />
        <Skills locale={locale} />
        <Social locale={locale} />
        <OnChain locale={locale} />
      </main>
      <ClosingSection locale={locale} />
    </>
  );
}
