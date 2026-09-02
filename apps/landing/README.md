# @thebingofi/landing

Marketing site for `thebingofi.xyz` — Next.js 16, path-based `en`/`ko`, Server Components throughout (no
client-side locale store; locale comes from the URL). Content: hero, how to play, modes, skills, social &
live-ops, on-chain explainer, closing manifesto — all sourced from `CONCEPT.md`. Every call-to-action deep-links into
the game app (`apps/web`, `app.thebingofi.xyz`) via `NEXT_PUBLIC_APP_URL`; the site itself ships zero
gameplay.

## The page, top to bottom

The design is **OBSIDIAN** (Phase 7): one flat `#DADADA` ground, one typeface, hairlines, and black. No
gradients, no glass, no grain, no cards with shadows. In order:

| Band                  | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The bar**           | Fixed, `mix-blend-difference`, so its white text inverts against whatever scrolls under it. Wordmark and `©`, `SEASON 01 / MMXXVI`, `FREE TO PLAY / NOTHING TO WAGER`, the `EN`/`KO` pair, `LAUNCH APP`, and the hamburger. It is the page's only navigation: there is no second header and no footer nav.                                                                                                                                                 |
| **The curtain menu**  | The hamburger draws a full-screen black scrim down as a `clip-path` inset; the five section links rise on an 80–400 ms stagger with the network/play/copyright row at 450 ms. `Escape` closes it and returns focus to the hamburger; the body scroll is locked while it is down.                                                                                                                                                                           |
| **The hero**          | Five viewports of scroll spent on one pinned screen. A fullscreen film scrubs forward and backward with the scroll under a `THEBINGOFI` wordmark set at 17 vw, with a cut-out of the film's own subject crossing the type. The wordmark and its caption fade out over the first eighth of the pin; four editorial beats then travel up through the frame, one per remaining fifth — Origin, Premise, Skills (aside + card), and the `FIND YOUR MODE` sign. |
| **The five sections** | How to play (three steps beside a static SVG of a finished demo board), Modes, Skills, Community, On-chain — all on the same `#DADADA`, all black type, each a tracked eyebrow over a `font-black` title over rows separated by `bg-black/10` hairlines. Server-rendered; not one of them ships JavaScript.                                                                                                                                                |
| **The closing**       | Full-height black. The project's thesis set large and light, the non-gambling disclaimer under it, then the site's footer row: network, the way in, Whitepaper / GitHub / Block explorer, copyright. It is a real `<footer>` — the page's `contentinfo` landmark.                                                                                                                                                                                          |

## The hero's assets (temporary)

The film and the cut-out overlay are the OBSIDIAN reference's own assets, hotlinked from `src/lib/hero.ts`
while the design is reviewed. `next.config.ts`
rewrites `/hero/scrub.mp4` to the CDN URL: the `<video>` element loads the CDN URL directly (a media element
needs no CORS) and the frame bank `fetch`es the same-origin path, because a `fetch` does need CORS. That
CDN happens to send `Access-Control-Allow-Origin: *` today, so the bank's one retry against the CDN URL
also works — but the same-origin path is what it asks for first, and it is the only rung that survives the
host tightening its headers. The rewrite is a bridge for the hotlink and goes away with it.

The overlay PNG is **4.24 MB** (1920×1080 RGBA, hotlinked as-is), full-bleed and above the fold on top of
the 11.7 MB film — it is the subject of Lighthouse's `image-delivery-insight` audit (see Bundle below) and a
share of `total-byte-weight`/`largest-contentful-paint`, not the film.

Both are placeholders and both go away together. The follow-up is a **Remotion-rendered brand film**
(the `video/` project at the repo root already renders the intro) plus a cut-out of its own first frame,
delivered as a ≤ 300 KB alpha WebP/AVIF cutout alongside the Remotion asset; when it lands, `src/lib/hero.ts`
points at it, `next.config.ts` loses the rewrite, and this section is deleted. Nothing else in the hero
changes — the scrub engine only needs a URL and a duration.

