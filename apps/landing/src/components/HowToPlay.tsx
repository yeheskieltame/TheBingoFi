import type { Locale } from "@thebingofi/i18n/locale";

import { StepBoard } from "@/components/motion/StepBoard";
import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";
import { buildDemoScript, callsToWin, DEMO_SEED } from "@/lib/demoBoard";

export interface HowToPlayProps {
  readonly locale: Locale;
}

/**
 * The three-step draft → call → win loop: a numbered list beside one small
 * board that plays the same three steps on a loop. The board is the
 * illustration and is `aria-hidden`; the list carries every word, and the
 * board's pips repeat the list's numbers so the two read as one figure.
 *
 * It deals the same demo board the hero does — one board runs through the
 * whole page rather than a second, unrelated set of numbers — and finishes on
 * the same winning frame, five completed lines and all.
 */
export function HowToPlay({ locale }: HowToPlayProps) {
  const t = getDictionary(locale);
  const script = buildDemoScript(DEMO_SEED);

  return (
    <Section id="how-to-play" title={t.howToPlay.title}>
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
        <ol className="flex flex-col gap-8">
          {t.howToPlay.steps.map((step, index) => (
            <li key={step.title} className="flex gap-4">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-glacier-deep font-display text-sm font-bold text-frost ring-1 ring-inset ring-white/15">
                {index + 1}
              </span>
              <div className="flex flex-col gap-1.5">
                <h3 className="font-display text-lg font-bold text-frost">{step.title}</h3>
                <p className="text-ice/80">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        {/* ~320px of board at every width: `max-w-sm` less the panel padding
            on a phone, the fixed track on a wide screen. Centred either way. */}
        <div className="glass mx-auto w-full max-w-sm p-6 lg:w-[23rem]">
          <StepBoard script={script} winAt={callsToWin(script)} />
        </div>
      </div>
    </Section>
  );
}
