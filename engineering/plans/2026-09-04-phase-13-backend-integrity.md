# Phase 13 Backend Integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the daily streak server-side (engine-pure semantics, account-keyed endpoint, web prefers it) and eliminate the Postgres stores' lost-update windows; plus route market error copy through the localizer.

**Architecture:** Pure `streakFromDates` in `packages/engine/daily`; `LeaderboardStore.getPlayedDates` on both backends; `GET /daily/streak/:playerId`; web hook prefers the server streak when an accountId exists. `progressionStore` pg path becomes one atomic delta-upsert (deltas via `applyProgression(EMPTY_PROGRESSION, …)`); `questStore` pg path wraps its fold in a `FOR UPDATE` transaction.

**Tech Stack:** TypeScript strict, `node --test`, `pg` (no ORM), Next.js 16.

**Spec:** `engineering/specs/2026-09-04-backend-integrity-design.md` (binding).

## Global Constraints

- Engine stays pure (zero I/O); the engine `streakFromDates` is the single source of truth for streak semantics (UTC calendar; yesterday keeps the streak alive; a full missed day → 0; duplicates/unordered input tolerated).
- `:playerId` UUID-guarded via the existing `requirePlayerId` helper; unknown account → zeroed response, never 404.
- Guests (no accountId) keep the existing localStorage streak exactly as today — the web change is a PREFERENCE for the server value when an accountId exists, never a removal of the fallback.
- In-memory backends keep parity of meaning with Postgres; interfaces change only as the spec names (`getPlayedDates`).
- No new dependencies; UI copy en+ko only (no new keys expected); English code/comments; `pnpm lang:check`/`format:check` green; existing suites stay green (realtime progression e2e untouched).
- Update `apps/server/API.md` for the new endpoint; refresh the three test-totals lines once at the end.

---

### Task 1: Engine `streakFromDates` + protocol type

**Files:**
- Create: `packages/engine/src/daily/streak.ts` + `streak.test.ts`
- Modify: `packages/engine/src/daily/index.ts` (add `export * from "./streak.ts";`)
- Modify: `packages/protocol/src/protocol.ts` OR a sibling file per the file's organization (add `DailyStreakResponse`) + `packages/protocol/src/index.ts` if a new file

**Interfaces:**
- Produces (Tasks 2–3 rely on): `streakFromDates(playedDates: readonly string[], todayISO: string): DailyStreakStatus` where `DailyStreakStatus = { readonly playedToday: boolean; readonly streak: number }`; protocol `DailyStreakResponse { readonly playedToday: boolean; readonly streak: number }`.

- [ ] **Step 1: Failing tests** (`streak.test.ts`, node:test):

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { streakFromDates } from "./streak.ts";

describe("streakFromDates", () => {
  it("is zero for no plays", () => {
    assert.deepEqual(streakFromDates([], "2026-09-04"), { playedToday: false, streak: 0 });
  });
  it("counts a single play today", () => {
    assert.deepEqual(streakFromDates(["2026-09-04"], "2026-09-04"), { playedToday: true, streak: 1 });
  });
  it("counts consecutive days ending today", () => {
    assert.deepEqual(streakFromDates(["2026-09-02", "2026-09-03", "2026-09-04"], "2026-09-04"), {
      playedToday: true,
      streak: 3,
    });
  });
  it("keeps yesterday's streak alive without today's play", () => {
    assert.deepEqual(streakFromDates(["2026-09-02", "2026-09-03"], "2026-09-04"), {
      playedToday: false,
      streak: 2,
    });
  });
  it("resets after a full missed day", () => {
    assert.deepEqual(streakFromDates(["2026-09-01", "2026-09-02"], "2026-09-04"), {
      playedToday: false,
      streak: 0,
    });
  });
  it("ignores a gap deeper in history", () => {
    assert.deepEqual(streakFromDates(["2026-08-30", "2026-09-03", "2026-09-04"], "2026-09-04"), {
      playedToday: true,
      streak: 2,
    });
  });
  it("tolerates duplicates and unordered input", () => {
    assert.deepEqual(streakFromDates(["2026-09-04", "2026-09-03", "2026-09-04", "2026-09-03"], "2026-09-04"), {
      playedToday: true,
      streak: 2,
    });
  });
  it("crosses month boundaries in UTC", () => {
    assert.deepEqual(streakFromDates(["2026-08-31", "2026-09-01"], "2026-09-01"), {
      playedToday: true,
      streak: 2,
    });
  });
});
```

- [ ] **Step 2: Implement** (`streak.ts`):

```ts
/**
 * Daily-streak semantics, server-side source of truth (spec 2026-09-04 §1).
 * Mirrors the client's original lib/homeDashboard.ts rules: UTC calendar
 * (the daily seed's calendar), yesterday's play keeps a streak alive, a
 * full missed day resets it. Pure - the caller supplies the played dates
 * and today's ISO date.
 */
