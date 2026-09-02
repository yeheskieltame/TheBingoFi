# Phase 6 — Landing Motion Redesign ("Playable title screen") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `apps/landing` into a game-grade animated landing — the hero is a live 5×5 board that the visitor *plays by scrolling* (each scroll step is a turn: a number is called, cells daub, a completed line lights one giant B-I-N-G-O letter, five lines win), followed by a glossary marquee, tilting liquid-glass mode cards, a volumetric 3D skill-card carousel, and a snow-drift atmosphere — without changing the page's content, SEO, locale routing, or e2e contracts.

**Architecture:** Content, metadata, and locale stay in Server Components exactly as today (`page.tsx`, `layout.tsx`, dictionaries, `Section`). Motion lives in isolated `"use client"` leaf islands under `apps/landing/src/components/motion/` that receive fully-resolved strings/data as props (never the locale store): `HeroStage` (scroll-driven simulation), `SkillCarousel`, `TiltCard`, `Snowfield`. The simulation's rules are a tiny pure module `src/lib/demoBoard.ts` (deterministic board + call order + the 12 lines of a 5×5 board) with unit tests. `motion` (v12) provides `useScroll`/`useTransform`/`useSpring`/`useReducedMotion`; CSS keyframes reuse the game app's `daub-pop`/`letter-pop` so the landing moves like the game. Everything degrades: no JS → static first frame; `prefers-reduced-motion` → the finished board (five lines, letters lit) with no scroll binding.

**Tech Stack:** Next.js 16.2.12, React 19.2.4, Tailwind v4, `motion` `^12.43.0` (same as `apps/web`), `node --test`, Playwright (existing suite must pass unchanged), Lighthouse ≥ 95 SEO/accessibility on `/en` and `/ko`.

## Design system (binding — derive every visual decision from here)

- **Palette:** `night #070c14` (page), `night-soft #0e1520` (panels), `frost #f8fbff` (marked cells, lit text), `snow #e8f1fb`, `ice #cbdff2` (body text — use `text-ice` or `text-ice/80` minimum; never below `/70` for readable text), `glacier #3a7cb8` / `glacier-deep #1d4d7d` / `glacier-ink #0d2942` (actions, letter depth layers), **`lantern #ffb547`** (the one hot accent: a letter the instant it lights, the cell that just daubed, the winning burst — nowhere else). Add to `apps/landing/src/app/globals.css` as `@theme { --color-lantern: #ffb547; }`.
- **Type:** Baloo 2 800 for the giant letters (`clamp(6rem, 24vw, 22rem)`, `leading-[0.85] tracking-tight`) and headings; Nunito body; Geist Mono for the call ticker and data labels (`tabular-nums`). Body copy ≥ 16px.
- **Surfaces:** "liquid glass" utility `.glass` = `bg-white/[0.04] backdrop-blur-md ring-1 ring-inset ring-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.10)]` + a masked gradient border pseudo-element (from the Orbis reference); rounded `2xl`. Grain overlay `.grain` (fixed, `pointer-events-none`, `mix-blend-mode: soft-light`, opacity 0.25, SVG feTurbulence data URI — no image file).
- **Motion vocabulary:** `daub-pop` 0.45s ease-out (cell marks), `letter-pop` 0.5s cubic-bezier(0.34,1.56,0.64,1) (letter lights), `marquee-scroll` 26s linear infinite, springs `{ stiffness: 120, damping: 20 }` for scroll-linked values, tilt max 10° with 0.08 inertia. Under `prefers-reduced-motion: reduce` every keyframe animation is `none`, the marquee stops, tilt is disabled, the snowfield does not mount, and the stage shows its final frame.
- **Signature:** the scroll-played board. Spend the boldness there; keep every other section quiet (glass, one hover lift/tilt, no gradients-for-decoration, no floating orbs).

## Global Constraints

