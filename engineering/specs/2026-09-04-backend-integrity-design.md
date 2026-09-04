# Phase 13 — Backend Integrity (Server Streak + Store Hardening)

Date: 2026-09-04 · Branch: `phase-13/backend-integrity` · Follows: phase 12 (PR #27)

The launcher now shows progression, daily streaks, and leaderboards — but
two integrity gaps remain, both ledgered as follow-ups by earlier reviews:
the daily STREAK is a per-browser localStorage record (honest but lost
across devices), and the Postgres stores (`quest_progress`, `progression`)
use unguarded read-then-write folds that can lose updates under concurrent
writes for the same account. This phase moves the streak server-side and
hardens both stores, plus one small web rider (market error copy through
the localizer).

## Non-negotiables carried over

Server authoritative; no invented numbers (a guest with no accountId keeps
the existing local streak — genuinely theirs, per-browser by nature). UI
copy en+ko only; English code/docs. No new dependencies. Engine stays pure
(zero I/O). `:playerId` URL segments stay UUID-guarded. In-memory backends
keep exact parity of meaning with Postgres ones.

## 1. Server-side daily streak

- **Engine** (`packages/engine/src/daily/`): pure
  `streakFromDates(playedDates: readonly string[], todayISO: string): { playedToday: boolean; streak: number }`
  — same semantics the client shipped (UTC calendar, consecutive days;
  yesterday's play keeps the streak alive, a full missed day resets to 0;
  duplicate dates tolerated). This becomes the single source of truth for
  what "streak" means.
- **Store** (`apps/server/src/api/dailyLeaderboard.ts`): `LeaderboardStore`
  gains `getPlayedDates(playerId: string): Promise<string[]>`.
  - Postgres: `SELECT DISTINCT date FROM daily_scores WHERE player_id = $1`
    (no schema change — the dates are already there).
  - In-memory: `submitScore` additionally records
    `datesByPlayer: Map<accountId, Set<dateISO>>` when the submission
    carries an accountId (today it drops the accountId entirely — that gap
    is exactly why the in-memory path can't answer streaks now).
- **HTTP**: `GET /daily/streak/:playerId` (UUID-guarded like its siblings)
  → `{ ok: true, data: DailyStreakResponse }` where protocol
  `DailyStreakResponse = { playedToday: boolean; streak: number }`, derived
  as `streakFromDates(await getPlayedDates(id), todayUTC)`. Unknown account
  = `{ playedToday: false, streak: 0 }` (never 404). Documented in API.md.
- **Web** (`useDailyChallenge` + the Daily cards): when a stored accountId
  exists, fetch the server streak and PREFER it; guests (no accountId) keep
  the local record exactly as today. The local record keeps advancing in
  both cases (it is the guest fallback and harms nothing). No copy changes.

## 2. Store hardening

- **`progressionStore` (pg path)**: replace load-fold-upsert with ONE
  atomic statement. The fold's deltas are state-independent —
  `applyProgression(EMPTY_PROGRESSION, event, rewards)` IS the delta — so:
  `INSERT ... VALUES (delta) ON CONFLICT (player_id) DO UPDATE SET
  xp = progression.xp + EXCLUDED.xp, ...` with `RETURNING` supplying the
  new state. Lost-update window eliminated without locks. In-memory path
  unchanged (single-threaded fold is already atomic per event loop).
- **`questStore` (pg path)**: the fold genuinely depends on current rows
  (`applyEvent` reads progress), so wrap load-fold-upsert in a transaction:
  `pool.connect()` → `BEGIN` → `SELECT ... FOR UPDATE` (player's rows) →
  fold → upserts → `COMMIT`, `ROLLBACK` + rethrow on error, `release` in
  `finally`. Interface unchanged; in-memory path unchanged.
- Tests: the stores' behavior contracts already have coverage; add a pg-
  path unit test ONLY if the existing test harness exercises pg (it does
  not — pg tests are opt-in integration); otherwise the guarantee is
  documented at the query site and the existing in-memory suites plus
  typecheck gate the refactor. The realtime end-to-end progression test
  must stay green untouched.

## 3. Web rider — market error copy through the localizer

`apps/web/src/app/market/page.tsx` renders `{t.error}: {catalog.error}`
(raw English hook strings) where clubhouse/daily route through
`errorMessage()`. Route market's catalog/sales error lines the same way if
the hooks expose `UiError`-shaped errors; if those hooks only expose plain
strings, convert their error state to `UiError` shape ONLY if it is a
type-level change with no behavior shift — otherwise leave the strings and
record why in the report. No new copy keys expected.

## Out of scope (recorded)

Ranked rating backend (Season 1) — the next big feature phase, not an
integrity fix. DraftBoard `/daily` HALL variant. Railway redeploy is a
user-side action (production still serves a pre-`/progression` build).

## Testing

Engine: `streakFromDates` boundaries (empty, today only, yesterday chain,
gap resets, duplicates, unordered input). Server: `getPlayedDates`
in-memory parity, `/daily/streak` endpoint (guest zero, played-today,
chain), UUID guard; existing suites untouched and green. Web: hook
preference logic extracted pure (`node --test`) — server streak wins when
present, local record otherwise. Gates: full turbo + format + lang; totals
refreshed at the end.

## Risks

- The two streak implementations (engine vs web lib) must agree — the
  engine fn is tested against the same cases the web lib's tests pin, and
  the web keeps its lib only as the guest fallback.
- `FOR UPDATE` ordering: lock rows per player in one statement to avoid
  deadlocks between concurrent events for the same player.
