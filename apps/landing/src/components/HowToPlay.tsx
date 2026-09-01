import type { Locale } from "@thebingofi/i18n/locale";

import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";

export interface HowToPlayProps {
  readonly locale: Locale;
}

/**
 * The three-step draft → call → win loop.
 *
 * Phase 6's looping demo board beside the list has been removed with the rest
 * of the old motion vocabulary; Task 3 puts a static, server-rendered board
 * back here, drawn from the same `buildDemoScript(DEMO_SEED)` match and in the
 * new editorial grammar. The list has always carried every word, so nothing
 * the visitor reads is missing in the meantime.
 */
export function HowToPlay({ locale }: HowToPlayProps) {
  const t = getDictionary(locale);

  return (
    <Section id="how-to-play" title={t.howToPlay.title}>
      <ol className="flex max-w-2xl flex-col gap-8">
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
    </Section>
  );
}