- Branch `phase-6/landing-motion` from `main` (base `d333103`). Commit trailers: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P`.
- **Contracts that must not change** (the Playwright suite `apps/landing/e2e/landing.spec.ts` asserts them and must pass unmodified): `<html lang>`; exactly one `<h1>` whose text is `hero.headline`; `<section id>`s `how-to-play`, `modes`, `skills`, `social`, `onchain` visible (`Section` keeps `aria-labelledby`); `data-testid="launch-app"` on the hero's primary `<a href={APP_URL}>`; `header a[hreflang="ko"]` → `/ko`; `#modes a[href]` count 4, all `APP_URL`; `#social a[href]` count 5 in order daily/quests/plaza/market/profile; four `a[href^="https://sepolia-explorer.giwa.io/address/0x"]`; `Wild Daub` text visible on `/ko`; canonical/hreflang/OG/sitemap/robots/404 unchanged.
- Dependency rules: `apps/landing` may add `motion` only; no `@thebingofi/engine` import (the 12-line table is small and lives in `src/lib/demoBoard.ts`); still imports only `@thebingofi/{ui,i18n,chain}`.
- Client islands are leaves: `"use client"` files live in `apps/landing/src/components/motion/` and import nothing from `@thebingofi/i18n` root (no locale store); they receive strings via props from Server Components. `src/lib/*` stays relative-import only and `node --test`-runnable.
- Every user-visible string comes from the dictionaries (`en.ts`/`ko.ts`, parity + leftover tests) or shared vocabulary; Korean policy as before (polite formal, Latin brand/skill nouns, `BINGO` Latin).
- Accessibility floor: decorative canvases/letters `aria-hidden`; the live board exposes state via one `aria-live="polite"` region text (`stage.status` template) — not per-cell chatter; keyboard-operable carousel (Prev/Next buttons with labels, arrow keys); visible focus rings; contrast ≥ 4.5:1 for text; Lighthouse accessibility ≥ 95 and SEO ≥ 95 on both locales.
- Performance floor: the page stays static (`●`), client JS added ≤ ~60 kB gz (motion + islands), no video, images via `next/image`.
- Gate per task: `pnpm turbo run lint typecheck test build --continue` (27/27), `pnpm format:check`, `pnpm lang:check`; landing e2e (`pnpm --filter @thebingofi/landing test:e2e`) after Tasks 2 and 3. English-only code/comments.

## Amendments (decided during execution — these supersede the task text below)

- **2026-09-01, Task 2 review — pacing seed.** `DEMO_SEED = 438411`, not a 12–16-call win. Its five lines complete on calls **6, 11, 13, 16, 18** (win at 18): one letter lights per turn and the first a third of the way through the scroll. The 16-call floor seed (257733) lit nothing for 12 of 16 turns. `demoBoard.test.ts` pins the completion calls `[6, 11, 13, 16, 18]`; the "16 marked cells is the floor" test stays.
- **Task 2 review — stage layout.** The pinned frame is `100svh` (not `100vh`) and sizes the sign and board with a self-measuring grid (`minmax(0,1fr) auto`) plus container-query units, never a hard-coded strip height. Two extra responsive states: `max-height: 660px` trims the strip to eyebrow + `<h1>` + CTAs; `height ≤ 520px` with `width ≥ 640px` (landscape phones) places the copy strip beside the playfield. The `<h1>` and the `launch-app` CTA are visible in every state.
- **Task 2 review — lantern.** The rule stands ("lit letter, just-daubed cell, win burst, completed-line bars"); the Replay button and the won ticker pill are frost/ice, not lantern.
- **Task 2 — Playwright suite.** The 23 contract tests stay unmodified; Task 2 ADDS a `hero stage` block (4 tests: the prompt/Replay row sits above the copy strip at 1280×720 and 390×844 on `/en` and `/ko`). e2e total 27; landing unit total 29 (`stageGeometry.test.ts` + pacing test).
- **2026-09-01, Task 3 review — carousel.** No autoplay (a user-controlled deck on a static page; autoplay is an accessibility anti-pattern) and no card flip/back-face (the front already carries the counter). The active card gets the `TiltCard` treatment instead. Carousel copy gains `skills.carousel.label` ("Skill deck" / "스킬 덱").
- **Task 3 review — step board.** One looping board (draft → call → five lines), not one board per step; the win frame shows five completed lines from the demo script, never one.
- **Task 3 review — on-chain section.** The contract `<table>` becomes a responsive list (stacked below `sm`), addresses truncated with the full value in `title` + `sr-only`; the four explorer links stay visible at every width.
- **Task 3 — totals.** e2e stays 27; landing unit 41 (`carousel.test.ts`, `shortAddress`). Bundle (final, `apps/landing/README.md` "Bundle" measurement script): `main` 9 scripts, 190.1 kB gz → 10 scripts, 238.3 kB gz (**+48.2 kB gz**).

