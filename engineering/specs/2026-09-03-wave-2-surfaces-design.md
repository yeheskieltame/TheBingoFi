# Game Shell Revamp — Wave 2 Design (Surfaces)

Date: 2026-09-03 · Branch: `phase-10/wave-2-surfaces` · Follows: wave 1
(`engineering/specs/2026-09-03-game-shell-revamp-design.md`, merged as PR #24)

Wave 1 gave the app its launcher shell (sidebar, progression, Home dashboard,
Play hub). Wave 2 brings the remaining surfaces into the same product
language and lands the user-facing rename: **Plaza → Clubhouse**. The
existing surfaces are already night/frost-styled (quests is even a bespoke
HUD window) — this wave is a cohesion pass plus two real feature changes
(the Clubhouse rename and an own-account Profile page), not a rebuild.

## Non-negotiables carried over

Server authoritative; no invented numbers. Free-to-play copy, en+ko UI only,
English code/docs. No new runtime dependencies. No DOM test harness — UI
logic is tested via pure-`.ts` extraction (wave 1 ruling). The live match
tree stays untouched.

## 1. Clubhouse rename (user-facing surface ONLY)

- Route: `app/plaza/page.tsx` moves to `app/clubhouse/page.tsx`; `/plaza`
  becomes a permanent redirect to `/clubhouse` (Next `redirects()` in
  `next.config.ts`) so old links keep working.
- `shellNav.ts`: CLUBHOUSE nav href changes `/plaza` → `/clubhouse` (label
  already says Clubhouse).
- i18n: the web app's `plaza` dictionary section is renamed `clubhouse`, its
  user-facing copy updated (EN "Clubhouse", KO "클럽하우스"); the landing
  app's Plaza mentions (Social section) update the same way in en+ko.
- **Ruling (scope guard):** internal identifiers keep the `plaza` name —
  protocol `plaza.ts` types and socket event names, the server `plaza/`
  module and `plaza_messages` table, web `Plaza*` components and hooks, and
  localStorage keys. Renaming them touches the wire protocol and ~49 files
  for zero user value; a dedicated refactor can do it later if ever wanted.
  Only comments that describe the user-facing surface say "Clubhouse (née
  Plaza)" where they'd otherwise mislead.

## 2. Shared page header (cohesion pass)

New `src/components/shell/PageHeader.tsx`: the one header pattern for
content surfaces — 10px tracked uppercase micro-label, `font-display` title,
optional right-side action slot — matching Home/Play's vocabulary. Applied
to **Market, Clubhouse, Daily, Profile**. Quests keeps its bespoke HUD
window (it already reads as game UI; forcing the shared header would flatten
it) — it only gets copy/spacing tweaks if a mismatch is found.

## 3. Own-account Profile page `/profile`

The current `/profile/[address]` is a public wallet-collection business card
and stays exactly that. What is missing is the account profile page the user asked for:

- New `app/profile/page.tsx` (own account, no address in the URL): avatar
  tint + nickname (inline-editable via the existing `NicknameField`
  pattern), a stats block from `useProgression` — level ring, XP bar, season
  points, W/P — quest-progress summary count, and the owned-skills grid when
  a wallet is linked (reusing the `[address]` page's collection components)
  with the link-wallet nudge otherwise. Share buttons only appear when a
  wallet is linked (the public share URL is `/profile/<address>`; an
  accountId is private and never goes into a URL).
- `PlayerChip`'s "My Profile" menu item now links `/profile` always (wallet
  or guest). `/profile/[address]` remains the shareable public page.

## 4. Deferred wave-1 fixes folded in

- Home owned-skills peek shows real per-skill art via the existing
  `useSkillMetadata` (market's source), keeping the webp as fallback.
- Ranked locked card: drop `tabIndex={0}`/`role="button"` (plain,
  non-focusable element + `aria-label`) — cleaner than a dead button.
- `GET /progression/:playerId` and `GET /quests/progress/:playerId` both
  reject a non-UUID id with 400 (`INVALID_PAYLOAD`) before touching the
  store, so the Postgres path can't 500 on garbage input.
- Home's nickname prompt gets its own copy (the current hint is
  hub-flavored: "…to pick a game mode").
- `apps/web/README.md` "consumed by PlayerBanner" phrasing corrected.

NOT in this wave (recorded follow-ups): server-side streak, shared
questStore/progressionStore transaction hardening, internal plaza→clubhouse
identifier refactor, Ranked rating backend.

## Testing

Pure-function tests for anything extracted (redirect config shape if
practical, profile stat derivations); server tests for the 400-validation on
both routes; existing suites stay green. Gates: `pnpm turbo run lint
typecheck test build`, `format:check`, `lang:check`. README component table
+ route map updated; CLAUDE.md test totals refreshed at the end. New Korean
copy flagged for the native-speaker gate.

## Risks

- The `/plaza` redirect must be permanent and query-preserving (Next
  `redirects()` handles both) so shared links and the landing app's
  deep-link keep working.
- `/profile` must never leak an accountId into a URL or share surface.
