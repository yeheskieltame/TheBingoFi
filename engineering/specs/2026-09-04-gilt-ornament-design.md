# Phase 15 — GILT: Premium Gold Ornament Pass

Date: 2026-09-04 · Branch: `phase-15/gilt-ornament` · Follows: phase 12 (HALL palette) / phase 14

The user compared the current launcher (their word: "still plain") against their
reference: the SAME layout dressed in premium gold ornament — filigree card
corners, gold gradient hairline frames, serif gold display caps, an
ornate-framed primary button, a jeweled avatar ring, ember-dust atmosphere.
This phase adds that ornament LAYER. Layout, night-frost palette, and all
data/logic stay; the match keeps its own world untouched.

## Non-negotiables carried over

No new package dependencies (fonts via `next/font/google` are allowed and
are not packages). No DOM test harness. Server-authoritative honesty
untouched — ornament never fakes data; calm error states keep their
semantics (they may be re-skinned onto ornament surfaces). en+ko only; no
copy changes expected. `prefers-reduced-motion` disables all ambient
animation. Performance: ornament is CSS/SVG only — no runtime canvas, no
heavy images; the ambient layer must not cause continuous repaints beyond
a small, GPU-composited animation.

## 1. GILT tokens (add to `packages/ui/styles/theme.css`)

The existing `gold #F6C453` retunes into a three-step regal family
(League-style metal, warmer + less saturated than the current chip yellow):

- `--color-gold: #C9A86A` — the base metal (retuned in place; existing
  `text-gold`/`bg-gold` usages inherit it).
- `--color-gold-deep: #7A5B28` — shadowed metal (gradient dark stop,
  pressed states).
- `--color-gold-bright: #F0E2C4` — lit metal (gradient highlight, sheen).

Plus two reusable CSS custom properties (not colors) in the same file:

- `--gradient-gilt: linear-gradient(135deg, #7A5B28 0%, #C9A86A 35%, #F0E2C4 52%, #C9A86A 70%, #7A5B28 100%)`
  — THE metal gradient for borders and text.
- `--shadow-gilt: 0 0 18px -6px rgb(201 168 106 / 0.35)` — the soft gold
  aura ornate surfaces carry.

Arctic remains the interactive/progress accent (bars, links, live states);
gold is FRAME and GLORY — the rule that keeps the page from turning into
mustard: gold outlines, titles, emblems; arctic fills.

## 2. Ornament system (`apps/web/src/components/ornament/`)

Vector-only, so it stays crisp at every scale:

- `GiltFrame` — the ornate card treatment, used as a wrapper or absolutely
  positioned overlay inside existing cards: a 1px gilt-gradient border
  (gradient border via background-clip trick or border-image), the
  `--shadow-gilt` aura, and four corner filigrees. Corners are ONE inline
  SVG component (`GiltCorner`, rotated ×4): an L-bracket with a small
  scroll/flourish and a dot terminal, stroke `url(#giltGradient)` — drawn
  by hand in SVG (~3 paths), elegant and minimal, NOT clip-art. Props:
  `inset?`, `corners?: boolean` (hairline-only variant for dense lists).
- `GiltButton` — the reference's PLAY NOW: a pill/plaque with gilt-gradient
  border, angled cap ornaments (two small SVG chevron finials at the left
  and right edges), `font-regal` tracked caps label, subtle inner glow on
  hover. Non-breaking: it wraps/styles the existing button semantics
  (still a `<Link>`/`<button>` with the same handlers).
- `GiltRing` — the jeweled circular avatar frame: SVG ring with gradient
  stroke, four tiny compass finials, used by the Home banner avatar (the
  bear/`avatarTint` disc sits inside) and the PlayerChip.
- `Sparkle` — a 4-point star SVG accent (the reference's ✦ beside the
  name and section titles), decorative `aria-hidden`.
- `EmberField` — the ambient canvas layer mounted once in GameShell (non-
  immersive branch only): a fixed, pointer-events-none layer with a deep
  radial vignette plus ~14 tiny gold specks (absolutely positioned dots,
  one shared CSS keyframe drifting/blinking, GPU transform/opacity only,
  staggered delays; entirely static under `prefers-reduced-motion`). No
  photography — this keeps the flat-canvas rule while adding depth.

## 3. Typography — regal display

Add **Cinzel** via `next/font/google` (variable `--font-cinzel`; utility
`font-regal` mapped in the theme). Usage: launcher DISPLAY moments only —
the greeting name line (gold gradient text via background-clip, tracked
caps, `Sparkle` accent), PageHeader titles, GiltButton labels, hero "PLAY",
big stat numerals (daily #N, prices) where the reference shows them gold.
Body/labels stay Nunito; micro-labels keep their 10px tracked treatment
(now `text-gold/80` where the reference shows gold micro-labels, else
cream-muted). Baloo remains for the match world. Korean text renders via
the existing fallback stack (Cinzel has no Hangul — the utility's fallback
must keep Hangul legible; verify visually on `ko`).

## 4. Where the ornament goes (all launcher surfaces)

- **Shell**: left rail gets a gold emblem treatment for the logo slot and
  gold-tinted icons (idle `text-gold/60`, active = ember pill as today or
  gilt-framed pill — match the reference's lit-gold active); right-rail
  module cards, PlayerChip → `GiltFrame` (+`GiltRing` on the chip avatar).
- **Home** (the showcase): banner → GiltFrame + GiltRing avatar + gold
  serif greeting w/ Sparkle; PLAY hero → GiltFrame + `GiltButton` ("PLAY
  NOW"); Daily card → gold #N numeral; quests/skills/leaderboard cards →
  GiltFrame (corners-only variant for list-dense cards); skill tiles keep
  their own art (already ornate) inside a thin gilt edge.
- **Play hub**: mode cards → GiltFrame; primary actions → GiltButton;
  Ranked lock badge in gold.
- **Market**: hero → GiltFrame + gold display name + GiltButton buy CTA;
  skill cards → thin gilt edge (art stays the star); price pills gold-
  framed.
- **Quests**: the bespoke bracket HUD converges with the system — its
  brackets/frame re-drawn with the gilt gradient (it was the proto-ornament
  all along).
- **Clubhouse / Daily / Profiles**: GiltFrame on the primary cards,
  gold display accents, GiltButton on each surface's primary action.
- Calm error/empty states: unchanged semantics, sitting on the ornate
  surfaces.

## 5. Out of scope / later

AI-generated illustrative props (treasure chest, painted emblems) — the
vector system + existing skill art carry this phase; if the user wants
painted props later, generate dedicated transparent assets then. The match
world. Any layout change.

## Testing

Presentation phase: suites stay green untouched; pure helpers (if any
extracted) follow the node --test rule. Gates: full turbo + format + lang;
visual pass at mobile/lg/xl on every launcher surface in en AND ko (Hangul
fallback check); `/play/match` unchanged; reduced-motion check on
EmberField. Contrast: gold-on-hall pairs must clear AA for text-bearing
uses (`#C9A86A` on `#0D1B2E` ≈ 7+:1 ✓; gradient text keeps its darkest
stop ≥ 4.5:1 or adds a text-shadow lift — verify).

## Risks

- Ornament overdose: the reference is rich but disciplined — gold is
  frames/titles/emblems, never body text or fills. If a surface reads
  "mustard", the corners-only GiltFrame variant is the pressure valve.
- Gradient-border + rounded corners is fiddly (border-image ignores
  radius): use the padding-box/border-box double-background technique.
- Cinzel/Hangul: the ko display lines must fall back cleanly.
