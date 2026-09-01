import { notFound } from "next/navigation";
import { isLocale } from "@thebingofi/i18n/locale";

import { getDictionary } from "@/i18n";
import type { LocaleParams } from "@/lib/routeTypes";

/**
 * The one marketing page. For now each section is a heading placeholder —
 * Tasks 4 and 5 replace the bodies with real components. The section `id`s and
 * the single `<h1>` are the contract the nav anchors and the Playwright suite
 * rely on, so they are set here rather than invented later.
 */
export default async function LandingPage({ params }: LocaleParams) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <>
      <main id="content" className="flex-1">
        <section id="hero">
          <h1>{t.hero.headline}</h1>
          <p>{t.hero.subheadline}</p>
        </section>
        <section id="how-to-play">
          <h2>{t.howToPlay.title}</h2>
        </section>
        <section id="modes">
          <h2>{t.modes.title}</h2>
        </section>
        <section id="skills">
          <h2>{t.skills.title}</h2>
        </section>
        <section id="social">
          <h2>{t.social.title}</h2>
        </section>
        <section id="onchain">
          <h2>{t.onchain.title}</h2>
        </section>
      </main>
      <footer>
        <p>{t.footer.copyright.replace("{year}", String(new Date().getFullYear()))}</p>
      </footer>
    </>
  );
}
