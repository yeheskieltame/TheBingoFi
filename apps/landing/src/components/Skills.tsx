import { SKILL_EFFECT_TYPES, skillsVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import { SKILL_ART } from "@thebingofi/ui";

import { EditorialSection } from "@/components/EditorialSection";
import { SkillsCarousel } from "@/components/motion/SkillsCarousel";
import { getDictionary } from "@/i18n";

export interface SkillsProps {
  readonly locale: Locale;
}

/**
 * The five Skill NFTs, one per on-chain `effectType` (CLAUDE.md's Skill System
 * section), as artwork on a bending row (`SkillsCarousel`): the centred skill's
 * name, effect and counter are printed under it — the page's catalogue, and the
 * only place the five names are printed in full.
 *
 * Names stay Latin in both locales: they come straight out of
 * `skillsVocabulary`, never re-declared here.
 */
export function Skills({ locale }: SkillsProps) {
  const t = getDictionary(locale);
  const skills = skillsVocabulary[locale];
  const slides = SKILL_EFFECT_TYPES.flatMap((effectType) => {
    const art = SKILL_ART[effectType];
    if (!art) return [];
    const { name, effect, counter } = skills[effectType];
    return [{ src: art.src, name, effect, counter }];
  });

  return (
    <EditorialSection
      id="skills"
      title={t.skills.title}
      centered
      className="z-20 min-h-[100svh] !bg-transparent pb-10 pt-16 md:pb-12 md:pt-[68px]"
    >
      <p className="mx-auto -mt-4 max-w-2xl text-center text-sm font-light leading-[1.7] text-black/65 md:-mt-6 md:text-[15px]">
        {t.skills.subtitle}
      </p>

      <div className="mt-6">
        <SkillsCarousel
          skills={slides}
          ariaLabel={t.nav.skills}
          counterLabel={t.skills.counterLabel}
          chargeNote={t.skills.chargeNote}
        />
      </div>

      <p className="mx-auto mt-6 max-w-lg text-center text-xs text-black/75">{t.skills.loadoutNote}</p>
    </EditorialSection>
  );
}
