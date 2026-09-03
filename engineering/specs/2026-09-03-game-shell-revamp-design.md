# Game Shell Revamp — Wave 1 Design

Date: 2026-09-03 · Branch: `phase-10/game-shell` · Status: approved direction, spec under review

The game app (`apps/web`) currently reads as a website: a top nav header, a
form-first landing page, content pages. This phase rebuilds it into a game
launcher — the references are dark game-dashboard UIs (Valorant-tracker-style
left sidebar, hero cards, stat panels) — while keeping the night/frost
identity polished in Phase 8.

User decisions (2026-09-03, via AskUserQuestion):

- Social page is renamed **Clubhouse** (route rename lands in wave 2).
- **Real progression backend** (XP/level ledger) is built in this wave;
  **Ranked is a visible LOCKED card** ("Season 1 — coming soon"), no fake
  backend.
- Visual direction: **night/frost evolved** — the layout becomes a game
  launcher, the palette stays the existing night/frost tokens.
- Execution in **2 waves**. Wave 1 (this spec): shell + progression + Home
  dashboard + Play hub. Wave 2 (next PR): Market, Clubhouse (rename from
  `/plaza`), Quests, Profile, Daily page restyle.

## Non-negotiables carried over

Server authoritative; every number the dashboard shows is real server state —
no invented values (Phase 8 honesty rules). Free-to-play copy, en+ko UI only,
English code/docs. Dependency rules unchanged; no new runtime dependencies.

## 1. GameShell (replaces `Header.tsx`)

New `src/components/shell/` owning app chrome, mounted from `app/layout.tsx`:

- **Desktop (≥lg)**: fixed left sidebar — logo on top; icon+label nav
  **HOME `/` · PLAY `/play` · QUESTS `/quests` · MARKET `/market` ·
  CLUBHOUSE `/plaza`** (react-icons, already a dependency); at the bottom a
  **PlayerChip**: avatar tint (existing `avatarTint.ts`), nickname, `Lv N`
  with a mini XP bar. The chip opens a menu: My Profile, wallet
  connect/disconnect (moved out of the old header), language toggle.
- **Mobile (<lg)**: bottom tab bar with the same 5 destinations; PlayerChip
  condenses into a top-right avatar button with the same menu.
- **Immersive match**: on `/play/match` the shell renders no chrome at all —
  the live match keeps its Phase 8 full-width layout untouched.
- The friends rail seen in the references is skipped — the friends feature
  does not exist yet (YAGNI).
- `Header.tsx` is deleted; nav strings move to the shell's i18n keys.

## 2. Progression backend (real, guest-friendly)

Keyed by the stable `accountId` from `identity:hello` — works for guests,
no wallet required.

- **`packages/engine`** (pure, zero deps): `progression/progression.ts` —
  constants `MATCH_PLAYED_XP = 20`, `MATCH_WON_XP = 60`, `LEVEL_XP = 150`
  (linear curve; tuning is a data change), and
  `levelForXp(xp) → { level, xpIntoLevel, xpForNextLevel }` with
  `level = floor(xp / LEVEL_XP) + 1`. Unit tests for boundaries (0, exactly
  one level, large values).
- **`apps/server`**: `api/progressionStore.ts`, mirroring `questStore.ts`
  exactly (Postgres when the pool is configured, in-memory fallback):
  table `progression(player_id uuid PRIMARY KEY REFERENCES players(id),
  xp int, season_points int, wins int, matches_played int)` — same
  `player_id` FK shape as `quest_progress`. Fold rules:
  - `match_played` → `+MATCH_PLAYED_XP` xp, `matches_played + 1`
  - `match_won` → `+MATCH_WON_XP` xp, `wins + 1`
  - quest completion → `+reward.xp` xp, `+reward.seasonPoints` season points
    (reusing the `ApplyEventResult.completed` list the quest store already
    returns — progression folds in the same pass as `emitQuestEvent` in
    `realtime/server.ts`, one shared call site).
