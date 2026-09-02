import { SKILL_EFFECT_TYPES, skillsVocabulary } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";
import { SkillArt } from "@thebingofi/ui";

import { EditorialSection } from "@/components/EditorialSection";
import { getDictionary } from "@/i18n";

/** Rendered size of the square skill artwork, in CSS pixels. */
const ART_SIZE = 64;

export interface SkillsProps {
  readonly locale: Locale;
}

/**
 * The five Skill NFTs, one hairline-separated row per on-chain `effectType`
 * (CLAUDE.md's Skill System section) — the page's catalogue, and the only
 * place the five names are printed in full.
 *
 * Names stay Latin in both locales: they come straight out of
 * `skillsVocabulary`, never re-declared here.
 */
export function Skills({ locale }: SkillsProps) {
  const t = getDictionary(locale);
  const skills = skillsVocabulary[locale];

  return (
    <EditorialSection id="skills" label={t.nav.skills} title={t.skills.title}>
      <p className="max-w-2xl text-base font-light leading-[1.7] text-white/85 md:text-lg">{t.skills.subtitle}</p>

      <ul className="mt-12 border-t border-white/10">
        {SKILL_EFFECT_TYPES.map((effectType) => (
          <li
            key={effectType}
            className="grid items-center gap-6 border-b border-white/10 py-6 md:grid-cols-[64px_160px_1fr_auto]"
          >
            {/* See Modes.tsx's own note: toned down rather than fully
                desaturated, so the icon still reads against the dark ground. */}
            <SkillArt
              effectType={effectType}
              size={ART_SIZE}
              className="opacity-70 grayscale-[0.4] transition duration-500 hover:opacity-100 hover:grayscale-0"
            />
            <h3 className="text-lg font-medium">{skills[effectType].name}</h3>
            <div className="flex flex-col gap-1 text-sm font-light text-white/75">
              <p>{skills[effectType].effect}</p>
              <p>{`${t.skills.counterLabel}: ${skills[effectType].counter}`}</p>
            </div>
            <span className="microlabel justify-self-start whitespace-nowrap border border-white/20 px-3 py-1 text-[10px] uppercase tracking-[0.15em] text-white/70">
              {t.skills.chargeNote}
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-10 max-w-lg text-xs text-white/75">{t.skills.loadoutNote}</p>
    </EditorialSection>
  );
}
