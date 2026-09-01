import { SKILL_EFFECT_TYPES, skillsVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import { SkillArt } from "@thebingofi/ui";

import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";

export interface SkillsProps {
  readonly locale: Locale;
}

/**
 * The five Skill NFTs, one card per `effectType` (CLAUDE.md's Skill System
 * section). Names stay Latin in both locales — they come straight out of
 * `skillsVocabulary`, never re-declared here.
 */
export function Skills({ locale }: SkillsProps) {
  const t = getDictionary(locale);
  const skills = skillsVocabulary[locale];

  return (
    <Section id="skills" title={t.skills.title} subtitle={t.skills.subtitle}>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
        {SKILL_EFFECT_TYPES.map((effectType) => (
          <div
            key={effectType}
            className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-night-soft/60 p-4 text-center"
          >
            <SkillArt effectType={effectType} size={72} />
            <h3 className="font-display text-base font-bold text-frost">{skills[effectType].name}</h3>
            <p className="text-sm text-ice/70">{skills[effectType].effect}</p>
            <p className="text-sm text-ice/70">
              <span className="font-semibold text-ice">{t.skills.counterLabel}:</span> {skills[effectType].counter}
            </p>
            <p className="text-xs text-ice/50">{t.skills.chargeNote}</p>
          </div>
        ))}
      </div>
      <p className="mt-6 max-w-2xl text-sm text-ice/60">{t.skills.loadoutNote}</p>
    </Section>
  );
}