- **HTTP**: `GET /progression/:playerId` → `ProgressionView` (below). Missing
  account = zeroed view (a brand-new player is level 1, not a 404).
- **`packages/protocol`**: `ProgressionView { xp, level, xpIntoLevel,
  xpForNextLevel, seasonPoints, wins, matchesPlayed }`.
- The bot's synthetic seat never writes progression (same guard the quest
  path already applies).

## 3. Home `/` — the dashboard

The nickname form and mode cards move out (to the Play hub). Home becomes:

- **Player banner**: greeting + nickname, level ring, XP progress bar
  (`xpIntoLevel / xpForNextLevel`), season points, W/L record — all from
  `GET /progression/:playerId` via a new `useProgression` hook (fetch on
  mount; no polling).
- **PLAY hero card**: the dominant element, links to `/play` (reuses the
  existing mode-card art style).
- **Daily Challenge card**: streak + today's played/unplayed state (existing
  `useDailyChallenge` data), links to `/daily`.
- **Quest snapshot**: the closest-to-complete active quests (existing
  `useQuests`), links to `/quests`.
- **Owned skills row**: existing `useSkillCatalog`/`useSkillOwnership`
  (wallet-linked only; guests see a "link a wallet" nudge), links to
  `/market`.
- **Daily leaderboard peek**: top entries from the existing
  `/daily/leaderboard` endpoint. (No global-leaderboard endpoint exists;
  nothing is invented.)

Guests with no nickname yet get the nickname prompt inline in the banner.

## 4. Play hub `/play` + match move `/play/match`

- The current `app/play/page.tsx` (the live room: lobby → draft → playing →
  finished) moves verbatim to `app/play/match/page.tsx`. Internal links and
  the room-code share URL update; `/play` reached with any legacy room param
  (`code`, `quick`, `bot`, `maxPlayers`) issues a client `router.replace` to
  `/play/match` preserving the query, so old shared links keep working.
- `/play` becomes the **Play hub**: nickname field (moved from the old home)
  plus four large mode cards reusing the existing art
  (`public/images/card/*.webp`):
  1. **Quick Match** — player-count picker (2–5), starts via `?quick=`
  2. **VS Bot** — difficulty picker (1–10), starts via `?bot=`
  3. **With Friends** — expands to: create room (size/mode/public), join by
     code, and the live room browser (the polling list moved from old home)
  4. **Ranked** — LOCKED card: dimmed art, lock badge, "Season 1 — coming
     soon" copy (en+ko). Not clickable into a match.
- All mode → `/play/match?…` param wiring is copied from the old home page
  (`?quick=`, `?bot=`, `?code=`, `?mode=&maxPlayers=&public=`), unchanged
  semantics.

## 5. Out of scope (wave 2, next PR)

Market, Clubhouse (route rename `/plaza` → `/clubhouse` + redirect), Quests
page, Profile page, Daily page restyle — all restyled to the shell's visual
language. Ranked rating backend is a later phase. Remotion asset generation
is available if wave 2 needs art the existing assets cannot cover.

## Testing

- Engine: `levelForXp` boundaries + constants (node --test).
- Server: progressionStore fold rules (in-memory), endpoint response shape,
  zeroed unknown account, bot-seat guard.
- Web: shell nav active-state, PlayerChip states (guest/no-nickname/wallet),
  Home renders each card from mocked data, Play hub legacy-param redirect
  logic (extracted as a pure function), Ranked card locked state.
- Gates: `pnpm turbo run lint typecheck test build`, `pnpm format:check`,
  `pnpm lang:check`. `apps/web/README.md` component/props table updated.

## Risks

- Moving the match page must not regress Phase 8: the move is file-relocation
  plus link updates only; the match component tree is not edited.
- Two data sources on Home (progression + daily + quests) — each card owns
  its loading/error state independently so one failing fetch never blanks
  the dashboard.
