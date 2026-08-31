import type { Locale } from "@thebingofi/i18n";

import { en } from "./en.ts";
import { ko } from "./ko.ts";

export type { Locale };

/**
 * Widens en's `as const` literal types back to plain, mutable `string`s: ko
 * has to match English's SHAPE, not its words. Keeping the shape derived from
 * the English object (instead of a hand-written interface) means a new key is
 * a compile error in ko.ts the moment it lands in en.ts - no second place to
 * remember to update.
 */
type Translated<T> = { -readonly [K in keyof T]: T[K] extends string ? string : Translated<T[K]> };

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

export type Strings = typeof dictionaries;

export { en } from "./en.ts";
export { ko, KO_INTENTIONALLY_LATIN } from "./ko.ts";
