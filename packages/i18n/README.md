# @thebingofi/i18n

Locale primitives shared by the landing site and the game app.

- `LOCALES`, `Locale`, `DEFAULT_LOCALE`, `isLocale` — the supported UI languages (`en`, `ko`; English is the default and the SSR snapshot).
- `negotiateLocale(acceptLanguage)` — RFC 9110 Accept-Language negotiation (q-values, region subtags ignored).
- `getLocale` / `setLocale` / `subscribeLocale` — client preference store (localStorage, syncs `<html lang>`).
- `@thebingofi/i18n/react` → `useLocale()` — `useSyncExternalStore` hook; server snapshot is `DEFAULT_LOCALE`.
- `@thebingofi/i18n/locale` → locale primitives without the browser store — for proxies and server code.
- `pickText(text, locale)` / `LocalizedText` — one string per locale, for copy that travels as data.
- `Translated<T>` — re-types every string leaf of `T` as `string`; a locale dictionary's shape derived from
  the base locale.
- `assertKeyParity(base, other)` — test helper: same keys, same nesting, string leaves in the same places.
- `skillsVocabulary` / `skillEffectNames` / `modesVocabulary` / `brandVocabulary` — copy shared by more than
  one surface (the five skills, the four mode cards, the product name and tagline). Skill names and the
  product name stay Latin in every locale; everything else is translated.

Full dictionaries live in each app (`apps/*/src/i18n`) and compose the vocabulary above rather than
re-declaring it.
