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

**Production**: Vercel project `landing`, domains `thebingofi.xyz` (primary) and `www.thebingofi.xyz` (308 redirect to the apex), the env values above. Full cutover runbook: [DEPLOYMENT.md](../../DEPLOYMENT.md).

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
row ordering and address truncation, locale-path helpers, the locale-routing decision behind `proxy.ts`, and
the motion modules' pure arithmetic — the demo board's rules and pacing, the hero stage's scroll→turn mapping
and completed-line bar geometry, and the skill deck's poses (`src/lib`). 41 tests, no browser required.

## End-to-end tests

The Playwright smoke suite runs against the production build (the proxy and redirects need a real
server, not `next dev`). Build first, then run the suite:

```bash
pnpm --filter @thebingofi/landing build
pnpm --filter @thebingofi/landing test:e2e
```

27 tests, chromium-only, and not part of `pnpm test` — it needs a build and a browser, so it runs as its
own `landing-e2e` job in CI. 23 of them are the contract suite (locale routing and the cookie, canonical /
hreflang / OG, the single `<h1>`, the section `id`s, the `launch-app` CTA, the mode and community link
counts, the four explorer links, the redirects, 404); the remaining four are the `hero stage` block, which
asserts the pinned frame never lets the prompt row fall under the copy strip (`.stage-prompt`'s bottom edge
stays at or above `.stage-strip`'s top) at 1280×720 and 390×844 on both locales — the one property the
hero's self-measuring grid exists to guarantee, and the one a stray change to the strip would break.

`playwright.config.ts` loads `apps/landing/.env` if it exists, so the suite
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
                              LocaleSwitcher, Marquee (pure-CSS, not an island), Section (shared section
                              shell)
  i18n/
    en.ts, ko.ts             the two dictionaries (see below)
    index.ts                 getDictionary(locale), the LandingDictionary type
    dictionary.test.ts       key-parity + leftover-Latin guards
  lib/                       pure, relative-import-only, `node --test`-runnable
    contracts.ts              on-chain contract rows (from @thebingofi/chain) + shortAddress()
    contracts.test.ts         row ordering and address truncation
    links.ts, routeTypes.ts, env.ts, seo.ts
    links.test.ts              locale-path helpers
    localeRouting.ts           the locale-routing decision behind proxy.ts
    localeRouting.test.ts      locale-routing decision coverage
    demoBoard.ts               the demo match's rules (12 lines, seeded board + call order, DEMO_SEED)
    demoBoard.test.ts          rules, the 16-marked-cells floor, and the pinned pacing schedule
    stageGeometry.ts           scroll progress -> turn, completed-line bar geometry, template filling
    stageGeometry.test.ts      mapping, monotonicity, rows/columns/both diagonals
    carousel.ts                the skill deck's poses, ring wrap-around, counter wording
    carousel.test.ts           poses, wrap-around, mirroring, the opacity contrast floor
  components/motion/           the "use client" motion islands (see Motion below)
e2e/
  landing.spec.ts             Playwright smoke suite (see above)
```

## Motion

### The islands

Every animated thing on the page is one `"use client"` leaf under `src/components/motion/`. There are
eight files:

| File | What it does |
| --- | --- |
| `HeroStage.tsx` | The signature: the visitor plays a scripted match by scrolling. Owns the turn number and everything derived from it — daubed cells, completed-line bars, lit letters, the call ticker, the win burst and the Replay button — and renders the hero's marketing copy as `children`. |
| `StackedLetters.tsx` | The giant extruded B-I-N-G-O sign the stage lights, one letter per completed line. Four stacked copies per glyph make the depth; `letter-pop` fires only on the letter that lit on *this* render. |
| `SkillCarousel.tsx` | The five Skill NFTs as a deck on a 1000 px perspective stage. Prev/Next buttons, arrow keys and swipe; no autoplay and no card flip (see Amendments in the phase plan). Poses come from `src/lib/carousel.ts`. |
| `TiltCard.tsx` | A card that leans toward the pointer — max 10°, sprung `{ stiffness: 120, damping: 20 }`, mouse only. Used by the mode and community cards and by the deck's active card. |
| `StepBoard.tsx` | The how-to-play board: one small 5×5 grid looping draft → call → win, driven by the same `DemoScript` the hero plays, so the win frame shows the demo's five real lines. |
| `Snowfield.tsx` | The ambient snow. One `<canvas>`, ~60 flakes at 1440 px (one per 24 px of width, capped at 120), resize coalesced onto a single `requestAnimationFrame`. |
| `Reveal.tsx` | The page's one scroll animation: a section fades and rises once as it arrives. Wraps each `Section`'s whole block, heading included, so it moves as one object. |
| `useHydrated.ts` | The shared "are we hydrated yet" flag, via `useSyncExternalStore` with a server snapshot — `window` is never read during render, and the usual `useEffect(() => setMounted(true))` (which `react-hooks/set-state-in-effect` rejects) is not needed. |

The glossary `Marquee` is deliberately **not** an island: its scroll is pure CSS, so the band costs no
client JavaScript at all.

### The server/island boundary

The page stays a Server Component tree — content, metadata, and locale never move to the client. An island
receives fully-resolved strings and data **as props** from its server parent and imports nothing from
`@thebingofi/i18n`'s root: no locale store, no `getDictionary`. Adding motion therefore cannot pull a
dictionary into the bundle, and it cannot change what a crawler sees. `HeroStage` takes the boundary
furthest: the `<h1>`, both CTAs and the fact row are server-rendered `children`, so they exist in the HTML
with or without hydration.

The vocabulary is shared, not per-island. Design tokens, the keyframes (`daub-pop`, `letter-pop`,
`marquee-scroll`, `lantern-burst`) and the `.glass` / `.grain` / `.stack-letter` / `.marquee-track` /
`.stage-*` / `.deck-*` / `.step-*` classes live once in `src/app/globals.css`. All the arithmetic lives in
`src/lib/` as pure modules with `node --test` coverage, so an island is left with nothing but rendering.

### Reduced motion

One `@media (prefers-reduced-motion: reduce)` block at the bottom of `globals.css` neutralises everything:
a catch-all rule takes every animation and transition to 0.01 ms, the marquee's `animation-name` becomes
`none`, and `.grain` is `display: none`. On top of that the islands check `useReducedMotion()` themselves:
`Snowfield` never mounts (there is **no** `<canvas>` in the DOM at all, so no per-frame work), `StepBoard`
holds its win frame instead of looping, `TiltCard` ignores the pointer, and `HeroStage` drops the scroll
binding entirely — the wrapper collapses to `h-auto` and the stage shows its **final frame**: five completed
lines, B-I-N-G-O lit, the Replay button replaced by `stage.reducedMotionNote` ("Animation is off — this is
the finished board…"). Nothing is hidden and nothing is left at `opacity: 0`.

With JavaScript disabled the islands render their static first frame instead (turn 0 for the hero), which
is also what the SSR HTML contains.

### Tuning `DEMO_SEED`

`src/lib/demoBoard.ts` exports `DEMO_SEED`, the one number that decides how the hero's match plays. It is
chosen for **pacing**, not speed:

- five lines that complete on five *distinct* calls, so exactly one B-I-N-G-O letter lights per turn;
- the first line no later than call **8**, so the sign starts responding early rather than staying dark for
  most of the scroll;
- the win no later than call **19** — the fastest a 5×5 board admits is 16 (see the 16-marked-cells floor
  test), but the fastest seeds daub in silence for a dozen turns and then flash all five letters at once.

`438411` satisfies all three: its lines complete on calls **6, 11, 13, 16 and 18**. To scan for another,
write a throwaway script (do not ship it) over the module's own exports — `buildDemoScript(seed)`,
`markedAfter(script, n)` and `completedLines(marked)` are all pure, so walking `n = 1…25` for each seed and
recording the call at which the completed-line count first reaches 1, 2, 3, 4 and 5 is a few lines. Score
each schedule against evenly spread letter turns and reject any that wins later than 19 or lights two
letters on one turn.

`demoBoard.test.ts` **pins** the schedule (`deepEqual(lineCompletionCalls(script), [6, 11, 13, 16, 18])`
plus `callsToWin === 18`), so a change of seed — or of the shuffle it feeds — cannot quietly re-pace the
hero. Change the seed and that test tells you exactly what the new pacing is.

### Bundle

Measured the same way each time: `next build`, then load the prerendered `/en` HTML and gzip every unique
`/_next/static/chunks/*.js` script it requests —

```bash
node -e 'const fs=require("fs"),zlib=require("zlib"),path=require("path");const html=fs.readFileSync("apps/landing/.next/server/app/en.html","utf8");const srcs=[...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map(m=>m[1]);const uniq=[...new Set(srcs)];let total=0;for(const s of uniq){total+=zlib.gzipSync(fs.readFileSync(path.join("apps/landing/.next",s.replace("/_next/","")))).length;}console.log(uniq.length,"scripts",(total/1024).toFixed(1),"kB gz")'
```

| Tree | `/en` page scripts, gzip |
| --- | --- |
| `main` before Phase 6 | 9 scripts, 190.1 kB |
| after Phase 6 | 10 scripts, 238.3 kB |
| delta | **+48.2 kB gz** |

That is `motion` (v12 — `useScroll`/`useTransform`/`useSpring`/`useMotionValue`/`useReducedMotion`) plus all
eight islands and Turbopack's extra runtime chunk, inside the phase plan's "≤ ~60 kB gz" budget. Both locale
pages stay `●` (SSG).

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
