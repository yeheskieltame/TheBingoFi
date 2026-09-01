# @thebingofi/landing

Marketing site for `thebingofi.xyz` — Next.js 16, path-based `en`/`ko`, Server Components throughout (no
client-side locale store; locale comes from the URL). Content: hero, how to play, modes, skills, social &
live-ops, on-chain explainer, footer — all sourced from `CONCEPT.md`. Every call-to-action deep-links into
the game app (`apps/web`, `app.thebingofi.xyz`) via `NEXT_PUBLIC_APP_URL`; the site itself ships zero
gameplay.

> **Phase 7 in progress — "OBSIDIAN".** The page is being rebuilt as a light `#DADADA` editorial layout:
> a fixed `mix-blend-difference` bar with a clip-path curtain menu, and a 500vh pinned hero whose fullscreen
> video is scrubbed by scroll under a giant black wordmark. Task 1 shipped the chrome and the hero still;
> **Task 2 (this commit) makes it move** — the passive scroll listener, the rAF scrub loop, the four
> editorial beats travelling through the pin, and the WebCodecs frame bank with its fallback to native
> `currentTime` seeking. Task 3 restyles the five content sections and replaces the footer with a black
> closing section; Task 4 documents the finished page here. Until Task 3 those five sections render with
> their old Phase 6 class names, held on a temporary `bg-night` wrapper in `page.tsx` — but not their old
> styles: `.glass` was deleted from `globals.css` this task, so their card surfaces are gone, and
> `font-mono` lost its Geist Mono value when the font left the layout, so `OnChain.tsx`'s contract-address
> column falls back to Inter Tight. `src/lib/demoBoard.ts` and `motion/useHydrated.ts` are kept but
> unconsumed — Task 3's static board uses the first, and the scrub engine reads reduced motion through
> `motion/useReducedMotionFlag.ts` (a live `matchMedia` store) rather than a plain hydration flag.

## The hero's assets (temporary)

The film and the cut-out overlay are the OBSIDIAN reference's own assets, hotlinked from `src/lib/hero.ts`
while the design is reviewed; a Remotion-rendered brand asset replaces both afterwards. `next.config.ts`
rewrites `/hero/scrub.mp4` to the CDN URL: the `<video>` element loads the CDN URL directly (a media element
needs no CORS) and the frame bank `fetch`es the same-origin path, because a `fetch` does need CORS. That
CDN happens to send `Access-Control-Allow-Origin: *` today, so the bank's one retry against the CDN URL
also works — but the same-origin path is what it asks for first, and it is the only rung that survives the
host tightening its headers. The rewrite is a bridge for the hotlink and goes away with it.

**The film is downloaded once per visit.** The two readers want the same 11.7 MB from two different origins,
which no HTTP cache can share, so the `<video>` element is rendered `preload="metadata"` — enough for the
duration the scrub engine needs, and nothing else — and the frame bank's `fetch` of `/hero/scrub.mp4` is the
only full transfer. The element is promoted to `preload="auto"` (and seeked, since `preload="metadata"`
decodes no picture at all) exactly when no bank is coming: under reduced motion, on a browser without
`VideoDecoder`, if the page never reaches `load` inside the 45 s watchdog, or the moment a bank that was
building gives up. This departs from the OBSIDIAN reference, which specifies `preload="auto"`.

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
row ordering and address truncation, locale-path helpers, the locale-routing decision behind `proxy.ts`, the
demo board's rules and pacing, the skill deck's poses, and the hero's scrub arithmetic — progress, the
wordmark fade, the overlay fade, each beat's position, the smoothing factor, the frame lookup and the LRU
plan (`src/lib/scrub.ts`). 47 tests, no browser required.

## End-to-end tests

The Playwright smoke suite runs against the production build (the proxy and redirects need a real
server, not `next dev`). Build first, then run the suite:

```bash
pnpm --filter @thebingofi/landing build
pnpm --filter @thebingofi/landing test:e2e
```

30 tests, chromium-only, and not part of `pnpm test` — it needs a build and a browser, so it runs as its
own `landing-e2e` job in CI. 23 of them are the contract suite (locale routing and the cookie, canonical /
hreflang / OG, the single `<h1>`, the section `id`s, the `launch-app` CTA, the mode and community link
counts, the four explorer links, the redirects, 404) and are byte-identical across the redesign; the
remaining seven are the `scroll video hero` block — the hero section owns exactly five viewports of scroll
and loads the reference film; at scroll 0 the wordmark, the Launch App link and the locale pair are all on
screen with `documentElement.scrollWidth === innerWidth`, at 390×844 and 1440×900 on both locales;
scrubbing to the middle of the pin fades the wordmark out, brings the `Premise` beat up (visible,
interactive, and the only one exposed to assistive tech) and moves the film — reversibly, and frame for
frame: whichever layer owns the picture, going down the pin and back up returns the hero to the very frame
it started on; and under `prefers-reduced-motion` the film stays on frame 0 with no frame bank (and the
element promoted to `preload="auto"`) while the beats still travel.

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
  components/                SiteBar + Hero (server shells that resolve copy for the two islands),
                              HowToPlay, Modes, Skills, Social, OnChain, SiteFooter, LocaleSwitcher,
                              Section (shared section shell) — the last seven are Phase 6's, restyled in
                              Task 3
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
    hero.ts                    the hero film + overlay URLs, the /hero/scrub.mp4 proxy path, 500vh,
                               and the scrub engine's constants (LERP_TAU, SNAP, LRU_MAX, LEAD, WATCHDOG_MS)
    scrub.ts                   the scroll-scrub arithmetic, DOM-free (reference §5b-§5c)
    scrub.test.ts              progress, the two fades, beat positions, smoothing, frame lookup, LRU plan
    carousel.ts                the skill deck's poses, ring wrap-around, counter wording
    carousel.test.ts           poses, wrap-around, mirroring, the opacity contrast floor
  components/motion/           the "use client" motion islands (see Motion below)
