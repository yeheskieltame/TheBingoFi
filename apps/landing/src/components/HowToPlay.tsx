import type { Locale } from "@thebingofi/i18n/locale";

import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";

export interface HowToPlayProps {
  readonly locale: Locale;
}

/** The three-step draft → call → win loop, as a numbered list. */
export function HowToPlay({ locale }: HowToPlayProps) {
  const t = getDictionary(locale);

  return (
    <Section id="how-to-play" title={t.howToPlay.title}>
      <ol className="grid gap-8 sm:grid-cols-3">
        {t.howToPlay.steps.map((step, index) => (
          <li key={step.title} className="flex flex-col gap-3">
            <span className="flex size-9 items-center justify-center rounded-full bg-glacier-deep font-display text-sm font-bold text-frost">
              {index + 1}
            </span>
            <h3 className="font-display text-lg font-bold text-frost">{step.title}</h3>
            <p className="text-ice/70">{step.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