export interface DailyStreakStatus {
  readonly playedToday: boolean;
  readonly streak: number;
}

/** The ISO date one day before `date`, in UTC. */
function previousDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export function streakFromDates(playedDates: readonly string[], todayISO: string): DailyStreakStatus {
  const played = new Set(playedDates);
  const playedToday = played.has(todayISO);
  // The chain is anchored at today (if played) or yesterday (grace day) -
  // anything older than an unplayed yesterday is a broken streak.
  let cursor = playedToday ? todayISO : previousDay(todayISO);
  let streak = 0;
  while (played.has(cursor)) {
    streak += 1;
    cursor = previousDay(cursor);
  }
  return { playedToday, streak };
}
```

- [ ] **Step 3: Protocol** — add `DailyStreakResponse { playedToday: boolean; streak: number }` beside the other daily HTTP response types (find `DailyPlayResponse`/`DailyTodayResponse`'s home and match its doc style).
- [ ] **Step 4: Run** — `pnpm --filter @thebingofi/engine test typecheck lint`, `pnpm --filter @thebingofi/protocol typecheck`, `pnpm format:check`.
- [ ] **Step 5: Commit** — `feat(engine,protocol): pure daily streak semantics + DailyStreakResponse`

---

### Task 2: Server — played-dates, streak endpoint, store hardening

**Files:**
- Modify: `apps/server/src/api/dailyLeaderboard.ts` (`getPlayedDates` on the interface + both backends; in-memory `submitScore` records `datesByPlayer` when accountId present)
- Modify: `apps/server/src/api/http.ts` (route `GET /daily/streak/:playerId` via `requirePlayerId`)
- Modify: `apps/server/src/api/progressionStore.ts` (pg path → atomic delta upsert with `RETURNING`)
- Modify: `apps/server/src/api/questStore.ts` (pg path → transaction with `SELECT ... FOR UPDATE`)
- Modify: `apps/server/API.md` (new endpoint, sibling style)
- Test: `apps/server/src/api/http.test.ts` (+ store tests where the in-memory path is exercised)

**Interfaces:**
- Consumes (Task 1): `streakFromDates`, `DailyStreakResponse`; existing `requirePlayerId`, `applyProgression`/`EMPTY_PROGRESSION`.
- Produces (Task 3): `GET /daily/streak/:playerId` → `{ ok: true, data: DailyStreakResponse }`; unknown account `{ playedToday: false, streak: 0 }`.

- [ ] **Step 1: Failing endpoint tests** in `http.test.ts`: unknown UUID → `{ playedToday: false, streak: 0 }`; after two consecutive-day `submitScore` calls with an accountId (use the store handle the harness exposes; submit for yesterday and today around a fixed date param — the endpoint takes today from the server clock, so either inject dates relative to `new Date()`'s UTC date or, if the route supports a `?date=` test hook like `/daily/today` does, mirror that pattern — read how `/daily/today` handles `parseDateParam` and reuse it so tests are deterministic) → `{ playedToday: true, streak: 2 }`; non-UUID → 400 `INVALID_PAYLOAD`; a guest submission (no accountId) contributes no dates.
- [ ] **Step 2: `getPlayedDates`** — interface + pg (`SELECT DISTINCT date FROM daily_scores WHERE player_id = $1`) + in-memory (`datesByPlayer` map fed by `submitScore` only when `entry.accountId` is set; returns `[]` otherwise). Keep the nickname-keyed leaderboard behavior untouched.
- [ ] **Step 3: Route** — mirror `/progression/`'s shape: `requirePlayerId`, `const dates = await getPlayedDates(playerId)`, today = the same date-resolution `/daily/today` uses (`parseDateParam` with optional `?date=` if that is its existing pattern — otherwise UTC today), `ok(res, streakFromDates(dates, today) satisfies DailyStreakResponse)`.
- [ ] **Step 4: progressionStore atomic upsert** — pg `recordEvent` becomes:

```ts
async recordEvent(event, completedRewards) {
  // applyProgression against EMPTY is exactly the event's delta - the fold
  // is state-independent additions, so one atomic upsert replaces the old
  // read-then-write (which could lose concurrent updates for one account).
  const delta = applyProgression(EMPTY_PROGRESSION, event, completedRewards);
  const result = await pg.query<ProgressionRow>(
    `INSERT INTO progression (player_id, xp, season_points, wins, matches_played)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (player_id)
     DO UPDATE SET xp = progression.xp + EXCLUDED.xp,
                   season_points = progression.season_points + EXCLUDED.season_points,
                   wins = progression.wins + EXCLUDED.wins,
                   matches_played = progression.matches_played + EXCLUDED.matches_played
     RETURNING xp, season_points, wins, matches_played`,
    [event.playerId, delta.xp, delta.seasonPoints, delta.wins, delta.matchesPlayed],
  );
  const row = result.rows[0]!;
  return { xp: row.xp, seasonPoints: row.season_points, wins: row.wins, matchesPlayed: row.matches_played };
},
```

- [ ] **Step 5: questStore transaction** — pg `recordEvent`: `const client = await pg.connect()` → `BEGIN` → `SELECT ... FOR UPDATE` (the player's `quest_progress` rows) → fold via `applyEvent` → the existing per-entry upserts on `client` → `COMMIT`; `ROLLBACK` + rethrow in catch; `client.release()` in finally. `getProgress` stays on the pool.
- [ ] **Step 6: Run** — `pnpm --filter @thebingofi/server test typecheck lint`, `pnpm --filter @thebingofi/protocol typecheck`, `pnpm format:check`; note in the report that pg paths are exercised only by the opt-in integration suite (existing repo stance) and the in-memory suites cover the contracts.
- [ ] **Step 7: Commit** — `feat(server): daily streak endpoint; atomic progression upsert; quest fold transaction`

---

### Task 3: Web — prefer the server streak; market error copy rider

**Files:**
- Modify: `apps/web/src/lib/api.ts` (`getDailyStreak(playerId)`)
- Modify: `apps/web/src/hooks/useDailyChallenge.ts` (fetch server streak when a stored accountId exists; expose one resolved streak status)
- Create: `apps/web/src/lib/dailyStreakSource.ts` + `.test.ts` (pure preference rule)
- Modify: `apps/web/src/components/home/DashboardCards.tsx` + `apps/web/src/app/daily/page.tsx` ONLY as needed to consume the hook's resolved value (display unchanged)
- Modify: `apps/web/src/app/market/page.tsx` (error lines through `errorMessage()` — spec §3's conditions)
- Modify: `apps/web/README.md` (touched rows)

**Interfaces:**
- Consumes: `DailyStreakResponse` + endpoint (Task 2), `dailyStreakStatus`/local record (existing), `useStoredAccountId`/`getStoredAccountId` per the hook's existing pattern, `errorMessage` from `@/i18n/errors`.
- Produces: `resolveStreak(server: DailyStreakResponse | null, local: { playedToday: boolean; streak: number }): { playedToday: boolean; streak: number; source: "server" | "local" }`.

- [ ] **Step 1: Failing tests** (`dailyStreakSource.test.ts`): server value present → returned with `source: "server"` (even when zeros — a real server zero beats a local guess for an account); `null` server (guest or fetch failed) → local with `source: "local"`.
- [ ] **Step 2: Implement + wire** — `resolveStreak` as specified; `useDailyChallenge` fetches `getDailyStreak(accountId)` on mount when an accountId exists (same opportunistic-accountId pattern the hook already uses for `play`), holds it as `DailyStreakResponse | null`, and exposes the resolved status; the local record keeps advancing on accepted plays exactly as today. Cards consume the resolved value — no visual change.
- [ ] **Step 3: Market rider** — route the catalog/sales error lines through `errorMessage()` per spec §3 (check the hooks' error shapes first; leave-and-document if conversion isn't a pure type-level change).
- [ ] **Step 4: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm lang:check`, `pnpm format:check`; dev-server: guest daily card unchanged; with a local server + an account that played, the card reflects the server streak.
- [ ] **Step 5: Commit** — `feat(web): prefer the server daily streak; market errors localized`

---

### Final verification (before the whole-branch review)

- Refresh the three test-totals lines (CLAUDE.md, root README, apps/web README) in one docs commit.
- `pnpm turbo run lint typecheck test build`; `pnpm format:check`; `pnpm lang:check`.
- Manual smoke: `/daily/streak/<uuid>` zeroed for unknown; end-to-end: play today's daily with an accountId locally → Home daily card shows the server-derived streak.