e2e/
  landing.spec.ts             Playwright smoke suite (see above)
```

## Motion

### The islands

Every interactive thing on the page is one `"use client"` leaf under `src/components/motion/`. Phase 7 cut
the count from eight to five, and `motion` (the animation library) is no longer a dependency of this app at
all — the OBSIDIAN hero is hand-written plain TypeScript, and the curtain is CSS transitions:

| File | What it does |
| --- | --- |
| `Navbar.tsx` | The chrome: the fixed `mix-blend-difference` bar (wordmark, `SEASON 01 / MMXXVI`, `FREE TO PLAY / NOTHING TO WAGER`, the `EN`/`KO` pair, Launch App, the hamburger) and the fullscreen menu it opens as a `clip-path` curtain — five links on an 80–400 ms stagger, the bottom row at 450 ms, `cubic-bezier(0.76,0,0.24,1)` throughout. Locks `body` scroll while open; `Escape` closes and returns focus to the hamburger. The curtain is a **sibling** of the bar, never a child: `mix-blend-difference` would invert the black scrim with it. |
| `ScrollVideoHero.tsx` | The 500vh pinned hero: `<video>`, the frame bank's `<canvas>`, the cut-out overlay, the `<h1>` wordmark at `text-[17vw]`, the caption, and the four editorial beats. A passive `scroll` listener and one rAF loop write `opacity`/`transform`/`pointer-events` straight to refs — **zero React state, zero re-renders per frame** — using the pure functions in `src/lib/scrub.ts`. Playback time chases the scroll target exponentially (`LERP_TAU = 10`, snapping within `SNAP`). Each beat is `aria-hidden` unless it is inside the frame. It also owns the element's `preload`: `metadata` while a bank may still arrive, `auto` plus a seek once none can (above). |
| `frameBank.ts` | The WebCodecs scrub engine: fetch the MP4 same-origin, demux with MP4Box (a lazy `<script>` from jsdelivr, never an npm dependency), decode every sample with `VideoDecoder` under a `LEAD = 20` backpressure window that counts *stored* frames (so no more than 20 undisposed `VideoFrame`s exist at once), store each frame as a WebP blob **at the canvas's own 1280×720** — the picture is never kept larger than it is painted — and blit `ImageBitmap`s from a 28-entry LRU onto the canvas. Every failure — no WebCodecs, no bytes, a decoder that refuses twice (hardware, then `prefer-software`), a short decode, or a 45 s watchdog — reverts to the `<video>` element's own seeking with one `console.warn`, and a reverted build stops at its next checkpoint rather than filling a bank nobody will paint. |
| `useReducedMotionFlag.ts` | `prefers-reduced-motion` as a live `useSyncExternalStore` subscription with a `false` server snapshot: never read during render, and a visitor who changes the setting mid-session gets the new behaviour without a reload. |
| `SkillCarousel.tsx` | Phase 6's skill deck, markup unchanged but rendering without `.glass`'s card surface (deleted this task); Task 3 replaces it with a static editorial list. |
| `TiltCard.tsx` | A plain wrapper now. Its pointer parallax was the last use of `motion`; the component survives only because `Modes`, `Social` and `SkillCarousel` still mount it, and Task 3 deletes all four together. |
| `useHydrated.ts` | The shared "are we hydrated yet" flag, via `useSyncExternalStore` with a server snapshot — `window` is never read during render, and the usual `useEffect(() => setMounted(true))` (which `react-hooks/set-state-in-effect` rejects) is not needed. |

### The server/island boundary

The page stays a Server Component tree — content, metadata, and locale never move to the client. An island
receives fully-resolved strings and data **as props** from its server parent and imports nothing from
`@thebingofi/i18n`'s root: no locale store, no `getDictionary`. `SiteBar.tsx` and `Hero.tsx` exist only to
be those parents. Interactivity therefore cannot pull a dictionary into the bundle, and it cannot change
what a crawler sees: the `<h1>`, the caption and all four beats are in the server HTML.

`src/app/globals.css` is now three things only — the Tailwind import, `--font-sans` (Inter Tight via
`next/font`, `--font-display` on `<html>`), and the reference's own document rules (`#DADADA` on
`html`/`body`, no scrollbar, `overflow-x: hidden`). Everything else is a Tailwind utility written on the
element that needs it. One temporary block survives: the skill deck's perspective CSS, deleted with the
deck in Task 3.

### Reduced motion

One `@media (prefers-reduced-motion: reduce)` block at the bottom of `globals.css` takes every animation and
transition on the page to 0.01 ms — the curtain, the hamburger and the canvas fade included, so the menu
snaps open instead of sweeping. The hero checks the query itself as well: the film is pinned to frame 0, the
rAF loop never starts, and no frame bank is built. The beats still travel with the scroll — they are the
page's content, and only the video is stilled.

With JavaScript disabled the page still renders completely: the bar (minus the menu), the wordmark, the
caption and every section are server HTML.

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
| after Phase 7 Task 1 | 10 scripts, 194.7 kB |

Removing `motion` gave back 43.6 kB gz. The remaining 4.6 kB over `main` is `SkillCarousel` plus Turbopack's
extra runtime chunk; the deck goes in Task 3, and Task 4 re-measures against the plan's "≤ 190.1 kB gz"
floor. Both locale pages stay `●` (SSG).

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
