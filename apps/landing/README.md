# @thebingofi/landing

Marketing site for `thebingofi.xyz` — Next.js 16, path-based `en`/`ko`, Server Components throughout (no
client-side locale store; locale comes from the URL). Content: hero, how to play, modes, skills, social &
live-ops, on-chain explainer, footer — all sourced from `CONCEPT.md`. Every call-to-action deep-links into
the game app (`apps/web`, `app.thebingofi.xyz`) via `NEXT_PUBLIC_APP_URL`; the site itself ships zero
gameplay.

## Routes

| Path | Renders |
| --- | --- |
| `/en`, `/ko` | The landing page, statically generated per locale (`generateStaticParams`, `dynamicParams = false`). |
| `/en/opengraph-image`, `/ko/opengraph-image` | Per-locale OG image (`ImageResponse`). |
| `/robots.txt`, `/sitemap.xml` | Generated from `src/app/robots.ts` / `src/app/sitemap.ts`. |
| `/play`, `/daily`, `/quests`, `/market`, `/plaza`, `/profile/:path*` | 307 redirect to `${NEXT_PUBLIC_APP_URL}<same path>` (query string preserved) — these paths used to be the game app on this domain; see `next.config.ts`'s `redirects()`. |
| any other unprefixed path (e.g. `/`) | `src/proxy.ts` redirects to `/${locale}<path>`: locale = the `NEXT_LOCALE` cookie if valid, else negotiated from `Accept-Language`, else `en`. A prefixed request (`/ko/...`) passes straight through and (re)sets the cookie, so the next unprefixed visit skips negotiation. |

The proxy's matcher explicitly excludes `_next`, `api`, the redirect paths above, and any path with a file
extension — those are handled before the proxy runs (Next internals, or the `redirects()` above).

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | yes | Game app origin — Launch App target and the redirect destination above. Local: `http://localhost:3000`. Production: `https://app.thebingofi.xyz`. |
| `NEXT_PUBLIC_SITE_URL` | yes | This site's own absolute origin — canonical/hreflang/sitemap/OG URLs. Local: `http://localhost:3002`. Production: `https://thebingofi.xyz`. |

Both are validated in `next.config.ts`: a production build fails fast with a clear error if either is unset;
`next dev` falls back to the local values above and only warns. See `.env.example`.

**Production**: Vercel project `thebingofi-landing`, domains `thebingofi.xyz` (primary) and `www.thebingofi.xyz` (308 redirect to the apex), the env values above. Full cutover runbook: [DEPLOYMENT.md](../../DEPLOYMENT.md).

## Develop

```bash
pnpm --filter @thebingofi/landing dev      # :3002
```

## Build and start

```bash
NEXT_PUBLIC_APP_URL=https://app.thebingofi.xyz NEXT_PUBLIC_SITE_URL=https://thebingofi.xyz \
  pnpm --filter @thebingofi/landing build
pnpm --filter @thebingofi/landing start    # :3002
```

## Unit tests

```bash
pnpm --filter @thebingofi/landing test
```

`node --test` over `src/**/*.test.ts`: dictionary key parity and leftover-Latin guards (`src/i18n`), contract
row ordering, locale-path helpers, and the locale-routing decision behind `proxy.ts` (`src/lib`). 14 tests,
no browser required.

## End-to-end tests

The Playwright smoke suite runs against the production build (the proxy and redirects need a real
server, not `next dev`). Build first, then run the suite:

```bash
pnpm --filter @thebingofi/landing build
pnpm --filter @thebingofi/landing test:e2e
```

It is chromium-only and not part of `pnpm test` — it needs a build and a browser, so it runs as its
own `landing-e2e` job in CI. `playwright.config.ts` loads `apps/landing/.env` if it exists, so the suite
asserts against the same `NEXT_PUBLIC_*` origins the build used; variables already set in the environment
(CI) win over the file.

## Structure

```
src/
  app/
    [locale]/
      layout.tsx           html lang, generateStaticParams (en, ko), metadata
      page.tsx              the single landing page, composed from src/components
      not-found.tsx         bilingual static 404 (no client component needed for the locale param)
      opengraph-image.tsx   per-locale OG image
      [...rest]/
        page.tsx             catch-all for unknown sub-routes under a locale -> notFound()
    robots.ts, sitemap.ts   generated from NEXT_PUBLIC_SITE_URL
  proxy.ts                  Next 16 middleware — locale negotiation/redirect (see Routes above)
  components/                Hero, HowToPlay, Modes, Skills, Social, OnChain, SiteHeader, SiteFooter,
                              LocaleSwitcher, Section (shared section shell)
  i18n/
    en.ts, ko.ts             the two dictionaries (see below)
    index.ts                 getDictionary(locale), the LandingDictionary type
    dictionary.test.ts       key-parity + leftover-Latin guards
  lib/
    contracts.ts              on-chain contract rows, from @thebingofi/chain
    contracts.test.ts         contract row ordering
    links.ts, routeTypes.ts, env.ts, seo.ts
    links.test.ts              locale-path helpers
    localeRouting.ts           the locale-routing decision behind proxy.ts
    localeRouting.test.ts      locale-routing decision coverage
e2e/
  landing.spec.ts             Playwright smoke suite (see above)
```

## How copy is organised

`src/i18n/en.ts` is the base dictionary; its shape (`typeof en`, widened to `LandingDictionary` in
`index.ts`) is the contract `ko.ts` must satisfy — a key added to `en` is a type error in `ko` until it is
translated. `getDictionary(locale)` is the only way components read copy.

Copy shared with the game app — brand name, skill names, mode names, the "Launch App" button — is composed
from `@thebingofi/i18n`'s shared vocabulary rather than retyped here, so the two surfaces cannot drift.
Anything landing-specific (hero copy, section bodies, nav labels) lives directly in `en.ts`/`ko.ts`.

`ko.ts` exports `KO_INTENTIONALLY_LATIN: readonly string[]`, a list of dotted key paths whose Korean value
is legitimately identical to the English one (brand/skill names, numbers, template-only strings).
`dictionary.test.ts` asserts every `en === ko` leaf is on that list, and that the list has no stale entries
— so an untranslated string can't silently ship, and the allowlist can't drift from the dictionary either.

Korean copy policy (register, loanwords, what stays in Latin script) is spec'd once and shared across both
apps: see `engineering/specs/2026-08-31-monorepo-fe-split-design.md` §8.4.