---

### Task 1: Foundation — tokens, motion CSS, `motion` dependency, `demoBoard`, copy, spec amendment

**Files:**
- Create: `apps/landing/src/lib/demoBoard.ts`, `apps/landing/src/lib/demoBoard.test.ts`
- Modify: `apps/landing/package.json` (+ `"motion": "^12.43.0"`), `pnpm-lock.yaml`, `apps/landing/src/app/globals.css` (tokens, keyframes, `.glass`, `.grain`, marquee, reduced-motion), `apps/landing/src/i18n/en.ts` + `ko.ts` (new `stage` and `marquee` keys), `apps/landing/README.md` (motion islands paragraph), `engineering/specs/2026-08-31-monorepo-fe-split-design.md` §8.3 first bullet → "Server Components for content, metadata and locale (no client locale store); motion lives in isolated `"use client"` leaf islands that receive resolved strings as props."

**Interfaces (produces):**
```ts
// src/lib/demoBoard.ts — pure, deterministic, relative imports only
export const BOARD_DIM = 5;
export const LINES: readonly (readonly number[])[]; // 12 lines of cell indices (5 rows, 5 cols, 2 diagonals) — same order as packages/engine
export interface DemoScript { readonly board: readonly number[]; /* 25 numbers 1–25, row-major */ readonly calls: readonly number[]; /* the call order, 25 numbers */ }
export function seededShuffle(values: readonly number[], seed: number): number[]; // mulberry32 PRNG, pure
export function buildDemoScript(seed: number): DemoScript; // board = seededShuffle(1..25, seed); calls = seededShuffle(1..25, seed ^ 0x9e3779b9)
export function markedAfter(script: DemoScript, callCount: number): readonly boolean[]; // 25 flags — cells whose number is among the first `callCount` calls
export function completedLines(marked: readonly boolean[]): number; // count of LINES fully marked (0–12)
export function callsToWin(script: DemoScript): number; // first callCount at which completedLines >= 5 (5 lines = BINGO)
export const DEMO_SEED: number; // a constant chosen so callsToWin(buildDemoScript(DEMO_SEED)) is between 12 and 16 — pick by scanning seeds 1..10_000 in the test's helper and pin the first that satisfies; document the value
```

- [ ] **Step 1: Failing tests** (`demoBoard.test.ts`): `LINES` has 12 lines of 5 distinct indices covering rows/cols/diagonals (compare against a hand-written expected table); `seededShuffle` is deterministic (same seed → same order), a permutation, and different seeds differ; `buildDemoScript(DEMO_SEED).board` is a permutation of 1..25 and `.calls` too; `markedAfter(script, 0)` is all false and `markedAfter(script, 25)` all true; `completedLines` of a fully marked board is 12; `callsToWin(buildDemoScript(DEMO_SEED))` is within 12..16 and `completedLines(markedAfter(script, callsToWin - 1)) < 5`.
- [ ] **Step 2: Implement** `demoBoard.ts` (≤ 80 lines; mulberry32: `t = (seed += 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296;`). Pin `DEMO_SEED` by running the scan once (in a throwaway script, not in production code) and hard-coding the result with a comment.
- [ ] **Step 3: CSS** in `globals.css`: `@theme { --color-lantern: #ffb547; }`; keyframes `daub-pop`, `letter-pop` (copied from `apps/web/src/app/globals.css`), `marquee-scroll` (0 → -50%), `lantern-burst` (scale 0.6→1.6, opacity 0.9→0); utilities `.animate-daub`, `.animate-letter`, `.animate-burst`, `.marquee-track` (26s linear infinite), `.glass`, `.glass::before` (masked gradient border), `.grain` (fixed inset-0 z-50 pointer-events-none, SVG feTurbulence data URI, `mix-blend-mode: soft-light; opacity: .25`), `.stack-letter` (Baloo 800, `clamp(6rem, 24vw, 22rem)`, `leading-[0.85]`); one `@media (prefers-reduced-motion: reduce)` block neutralising every animation and hiding `.grain`.
- [ ] **Step 4: Copy** — `en.ts` adds:
```ts
stage: {
  eyebrowScroll: "Scroll to play a turn",
  tickerIdle: "Waiting for the first call",
  tickerCall: "Call {n} · number {value}",
  status: "{lines}/5 lines · {called} of 25 numbers called",
  bingo: "BINGO — five lines. Your turn now.",
  replay: "Replay",
  sideWords: ["draft", "call", "mark", "line", "skill", "charge", "nullify", "win"],
  reducedMotionNote: "Animation is off — this is the finished board: five lines, B-I-N-G-O lit.",
},
marquee: { words: ["draft your board", "call in turns", "mark every board", "five lines win", "two skills per loadout", "one charge per match", "nullify window 15 s", "free to play", "web3 ownership"] },
```
`ko.ts` translations under the policy (e.g. `드래프트`, `숫자 부르기`, `마킹`, `라인`, `스킬`, `차지`, `Nullify`, `승리`; `BINGO` Latin; polite formal sentences; counters attached — `15초`). Parity/leftover tests stay green (arrays index by position). Add `stage.sideWords.6` (`nullify`/`Nullify`) to `KO_INTENTIONALLY_LATIN` if identical.
- [ ] **Step 5: Spec §8.3 amendment + README paragraph; `pnpm install`; gate; commit** `feat(landing): motion foundation — tokens, keyframes, demo board rules, copy`.