**The film is downloaded once per visit.** The two readers want the same 11.7 MB from two different origins,
which no HTTP cache can share, so the `<video>` element is rendered `preload="metadata"` — enough for the
duration the scrub engine needs, and nothing else — and the frame bank's `fetch` of `/hero/scrub.mp4` is the
only full transfer. The element is promoted to `preload="auto"` (and seeked, since `preload="metadata"`
decodes no picture at all) exactly when no bank is coming: under reduced motion, on a browser without
`VideoDecoder`, if the page never reaches `load` inside the 45 s watchdog, or the moment a bank that was
building gives up. This departs from the OBSIDIAN reference, which specifies `preload="auto"`.

**Data Saver is the one skip that does not promote the element.** When `navigator.connection.saveData` is
true the frame bank is never built _and_ the `<video>` keeps `preload="metadata"`: promoting it would pull
the whole film down unprompted, which is exactly what the visitor asked the browser not to do. The hero
still scrubs — the engine's own seeks fetch only the byte ranges the scroll actually visits — just more
coarsely, and for a fraction of the bytes.

## Routes

| Path                                                                 | Renders                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/en`, `/ko`                                                         | The landing page, statically generated per locale (`generateStaticParams`, `dynamicParams = false`).                                                                                                                                                                                                                                   |
| `/en/opengraph-image`, `/ko/opengraph-image`                         | Per-locale OG card (`ImageResponse`), painted in the same grammar as the page: `#DADADA`, the black wordmark flush to both gutters, the tagline as a tracked caption. It fetches Inter Tight from Google Fonts while it prerenders and falls back to the built-in sans if that fetch fails, so an offline build still produces a card. |
| `/robots.txt`, `/sitemap.xml`                                        | Generated from `src/app/robots.ts` / `src/app/sitemap.ts`.                                                                                                                                                                                                                                                                             |
| `/play`, `/daily`, `/quests`, `/market`, `/plaza`, `/profile/:path*` | 307 redirect to `${NEXT_PUBLIC_APP_URL}<same path>` (query string preserved) — these paths used to be the game app on this domain; see `next.config.ts`'s `redirects()`.                                                                                                                                                               |
| any other unprefixed path (e.g. `/`)                                 | `src/proxy.ts` redirects to `/${locale}<path>`: locale = the `NEXT_LOCALE` cookie if valid, else negotiated from `Accept-Language`, else `en`. A prefixed request (`/ko/...`) passes straight through and (re)sets the cookie, so the next unprefixed visit skips negotiation.                                                         |

The proxy's matcher explicitly excludes `_next`, `api`, the redirect paths above, and any path with a file
extension — those are handled before the proxy runs (Next internals, or the `redirects()` above).

## Environment

| Variable               | Required | Purpose                                                                                                                                           |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`  | yes      | Game app origin — Launch App target and the redirect destination above. Local: `http://localhost:3000`. Production: `https://app.thebingofi.xyz`. |
| `NEXT_PUBLIC_SITE_URL` | yes      | This site's own absolute origin — canonical/hreflang/sitemap/OG URLs. Local: `http://localhost:3002`. Production: `https://thebingofi.xyz`.       |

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
demo board's rules and pacing (which also fix the board drawn in `HowToPlay`), and the hero's scrub
arithmetic — progress, the wordmark fade, the overlay fade, each beat's position, the smoothing factor, the
frame lookup and the LRU plan (`src/lib/scrub.ts`). **37 tests**, no browser required.

## End-to-end tests

The Playwright smoke suite runs against the production build (the proxy and redirects need a real
server, not `next dev`). Build first, then run the suite:

```bash
pnpm --filter @thebingofi/landing build
pnpm --filter @thebingofi/landing test:e2e
```

