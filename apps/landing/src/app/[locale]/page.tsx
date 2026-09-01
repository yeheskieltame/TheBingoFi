import { notFound } from "next/navigation";
import { isLocale } from "@thebingofi/i18n/locale";

import { Hero } from "@/components/Hero";
import { HowToPlay } from "@/components/HowToPlay";
import { Modes } from "@/components/Modes";
import { getDictionary } from "@/i18n";
import type { LocaleParams } from "@/lib/routeTypes";

/**
 * The one marketing page. Hero, how-to-play, and modes are real components
 * (Task 4); skills, social, and on-chain stay heading-only placeholders —
 * Task 5 replaces their bodies. The section `id`s and the single `<h1>`
 * (owned by `Hero`) are the contract the header nav anchors and the
 * Playwright suite rely on, so they stay stable across both tasks.
 */
export default async function LandingPage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <main id="content" className="flex-1">
      <Hero locale={locale} />
      <HowToPlay locale={locale} />
      <Modes locale={locale} />
      <section id="skills" aria-labelledby="skills-title">
        <h2 id="skills-title">{t.skills.title}</h2>
      </section>
      <section id="social" aria-labelledby="social-title">
        <h2 id="social-title">{t.social.title}</h2>
      </section>
      <section id="onchain" aria-labelledby="onchain-title">
        <h2 id="onchain-title">{t.onchain.title}</h2>
      </section>
    </main>
  );
}
