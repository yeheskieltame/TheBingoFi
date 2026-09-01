import type { Locale } from "./locale.ts";

/**
 * One string in every supported language. Use it for copy that travels as
 * data (a catalog entry, an event payload, a quest definition) rather than
 * living in an app's dictionary - the sender ships both languages and the
 * renderer picks one with pickText.
 */
export type LocalizedText = Readonly<Record<Locale, string>>;

export function pickText(text: LocalizedText, locale: Locale): string {
  return text[locale];
}