**31 tests**, chromium-only, and not part of `pnpm test` — it needs a build and a browser, so it runs as its
own `landing-e2e` job in CI. 23 of them are the contract suite (locale routing and the cookie, canonical /
hreflang / OG, the single `<h1>`, the section `id`s, the `launch-app` CTA, the mode and community link
counts, the four explorer links, the redirects, 404) and are unchanged across the redesign; the remaining
eight are the `scroll video hero` block — the hero section owns exactly five viewports of scroll and loads
the reference film; at scroll 0 the wordmark, the Launch App link and the locale pair are all on screen with
`documentElement.scrollWidth === innerWidth`, at 390×844 and 1440×900 on both locales; scrubbing to the
middle of the pin fades the wordmark out, brings the `Premise` beat up (visible, interactive, and the only
one exposed to assistive tech) and moves the film — reversibly, and frame for frame: whichever layer owns
the picture, going down the pin and back up returns the hero to the very frame it started on; the curtain
menu jumps to `#modes` and gives the body its scroll back; and under `prefers-reduced-motion` the film stays
on frame 0 with no frame bank (and the element promoted to `preload="auto"`) while the beats still travel.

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
                              EditorialSection (the shell every content section is built on),
                              HowToPlay, Modes, Skills, Social, OnChain, ClosingSection — all server
                              components; none of them ships a byte of JavaScript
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
    demoBoard.ts               the demo match's rules (12 lines, seeded board + call order, DEMO_SEED);
                               HowToPlay draws its finished board as a static server-rendered SVG
    demoBoard.test.ts          rules, the 16-marked-cells floor, and the pinned pacing schedule
    hero.ts                    the hero film + overlay URLs, the /hero/scrub.mp4 proxy path, 500vh,
                               and the scrub engine's constants (LERP_TAU, SNAP, LRU_MAX, LEAD, WATCHDOG_MS)
    scrub.ts                   the scroll-scrub arithmetic, DOM-free (reference §5b-§5c)
    scrub.test.ts              progress, the two fades, beat positions, smoothing, frame lookup, LRU plan
  components/motion/           the "use client" motion islands (see Motion below)
e2e/
  landing.spec.ts             Playwright smoke suite (see above)
```

## Motion

### The islands

Every interactive thing on the page is one `"use client"` leaf under `src/components/motion/`. Phase 7 cut
the count from eight to four, and `motion` (the animation library) is no longer a dependency of this app at
all — the OBSIDIAN hero is hand-written plain TypeScript, and the curtain is CSS transitions. Everything
below the hero is a Server Component:

| File                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Navbar.tsx`              | The chrome: the fixed `mix-blend-difference` bar (wordmark, `SEASON 01 / MMXXVI`, `FREE TO PLAY / NOTHING TO WAGER`, the `EN`/`KO` pair, Launch App, the hamburger) and the fullscreen menu it opens as a `clip-path` curtain — five links on an 80–400 ms stagger, the bottom row at 450 ms, `cubic-bezier(0.76,0,0.24,1)` throughout. Locks `body` scroll while open; `Escape` closes and returns focus to the hamburger. The curtain is a **sibling** of the bar, never a child: `mix-blend-difference` would invert the black scrim with it.                                                                                                                                                                                                                                                                                                                                                                                  |
| `ScrollVideoHero.tsx`     | The 500vh pinned hero: `<video>`, the frame bank's `<canvas>`, the cut-out overlay, the `<h1>` wordmark at `text-[17vw]`, the caption, and the four editorial beats. A passive `scroll` listener and one rAF loop write `opacity`/`transform`/`pointer-events` straight to refs — **zero React state, zero re-renders per frame** — using the pure functions in `src/lib/scrub.ts`. Playback time chases the scroll target exponentially (`LERP_TAU = 10`, snapping within `SNAP`). Each beat is `aria-hidden` unless it is inside the frame. It also owns the element's `preload`: `metadata` while a bank may still arrive, `auto` plus a seek once none can (above).                                                                                                                                                                                                                                                           |
| `frameBank.ts`            | The WebCodecs scrub engine: fetch the MP4 same-origin, demux with MP4Box (a lazy `<script>` from jsdelivr, never an npm dependency), decode every sample with `VideoDecoder` under a `LEAD = 20` backpressure window that counts _stored_ frames (so no more than 20 undisposed `VideoFrame`s exist at once), store each frame as a WebP blob **at the canvas's own 1280×720** — the picture is never kept larger than it is painted — and blit `ImageBitmap`s from a 28-entry LRU onto the canvas. Every failure — no WebCodecs, no bytes, a decoder that refuses twice (hardware, then `prefer-software`), a short decode, or a 45 s watchdog — reverts to the `<video>` element's own seeking with one `console.warn`, and a reverted build stops at its next checkpoint rather than filling a bank nobody will paint. It is never started at all under reduced motion, without `VideoDecoder`, or on a Data Saver connection. |
| `useReducedMotionFlag.ts` | `prefers-reduced-motion` as a live `useSyncExternalStore` subscription with a `false` server snapshot: never read during render, and a visitor who changes the setting mid-session gets the new behaviour without a reload.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

