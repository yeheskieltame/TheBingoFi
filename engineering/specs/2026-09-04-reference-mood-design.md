# Phase 12 — Reference Mood Repaint

Date: 2026-09-04 · Branch: `phase-12/reference-mood` · Follows: phase 11 (PR #26)

Phase 11 fixed the LAYOUT (rails, greeting, storefront structure). The user
then judged the SURFACES "not modern at all": thin-bordered translucent
panels over a busy background photo read as muddy wireframe, the right rail
as a detached dark slab, and error modules as alarming red boxes. Their
reference (shown three times — the maroon game-launcher dashboard) gets its
modern feel from the opposite surface language, and the user chose **full
reference mood** via AskUserQuestion: warm burgundy flat canvas, solid
elevated cards, art inside cards, no background photo on the shell. Scope:
**every surface in one PR**. Layout does not change in this phase.

## Non-negotiables carried over

Server authoritative; no invented numbers; per-module fault isolation. UI
copy en+ko only (no copy changes expected beyond none); English code/docs.
No new dependencies; no DOM test harness. **The live match keeps its
night/frost world untouched** — `/play/match` is immersive and its board,
juice, and the night background art remain exactly as shipped in Phase 8.

## 1. Token system — "HALL" (warm bingo-hall launcher)

Defined in `packages/ui/styles/theme.css` ALONGSIDE the night/frost tokens
(which stay — the match still uses them). Exact values (tuned from the
reference's palette):

- `--color-hall: #46161F` — the flat canvas (page background).
- `--color-hall-deep: #380F17` — wells/insets (input backgrounds, scrims).
- `--color-card: #5C1F28` — the resting card surface (LIGHTER than canvas:
  elevation comes from value contrast, never from hairline borders).
- `--color-card-raised: #6E2630` — hover/active card surface, chip fills.
- `--color-ember: #E5484D` — the saturated accent (primary buttons, active
  nav pill, progress fills, badges).
- `--color-ember-deep: #B93A3F` — pressed/derived accent.
- `--color-butter: #F6D879` — the warm secondary accent (highlights, the
  "Popular"-style chips, level ring).
- `--color-cream: #FBEFEA` — primary text.
- `--color-cream-muted: #D9A7A5` — secondary text/micro-labels.

Rules of the language (bind every restyled surface):

- Cards are SOLID `bg-card`, `rounded-2xl`/`rounded-3xl`, **no
  border/ring** in the resting state (a soft shadow is allowed:
  `shadow-[0_8px_24px_-12px_rgb(0_0_0/0.5)]`); interactive cards hover to
  `bg-card-raised` + slight lift.
- The canvas is flat `bg-hall` (a subtle CSS radial vignette is allowed;
  no photography). The background `<Image>` in `app/layout.tsx` renders
  ONLY on the immersive match route — everywhere else the body paints
  `bg-hall`.
- Buttons are pills: primary `bg-ember text-cream`, secondary
  `bg-card-raised text-cream`, tertiary text-only `text-cream-muted`.
- Active nav = `bg-ember` pill with `text-cream` icon; idle icons
  `text-cream-muted`.
- Art lives INSIDE cards (mode art, skill art, avatar tints) — full-card
  art keeps a bottom `from-hall-deep` gradient scrim for text.
- Micro-labels keep the 10px tracked uppercase treatment in
  `text-cream-muted`.

## 2. Module/empty/error states — calm, not alarming

The red-bordered error boxes are replaced app-wide (Home cards, rail
modules, page-level errors): an error renders as a muted inline state on
the card surface — `text-cream-muted` message + a small retry-less note —
using `bg-hall-deep` wells, never red borders. Red (`ember`) is reserved
for actions and genuinely destructive/blocking moments (in-match errors
keep their existing treatment). The states' logic (`homeCardState`,
per-module isolation) is untouched — this is presentation only.

## 3. Sweep scope

Everything OUTSIDE the live match adopts the language: GameShell (both
rails, tab bar), RightRail modules, Home (greeting, banner, cards), Play
hub (mode cards + dialogs), Market (hero + cards + skeletons), Quests (the
HUD window is re-skinned to the warm palette but keeps its bespoke
bracket-frame identity), Clubhouse (feed, composer, posts), Daily, both
Profile pages, `PageHeader`, `Dialog`, `NicknameField`, skeleton
components, and the shells of shared presentational pieces
(`SkillMedia` containers, tier badges — tier COLORS may stay as semantic
rarity colors).

Excluded (night/frost stays): `app/play/match/page.tsx`'s tree —
`components/match/*`, `MatchBoard`, `BingoLetters`, `DraftBoard`, `Lobby`,
`PlayerList`, `SkillPanel`, `SkillHand`, `MatchResult`, and the in-match
uses of shared primitives (a shared primitive adopts the new language;
its appearance inside the match is an accepted seam — board/juice visuals
themselves are untouched).

Old tokens (`night`, `frost`, `ice`, `glacier`) remain DEFINED for the
match; after the sweep, non-match files should no longer reference them
(grep gate in the final verification).

## 4. Preview reliability note (context, not a task)

The user's preview showed every module erroring: the deployed Railway
server predates `GET /progression` and `/plaza/recent` (server CORS is
`*`, so origin is not the issue). This self-heals when Railway redeploys
from main — flagged to the user; no code change in this phase beyond §2's
calmer error presentation.

## Testing

This is a presentation phase: existing pure-function and server suites
must stay green untouched; no new logic means few new tests (any extracted
display derivation follows the pure-`.ts` rule). Gates: full turbo +
`format:check` + `lang:check`, plus the sweep grep (no
`night|frost|ice|glacier` classes outside the match exclusion list — a
scripted check in the final verification, not a CI addition). Dev-server
visual pass at mobile/lg/xl on all surfaces; `/play/match` verified
unchanged (background art still present there).

## Risks

- Contrast/a11y: cream-on-card and cream-muted-on-hall pairs must clear
  WCAG AA for body text (the chosen values do; verify the muted pair ≥
  4.5:1 where it carries reading text, else bump lightness).
- The bg-photo removal must not leak into the match route (conditional
  rendering keyed on the same `isImmersive` rule the shell already uses).
