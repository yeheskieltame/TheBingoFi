import type { Locale, Translated } from "@thebingofi/i18n";

import { en } from "./en.ts";
import { ko } from "./ko.ts";

export type { Locale };

/**
 * The shape of one locale's copy. Exported (rather than kept private) so
 * components that look up a string by a dynamic key - e.g. SkillPanel indexing
 * `effectNames`/`selectPrompt` by a runtime `effectType` - can annotate their
 * local `t` with it.
 */
export type AppDictionary = Translated<typeof en>;

/** Back-compat alias: this type used to be a hand-written interface in strings.ts. */
export type LocaleStrings = AppDictionary;

export const dictionaries: Record<Locale, AppDictionary> = { en, ko };

/** Back-compat alias - `strings[locale]` is how every component reads its copy. */
export const strings = dictionaries;