### The server/island boundary

The page stays a Server Component tree — content, metadata, and locale never move to the client. An island
receives fully-resolved strings and data **as props** from its server parent and imports nothing from
`@thebingofi/i18n`'s root: no locale store, no `getDictionary`. `SiteBar.tsx` and `Hero.tsx` exist only to
be those parents. Interactivity therefore cannot pull a dictionary into the bundle, and it cannot change
what a crawler sees: the `<h1>`, the caption and all four beats are in the server HTML.

`src/app/globals.css` holds only what a Tailwind utility cannot say: the Tailwind import, `--font-sans`
(Inter Tight via `next/font`, `--font-display` on `<html>`), the reference's own document rules (`#DADADA`
on `html`/`body`, no scrollbar, `overflow-x: hidden`), three Korean rules, and the reduced-motion switch.
It does **not** import `@thebingofi/ui`'s theme — that palette is the game app's; every colour here is a
literal utility on the element that needs it.

The three Korean rules exist because the reference's typography is tuned for Latin, and Hangul does not
take it. All three are scoped to `:lang(ko)`, which matches `<html lang="ko">` and inherits, so the English
page keeps the reference's exact values; the last two are unlayered so they beat the Tailwind utility they
are overriding.

| Rule                                               | Why                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `:lang(ko) { word-break: keep-all }`               | The CJK default breaks anywhere, which splits a verb ending across two lines (`습니` / `다`) all over the page. `keep-all` makes the eojeol the unit, which is how Korean editorial text is set.                                                                                                                                                                |
| `:lang(ko) .microlabel { letter-spacing: 0.08em }` | The page's 10/11 px labels are tracked 0.15–0.3 em. Latin capitals want that; Korean syllables are already square and already spaced, so at 0.25 em they read as broken word-spacing ("게 임 방 법") rather than as micro-type. `.microlabel` carries no styling of its own — it marks every eyebrow, chip, meta row and go-link so one rule can find them all. |
| `:lang(ko) .display-heading { line-height: 1 }`    | The beat-5 headline is `leading-[0.82]` and every section title `leading-[0.9]`. Latin capitals sit well inside the em box; a Hangul syllable fills nearly all of it, so at 0.82 the second line printed inside the first. `1` is the tightest leading Hangul takes without collision.                                                                          |

### Reduced motion

One `@media (prefers-reduced-motion: reduce)` block at the bottom of `globals.css` takes every animation and
transition on the page to 0.01 ms **and every delay to 0** — the curtain, the hamburger and the canvas fade
included, so the menu really does snap open rather than snapping open and then dealing its links out over
the next 450 ms. The delays are inline styles written by `Navbar`, so `!important` is what reaches them.

The hero checks the query itself as well: the film is pinned to frame 0, the rAF loop never starts, and no
frame bank is built. The beats still travel with the scroll — they are the page's content, and only the
video is stilled. Verified in Chromium at 390×844 and 1440×900 on both locales: `video.currentTime === 0`
after scrolling to the middle of the pin, no canvas ever painted, and at 60 ms after the click the curtain,
all five links and the bottom row are fully in place.

With JavaScript disabled the page still renders completely: the bar (minus the menu), the wordmark, the
caption and every section are server HTML.

### Tuning `DEMO_SEED`

