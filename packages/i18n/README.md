# @thebingofi/i18n

Locale primitives shared by the landing site and the game app.

- `LOCALES`, `Locale`, `DEFAULT_LOCALE`, `isLocale` — the supported UI languages.
- `negotiateLocale(acceptLanguage)` — RFC 9110 Accept-Language negotiation (q-values, region subtags ignored).
- `getLocale` / `setLocale` / `subscribeLocale` — client preference store (localStorage, syncs `<html lang>`).
- `@thebingofi/i18n/react` → `useLocale()` — `useSyncExternalStore` hook; server snapshot is `DEFAULT_LOCALE`.

Dictionaries live in each app (`apps/*/src/i18n`); shared vocabulary arrives in Phase 2.
