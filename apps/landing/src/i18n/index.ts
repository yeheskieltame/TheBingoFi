import type { Translated } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";

import { en } from "./en.ts";
import { ko } from "./ko.ts";

/**
 * The shape of one locale's copy: en's key structure with every string leaf
 * widened back to `string`. Exported so server components can annotate the
 * dictionary they render from, and so ko.ts is checked against en.ts at
 * compile time - a key added to en is an error in ko until it is translated.
 */
export type LandingDictionary = Translated<typeof en>;

const dictionaries: Readonly<Record<Locale, LandingDictionary>> = {
  // `Translated` strips `readonly`, and a readonly tuple is not assignable to a
  // mutable one - so en's `as const` `howToPlay.steps` needs that one modifier
  // dropped. The assertion changes nothing else: en is the type this is derived
  // from, and no caller mutates a dictionary.
  en: en as LandingDictionary,
  ko,
};

export function getDictionary(locale: Locale): LandingDictionary {
  return dictionaries[locale];
}