`src/lib/demoBoard.ts` exports `DEMO_SEED`, the seed `HowToPlay`'s static SVG draws its finished board
from (`WonBoard`, `src/components/HowToPlay.tsx`). `buildDemoScript(DEMO_SEED)` fixes the board layout and
the call order; the board is drawn at `callsToWin(script)` — the first call that reaches five lines — so the
seed also decides how many cells end up marked in that picture. `438411`'s lines complete on calls **6, 11,
13, 16 and 18**, close to the 16-call floor a 5×5 board admits (see the 16-marked-cells floor test), so the
pictured win reads as a tight one rather than one that has marked most of the board.

To pick a different board, write a throwaway script (do not ship it) over the module's own exports —
`buildDemoScript(seed)`, `markedAfter(script, n)` and `completedLines(marked)` are all pure, so walking
`n = 1…25` for a candidate seed and checking where `completedLines` first reaches 5 is a few lines.

`demoBoard.test.ts` **pins** the schedule (`deepEqual(lineCompletionCalls(script), [6, 11, 13, 16, 18])`
plus `callsToWin === 18`), so a change of seed — or of the shuffle it feeds — cannot quietly change the
pictured board without the test telling you.

### Bundle

Measured the same way each time: `next build`, then load the prerendered `/en` HTML and gzip every unique
`/_next/static/chunks/*.js` script it requests —

```bash
node -e 'const fs=require("fs"),zlib=require("zlib"),path=require("path");const html=fs.readFileSync("apps/landing/.next/server/app/en.html","utf8");const srcs=[...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map(m=>m[1]);const uniq=[...new Set(srcs)];let total=0;for(const s of uniq){total+=zlib.gzipSync(fs.readFileSync(path.join("apps/landing/.next",s.replace("/_next/","")))).length;}console.log(uniq.length,"scripts",(total/1024).toFixed(1),"kB gz")'
```

| Tree                  | `/en` page scripts, gzip |
| --------------------- | ------------------------ |
| `main` before Phase 6 | 9 scripts, 190.1 kB      |
| after Phase 6         | 10 scripts, 238.3 kB     |
| after Phase 7 Task 1  | 10 scripts, 194.7 kB     |
| after Phase 7 Task 3  | 10 scripts, 196.8 kB     |
| **Phase 7 final**     | **10 scripts, 196.9 kB** |

Removing `motion` gave back 43.6 kB gz; deleting the skill deck gave back a little more; the scrub engine
and the frame bank spent more than that again. The page settles **6.8 kB gz above `main`** and 3.1 kB under
the phase's 200 kB gz ceiling, and it buys a hand-written engine where the old number bought an animation
library. Both locale pages stay `●` (SSG).

Lighthouse on `next start`, `--only-categories=seo,accessibility,best-practices,performance`:

| Page  | Performance | Accessibility | Best practices | SEO |
| ----- | ----------- | ------------- | -------------- | --- |
| `/en` | 99          | **100**       | 100            | 100 |
| `/ko` | 99          | **100**       | 100            | 100 |

The performance audits that still fail split between the hero's two hotlinked assets: the 11.7 MB film
drives `largest-contentful-paint` and most of `total-byte-weight`, and the 4.24 MB overlay PNG (see "The
hero's assets" above) is what `image-delivery-insight` is about — it is an image audit, so the film cannot
be its subject. `legacy-javascript-insight` and `render-blocking-insight` are from the Next runtime. The
hero's assets are the page; the Remotion replacement plus the ≤ 300 KB overlay cutout is where those
numbers move.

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

### One thing to do every January

The year is set as a Roman numeral in three places — `bar.year`, `menu.copyright` and `closing.copyright` —
and each of them is a literal in both `en.ts` and `ko.ts`, so six values in all. The old footer's
`© {year}` template rolled over on its own; `MMXXVI` does not. Bump it when the year changes:
`MMXXVI` → `MMXXVII` → `MMXXVIII`. Nothing tests the value, only that `en` and `ko` agree on it
(`KO_INTENTIONALLY_LATIN`), so a stale year ships quietly.