---

### Task 2: The signature — `HeroStage` (scroll-played board) + `Marquee`

**Files:**
- Create: `apps/landing/src/components/motion/HeroStage.tsx` (`"use client"`), `apps/landing/src/components/motion/StackedLetters.tsx` (client, part of the stage), `apps/landing/src/components/Marquee.tsx` (server, CSS-only)
- Modify: `apps/landing/src/components/Hero.tsx` (becomes the server shell that resolves copy + `DemoScript` and renders `<HeroStage …/>`; keeps the `<h1>` and the `data-testid="launch-app"` CTA rendered **inside the stage's sticky viewport as server-rendered children**), `apps/landing/src/app/[locale]/page.tsx` (adds `<Marquee>` after `<Hero>`)

**Interfaces:**
```ts
// HeroStage props — all strings resolved by the server shell
interface HeroStageProps {
  readonly script: DemoScript;            // from buildDemoScript(DEMO_SEED)
  readonly winAt: number;                 // callsToWin(script)
  readonly labels: { eyebrowScroll: string; tickerIdle: string; tickerCall: string; status: string; bingo: string; replay: string; reducedMotionNote: string };
  readonly sideWordsLeft: readonly string[];  // 4
  readonly sideWordsRight: readonly string[]; // 4
  readonly children: React.ReactNode;     // server-rendered: eyebrow, <h1>, subheadline, CTAs, facts
}
```
- [ ] **Step 1: Stage geometry.** `<section aria-label>`-less wrapper `<div class="relative" style="height: calc(100vh + 24px * winAt)">` — the extra height = `winAt` scroll steps of 24 px each... Use `height: 260vh` on desktop and `220vh` on mobile via CSS var; inside, `sticky top-0 h-screen overflow-hidden` viewport. `useScroll({ target, offset: ["start start", "end end"] })` → `progress` 0..1 → `turn = Math.min(winAt, Math.floor(progress * (winAt + 1)))` (spring-smoothed for the side words; turn is discrete for the board).
- [ ] **Step 2: Layers (back → front):** (a) `StackedLetters`: five `<span aria-hidden>` glyphs B I N G O across the width, each built from 4 stacked layers (night-soft → glacier-deep → glacier → frost front, y-offsets 36/24/12/0 px, half on mobile) in Baloo 800 `clamp` size; letter `i` is *lit* when `completedLines >= i + 1`: front layer turns `lantern` with `letter-pop` and a soft glow; (b) side word columns (left/right, Poppins replaced by Nunito 600 uppercase `clamp(1.4rem, 5vw, 6rem)`, `text-frost/80`) with the Sparkform math: `x = ∓(60 + i*40) * scale * (1 - progress)`, `opacity = 0.35 + 0.65*progress`, driven by `useTransform` + `useSpring`; (c) the board: `<div role="img" aria-label={status}>` 5×5 grid `max-w-[min(72vw,420px)]`, cells `aspect-square rounded-xl font-display font-bold text-lg tabular-nums`, unmarked `bg-white/6 text-ice/70 ring-1 ring-white/10`, marked `bg-frost text-glacier-ink ring-1 ring-frost shadow-lg shadow-frost/20`, the cell marked on the current turn adds `animate-daub` + `ring-lantern`; completed lines get a translucent `lantern/25` bar drawn behind them (absolutely positioned per line index, 12 possible); (d) call ticker above the board: Geist Mono, `labels.tickerCall` with `{n}`/`{value}` replaced, `aria-hidden` (the status region carries the semantics); (e) `<p aria-live="polite" class="sr-only">{status}</p>`; (f) the server children (eyebrow, `<h1>`, subheadline, CTAs, facts) pinned at the bottom of the sticky viewport in a glass strip, always visible (the CTA is reachable at every scroll position); (g) at `turn === winAt`: a `lantern-burst` ring behind the board + `labels.bingo` shown next to the ticker and the eyebrow swaps to `labels.eyebrowScroll` → `labels.bingo`.
- [ ] **Step 3: Fallbacks.** SSR/no-JS: render turn 0 (empty board, letters unlit). `useReducedMotion()` true → render the final frame (`turn = winAt`, letters lit, no springs), `labels.reducedMotionNote` visible (small, `text-ice/80`), stage height collapses to `auto` (no scroll binding). Keyboard: a `Replay` button (`labels.replay`) that scrolls the stage to its top (`scrollIntoView`) — only rendered after the win.
- [ ] **Step 4: `Marquee`** (server): full-width band `bg-glacier-deep/40 backdrop-blur ring-y-1 ring-white/10 py-4`, track of `words.join(" · ")` × 4 copies, Baloo 700 uppercase `clamp(1.25rem, 3vw, 2.25rem) text-frost/90`, `aria-hidden` on the visual track + one `sr-only` sentence with the words joined (so SR users get the content once). Pauses under reduced motion (CSS).
- [ ] **Step 5: Wire, verify, commit.** Build with local env; run e2e (23 must pass — the `h1`, launch-app, sections are untouched); Lighthouse SEO/a11y on `/en` + `/ko` ≥ 95 (record scores); screenshot the stage at scroll positions 0 / 50% / end into the scratchpad (`playwright screenshot` or a tiny script) for the controller's visual critique. Commit `feat(landing): scroll-played hero stage with stacked B-I-N-G-O letters; glossary marquee`.

---

### Task 3: Skill carousel, tilt cards, step boards, snowfield, glass chrome

**Files:**
- Create: `apps/landing/src/components/motion/SkillCarousel.tsx` (client), `apps/landing/src/components/motion/TiltCard.tsx` (client wrapper: `perspective`, `rotateX/rotateY` from pointer with 0.08 inertia, max 10°, disabled under reduced motion, no-op on touch), `apps/landing/src/components/motion/Snowfield.tsx` (client canvas: ~60 slow drifting flakes, `aria-hidden`, `requestAnimationFrame`, pauses when `document.hidden`, not mounted under reduced motion), `apps/landing/src/components/StepBoard.tsx` (server: a 5×5 mini board SVG/div illustrating each How-to-play step — step 1 shuffled numbers, step 2 one called cell highlighted, step 3 five marked lines)
- Modify: `Skills.tsx` (renders `<SkillCarousel cards={…}/>` — the semantic content stays as an `<ul>` of five `<li>` cards inside the carousel, each with `SkillArt` (front) and name/effect/counter/charge (back face, also present in DOM for SR), plus `t.skills.loadoutNote`), `Modes.tsx` (each card wrapped in `TiltCard`, `.glass`, art on top — still exactly one `<a href={APP_URL}>` per card), `Social.tsx` (tiles `.glass` + `TiltCard`, exactly the five `<a>`), `HowToPlay.tsx` (three steps with `StepBoard`), `OnChain.tsx` (`.glass` panel; table unchanged), `SiteHeader.tsx` (`.glass` sticky bar), `layout.tsx` (mount `<Snowfield/>` and `.grain` overlay once, behind content)

**Interfaces:**
```ts
interface SkillCarouselCard { readonly key: string; readonly name: string; readonly effect: string; readonly counterLabel: string; readonly counter: string; readonly chargeNote: string; readonly art: React.ReactNode /* <SkillArt/> rendered by the server */ }
interface SkillCarouselProps { readonly cards: readonly SkillCarouselCard[]; readonly labels: { prev: string; next: string; cardOf: string /* "{i} of {n}" */ } }
```
Add `skills.carousel: { prev: "Previous skill", next: "Next skill", cardOf: "Skill {i} of {n}" }` to both dictionaries (Task 3 owns this copy change; keep parity).
- [ ] **Step 1: `SkillCarousel`** — the Animated-Cards reference adapted: five cards on a `perspective: 1350px` stage, active card centered and upright, neighbours receded (`translateZ` 220 → -60, `rotateY` ±35°, opacity fade) with smoothstep easing; auto-advance every 4 s (paused on hover/focus/reduced motion); Prev/Next buttons + `ArrowLeft/ArrowRight`; each card has real front (art + name) and back (effect/counter/charge) faces with volumetric edge (3 thin layers), `rotateY(180deg)` flip on the active card every other beat; mouse tilt on the active card only. The `<ul>` semantics: `role="group" aria-roledescription="carousel"`, active card `aria-current="true"`, others `aria-hidden="false"` (content must remain readable; no `aria-hidden` on real content).
- [ ] **Step 2: `TiltCard`, `StepBoard`, `Snowfield`, glass chrome, section polish** — keep section headings/ids; body text `text-ice/80`+; hover lift `-translate-y-1` + `shadow-glacier/20`; nothing else animates on scroll except a single `motion` fade-up for each `Section` content wrapper (`whileInView`, once, 0.4 s) — implement as a tiny client wrapper `Reveal` used inside `Section` (Section stays a Server Component rendering `<Reveal>` around children).
- [ ] **Step 3: Verify, commit.** e2e 23/23; Lighthouse ≥ 95 both locales (fix contrast/labels if the audit dips); `grep -rn '"use client"' apps/landing/src` lists ONLY files under `components/motion/`; bundle: `next build` output first-load JS for `/[locale]` recorded (target ≤ ~140 kB total; note the delta vs. before); screenshots of skills/modes into the scratchpad. Commit `feat(landing): 3D skill carousel, tilt cards, step boards, snowfield and glass chrome`.

---

### Task 4: Visual QA pass, acceptance, docs

**Steps:**
1. Full gate: `pnpm turbo run lint typecheck test build --continue` (27/27) · `pnpm format:check` · `pnpm lang:check` · `pnpm --filter @thebingofi/landing test` (14 + demoBoard tests) · `pnpm --filter @thebingofi/landing test:e2e` (23) · `pnpm install --frozen-lockfile` no drift.
2. Lighthouse `/en` and `/ko` (SEO, accessibility, best-practices, performance) — record all four; SEO/a11y ≥ 95 required; list failing audits.
3. Reduced-motion run: Playwright with `reducedMotion: "reduce"` — screenshot the hero (final frame + note), confirm no `animate-*` classes are animating (computed `animation-name: none`) and the snowfield canvas is absent.
4. Cross-viewport screenshots (390×844, 768×1024, 1440×900) at hero top / hero mid / hero end / skills / modes → scratchpad `visual/` for the controller's critique; the controller reviews them with the Read tool and may open one fix round.
5. Docs: `apps/landing/README.md` (motion islands, reduced motion, how to tune `DEMO_SEED`), `DEPLOYMENT.md` unchanged; PR body notes.
6. No commit unless fix-forward was needed.

---

## Self-review against the brief

- Approved concept A ("Playable title screen") → Task 2 (signature) + Task 3 (3D skill cards, glass, tilt, atmosphere). References: Sparkform (sticky stage, stacked letters, side word math, marquee), Animated Cards (volumetric carousel + inertia tilt), Orbis (liquid glass, grain) — adapted to the brand's snow/night/glacier tokens and one `lantern` accent; no video, no purple gradients, no acid green.
- Contracts preserved by construction: `Hero` still renders the single `<h1>` and the `data-testid` CTA as server children; sections keep ids; link counts unchanged; dictionaries extended with parity.
- Deviations to state in the PR: spec §8.3 amended to allow motion islands; `apps/landing` gains `motion`; the 12-line table is duplicated from the engine in `demoBoard.ts` (dependency rule kept).
