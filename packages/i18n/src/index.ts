export { DEFAULT_LOCALE, isLocale, LOCALES, negotiateLocale, type Locale } from "./locale.ts";
export { getLocale, LOCALE_STORAGE_KEY, setLocale, subscribeLocale } from "./store.ts";
export { pickText, type LocalizedText } from "./text.ts";
export { assertKeyParity } from "./parity.ts";
export type { Translated } from "./translated.ts";
export { brandVocabulary, type BrandCopy } from "./vocabulary/brand.ts";
export { MODE_KEYS, modesVocabulary, type ModeCopy, type ModeKey, type ModeVocabulary } from "./vocabulary/modes.ts";
export {
  SKILL_EFFECT_TYPES,
  skillEffectNames,
  skillsVocabulary,
  type SkillCopy,
  type SkillEffectType,
  type SkillVocabulary,
} from "./vocabulary/skills.ts";
