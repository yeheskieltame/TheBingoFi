import type { Locale } from "@thebingofi/i18n/locale";

import { HeroStage } from "@/components/motion/HeroStage";
import { getDictionary } from "@/i18n";
import { buildDemoScript, callsToWin, DEMO_SEED } from "@/lib/demoBoard";
import { APP_URL } from "@/lib/env";
import { WHITEPAPER_URL } from "@/lib/links";

/** The glossary words split between the two gutters of the stage. */
const WORDS_PER_GUTTER = 4;

export interface HeroProps {
  readonly locale: Locale;
}

/**
 * The page's hero. This component stays a Server Component and owns every
 * word on screen: it resolves the dictionary, builds the scripted demo match,
 * and hands both to `HeroStage`, the client island that plays the match as
 * the visitor scrolls.
 *
 * The eyebrow, the one `<h1>` on the page, the subheadline, both CTAs and the
 * fact row are passed through as `children`, so they are in the HTML whether
 * or not the island ever hydrates — the stage only pins them to the bottom of
 * its viewport.
 */
export function Hero({ locale }: HeroProps) {
  const t = getDictionary(locale);
  const facts = Object.values(t.hero.facts);
  const script = buildDemoScript(DEMO_SEED);

  return (
    <HeroStage
      script={script}
      winAt={callsToWin(script)}
      labels={{
        eyebrowScroll: t.stage.eyebrowScroll,
        tickerIdle: t.stage.tickerIdle,
        tickerCall: t.stage.tickerCall,
        boardLabel: t.stage.boardLabel,
        status: t.stage.status,
        bingo: t.stage.bingo,
        replay: t.stage.replay,
        reducedMotionNote: t.stage.reducedMotionNote,
      }}
      sideWordsLeft={t.stage.sideWords.slice(0, WORDS_PER_GUTTER)}
      sideWordsRight={t.stage.sideWords.slice(WORDS_PER_GUTTER)}
    >
      <p className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-ice/70 sm:text-xs">
        {t.hero.eyebrow}
      </p>
      <h1 className="mt-1.5 font-display text-2xl font-bold leading-tight tracking-tight text-frost sm:mt-2 sm:text-3xl md:text-4xl">
        {t.hero.headline}
      </h1>
      <p className="stage-strip-detail mx-auto mt-2 max-w-2xl text-base text-ice/80">{t.hero.subheadline}</p>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:mt-4 sm:gap-3">
        <a
          href={APP_URL}
          data-testid="launch-app"
          className="rounded-full bg-frost px-5 py-2.5 font-display text-sm font-bold text-glacier-ink transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost focus-visible:ring-offset-2 focus-visible:ring-offset-night sm:px-6 sm:py-3 sm:text-base"
        >
          {t.hero.ctaPrimary}
        </a>
        <a
          href={WHITEPAPER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full border border-white/15 px-5 py-2.5 font-display text-sm font-semibold text-ice transition-colors hover:border-white/30 hover:text-frost focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frost focus-visible:ring-offset-2 focus-visible:ring-offset-night sm:px-6 sm:py-3 sm:text-base"
        >
          {t.hero.ctaSecondary}
        </a>
      </div>

      <ul className="stage-strip-detail mx-auto mt-3 flex max-w-3xl flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-ice/70 sm:mt-4 sm:gap-x-5 sm:text-sm">
        {facts.map((fact) => (
          <li key={fact} className="whitespace-nowrap">
            {fact}
          </li>
        ))}
      </ul>
    </HeroStage>
  );
}
