import { notFound } from "next/navigation";
import { isLocale } from "@thebingofi/i18n/locale";

import { Hero } from "@/components/Hero";
import { HowToPlay } from "@/components/HowToPlay";
import { Modes } from "@/components/Modes";
import { OnChain } from "@/components/OnChain";
import { Skills } from "@/components/Skills";
import { Social } from "@/components/Social";
import type { LocaleParams } from "@/lib/routeTypes";

/**
 * The one marketing page: the pinned hero, then the five content sections.
 * The section `id`s and the single `<h1>` (owned by `Hero`) are the contract
 * the curtain menu's anchors and the Playwright suite rely on.
 */
export default async function LandingPage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <main id="content">
      <Hero locale={locale} />
      {/*
       * Temporary. The five sections below are still Phase 6's white-on-dark
       * components; Task 3 rewrites them as light editorial sections on the
       * page's own `#DADADA` ground and this wrapper goes with it. Without it
       * they would print white type on light grey for one commit.
       */}
      <div className="bg-night">
        <HowToPlay locale={locale} />
        <Modes locale={locale} />
        <Skills locale={locale} />
        <Social locale={locale} />
        <OnChain locale={locale} />
      </div>
    </main>
  );
}
