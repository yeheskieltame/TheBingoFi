import { SKILL_EFFECT_TYPES, skillsVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import { SkillArt } from "@thebingofi/ui";

import { SkillCarousel } from "@/components/motion/SkillCarousel";
import { Section } from "@/components/Section";
import { getDictionary } from "@/i18n";

/** Card art size on the deck's face. */
const ART_SIZE = 96;

export interface SkillsProps {
  readonly locale: Locale;
}

/**
 * The five Skill NFTs, one card per `effectType` (CLAUDE.md's Skill System
 * section), dealt onto a perspective deck. Names stay Latin in both locales —
 * they come straight out of `skillsVocabulary`, never re-declared here.
 *
 * This component stays a Server Component: it resolves every string and even
 * renders the artwork, handing `SkillCarousel` finished nodes. The island's
 * only job is deciding which card is in front.
 */
export function Skills({ locale }: SkillsProps) {
  const t = getDictionary(locale);
  const skills = skillsVocabulary[locale];

  const cards = SKILL_EFFECT_TYPES.map((effectType) => ({
    key: effectType,
    name: skills[effectType].name,
    effect: skills[effectType].effect,
    counterLabel: t.skills.counterLabel,
    counter: skills[effectType].counter,
    chargeNote: t.skills.chargeNote,
    art: <SkillArt effectType={effectType} size={ART_SIZE} />,
  }));

  return (
    <Section id="skills" title={t.skills.title} subtitle={t.skills.subtitle}>
      <SkillCarousel cards={cards} labels={t.skills.carousel} />
      <p className="mx-auto mt-10 max-w-2xl text-center text-sm text-ice/80">{t.skills.loadoutNote}</p>
    </Section>
  );
}
