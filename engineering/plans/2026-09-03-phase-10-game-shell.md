# Game Shell Revamp Wave 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the game app from website-shaped into a game launcher: left-sidebar shell, real XP/level progression backend, a Home dashboard, and a dedicated Play hub (live match moves to `/play/match`).

**Architecture:** Pure progression math lives in `packages/engine`; the server folds match/quest events into a `progressionStore` (Postgres + in-memory, mirroring `questStore`) at the existing `emitQuestEvent` call site and serves `GET /progression/:playerId`. The web app swaps `Header` for a `GameShell` (sidebar + mobile tab bar + PlayerChip), rebuilds Home as a dashboard, and moves mode selection to `/play` with the live match relocated to `/play/match`.

**Tech Stack:** TypeScript strict, Next.js 16 (App Router), Tailwind v4 tokens from `packages/ui/styles/theme.css` (night/frost), Socket.IO client (unchanged), `pg`, `node --test`.

**Spec:** `engineering/specs/2026-09-03-game-shell-revamp-design.md`

## Global Constraints

- Server authoritative: every number the UI shows is real server state; no invented values, no fake timers (Phase 8 honesty rules).
- Free-to-play, non-gambling copy. UI copy is `en` + `ko` only; code/comments/docs English. `pnpm lang:check` must stay green.
- No new runtime dependencies in any workspace. `packages/engine` keeps zero runtime deps (its one allowed dep is `@thebingofi/i18n`).
- Dependency rules (ESLint-enforced): apps import only `@thebingofi/*` packages; packages never import apps; no cross-workspace relative imports.
- XP constants (spec §2, verbatim): `MATCH_PLAYED_XP = 20`, `MATCH_WON_XP = 60`, `LEVEL_XP = 150`, `level = floor(xp / LEVEL_XP) + 1`.
- The live match component tree (Phase 8 juice) is relocated, never edited: `apps/web/src/app/play/page.tsx` moves verbatim except for updated import-free literals (`/play?` → `/play/match?` links elsewhere).
- Ranked is a LOCKED card — dimmed, lock badge, "Season 1 — coming soon" copy. It never starts a match and has no backend.
- New pages keep per-card loading/error isolation: one failed fetch never blanks the dashboard.
- The bot's synthetic seat never writes progression (inherit the existing bot-skip guard at the `emitQuestEvent` call sites).
- Nav labels/routes (spec §1): HOME `/` · PLAY `/play` · QUESTS `/quests` · MARKET `/market` · CLUBHOUSE `/plaza` (route rename to `/clubhouse` is wave 2).
- Korean copy: translate now, flag for native review (launch gate, CLAUDE.md).
- Update `apps/web/README.md` component/props table for every new/changed component.

---

### Task 1: Engine progression module

**Files:**
- Create: `packages/engine/src/progression/progression.ts`
- Create: `packages/engine/src/progression/progression.test.ts`
- Modify: `packages/engine/package.json` (add `"./progression": "./src/progression/progression.ts"` to `exports`)

**Interfaces:**
- Consumes: `GameEvent`, `QuestReward` from `../quest/index.ts` (existing).
- Produces (Task 2 relies on these exact names): `MATCH_PLAYED_XP`, `MATCH_WON_XP`, `LEVEL_XP`, `ProgressionState { xp, seasonPoints, wins, matchesPlayed }`, `EMPTY_PROGRESSION`, `LevelInfo { level, xpIntoLevel, xpForNextLevel }`, `levelForXp(xp: number): LevelInfo`, `applyProgression(state: ProgressionState, event: GameEvent, completedRewards: readonly QuestReward[]): ProgressionState`.

- [ ] **Step 1: Write the failing test** (`progression.test.ts`, `node:test` + `node:assert/strict`, same style as `quest/quest.test.ts`):

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyProgression,
  EMPTY_PROGRESSION,
  LEVEL_XP,
  levelForXp,
  MATCH_PLAYED_XP,
  MATCH_WON_XP,
} from "./progression.ts";

describe("levelForXp", () => {
  it("starts at level 1 with zero xp", () => {
    assert.deepEqual(levelForXp(0), { level: 1, xpIntoLevel: 0, xpForNextLevel: LEVEL_XP });
  });
  it("rolls to the next level exactly at the threshold", () => {
    assert.deepEqual(levelForXp(LEVEL_XP), { level: 2, xpIntoLevel: 0, xpForNextLevel: LEVEL_XP });
    assert.equal(levelForXp(LEVEL_XP - 1).level, 1);
  });
  it("is linear for large values", () => {
    assert.deepEqual(levelForXp(LEVEL_XP * 41 + 7), { level: 42, xpIntoLevel: 7, xpForNextLevel: LEVEL_XP });
  });
  it("clamps negatives and fractions defensively", () => {
    assert.equal(levelForXp(-50).level, 1);
    assert.equal(levelForXp(10.9).xpIntoLevel, 10);
  });
});

describe("applyProgression", () => {
  it("awards match_played xp and counts the match", () => {
    const next = applyProgression(EMPTY_PROGRESSION, { type: "match_played", playerId: "a" }, []);
    assert.deepEqual(next, { xp: MATCH_PLAYED_XP, seasonPoints: 0, wins: 0, matchesPlayed: 1 });
  });
  it("awards match_won xp and counts the win", () => {
    const next = applyProgression(EMPTY_PROGRESSION, { type: "match_won", playerId: "a" }, []);
    assert.deepEqual(next, { xp: MATCH_WON_XP, seasonPoints: 0, wins: 1, matchesPlayed: 0 });
  });
  it("adds completed quest rewards on any event", () => {
    const next = applyProgression(
      EMPTY_PROGRESSION,
      { type: "line_completed", playerId: "a", lineIndexes: [0] },
      [{ xp: 50, seasonPoints: 10 }, { xp: 100, seasonPoints: 20, cosmeticId: "frame_x" }],
    );
    assert.deepEqual(next, { xp: 150, seasonPoints: 30, wins: 0, matchesPlayed: 0 });
  });
  it("ignores event types with no direct award (skill_used, friend_invited)", () => {
    const next = applyProgression(EMPTY_PROGRESSION, { type: "skill_used", playerId: "a", effectType: "WILD_DAUB" }, []);
    assert.deepEqual(next, EMPTY_PROGRESSION);
  });
  it("never mutates its input", () => {
    const before = { ...EMPTY_PROGRESSION };
    applyProgression(EMPTY_PROGRESSION, { type: "match_won", playerId: "a" }, [{ xp: 1, seasonPoints: 1 }]);
    assert.deepEqual(EMPTY_PROGRESSION, before);
  });
});
```

- [ ] **Step 2: Run to verify it fails** — `pnpm --filter @thebingofi/engine test` → FAIL (module not found).

- [ ] **Step 3: Implement** (`progression.ts`):

```ts
/**
 * Player progression: XP, level curve, season points, W/L counters.
 * Pure math, no I/O - the server's progressionStore folds GameEvents
 * through applyProgression the same way questStore folds them through
 * quest/quest.ts's applyEvent (one source of truth for what a value means).
 *
 * Rewards are XP / season points / cosmetics ONLY - never money or tokens
 * (CLAUDE.md non-negotiables).
 */
import type { GameEvent, QuestReward } from "../quest/index.ts";

/** XP for finishing any match, win or lose. */
export const MATCH_PLAYED_XP = 20;
/** Additional XP for winning (a winner gets MATCH_PLAYED_XP + MATCH_WON_XP total per match). */
export const MATCH_WON_XP = 60;
/** XP per level - linear curve (level = floor(xp / LEVEL_XP) + 1); tuning is a data change. */
export const LEVEL_XP = 150;

export interface ProgressionState {
  readonly xp: number;
  readonly seasonPoints: number;
  readonly wins: number;
  readonly matchesPlayed: number;
}

export const EMPTY_PROGRESSION: ProgressionState = { xp: 0, seasonPoints: 0, wins: 0, matchesPlayed: 0 };

export interface LevelInfo {
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForNextLevel: number;
}

/** Level for a raw xp total. Negative/fractional xp is clamped/floored defensively (stores only ever hold ints). */
export function levelForXp(xp: number): LevelInfo {
  const clamped = Math.max(0, Math.floor(xp));
  return { level: Math.floor(clamped / LEVEL_XP) + 1, xpIntoLevel: clamped % LEVEL_XP, xpForNextLevel: LEVEL_XP };
}

/**
 * Folds one gameplay event (plus the rewards of any quests that event just
 * completed) into a progression state. Direct awards: match_played,
 * match_won. Everything else only contributes via quest rewards.
 */
export function applyProgression(
  state: ProgressionState,
  event: GameEvent,
  completedRewards: readonly QuestReward[],
): ProgressionState {
  let { xp, seasonPoints, wins, matchesPlayed } = state;
  if (event.type === "match_played") {
    xp += MATCH_PLAYED_XP;
    matchesPlayed += 1;
  } else if (event.type === "match_won") {
    xp += MATCH_WON_XP;
    wins += 1;
  }
  for (const reward of completedRewards) {
    xp += reward.xp;
    seasonPoints += reward.seasonPoints;
  }
  return { xp, seasonPoints, wins, matchesPlayed };
}
```

Add to `packages/engine/package.json` `exports` (after `"./quest"`): `"./progression": "./src/progression/progression.ts"`.

- [ ] **Step 4: Run tests** — `pnpm --filter @thebingofi/engine test` → PASS (existing 104 + new). Also `pnpm --filter @thebingofi/engine typecheck lint`.

- [ ] **Step 5: Commit** — `feat(engine): progression module (xp, level curve, event fold)`

---

### Task 2: Progression backend — protocol type, server store, schema, endpoint, realtime fold

**Files:**
- Create: `packages/protocol/src/progression.ts`
- Modify: `packages/protocol/src/index.ts` (add `export type * from "./progression.ts";`)
- Create: `apps/server/src/api/progressionStore.ts`
- Create: `apps/server/src/api/progressionStore.test.ts`
- Modify: `apps/server/src/db/schema.sql` (append `progression` table)
- Modify: `apps/server/src/api/http.ts` (route `GET /progression/:playerId`)
- Modify: `apps/server/src/api/http.test.ts` (endpoint tests)
- Modify: `apps/server/src/realtime/server.ts` (fold progression inside `emitQuestEvent`)

**Interfaces:**
- Consumes (Task 1): `applyProgression`, `EMPTY_PROGRESSION`, `levelForXp`, `ProgressionState` from `@thebingofi/engine/progression`; `GameEvent`, `QuestReward` from `@thebingofi/engine/quest`; the existing `questStore.recordEvent` result (`ApplyEventResult` — its `completed` array carries the newly-completed `QuestDef`s with `.reward`).
- Produces (Tasks 4–5 rely on): protocol `ProgressionView { xp, level, xpIntoLevel, xpForNextLevel, seasonPoints, wins, matchesPlayed }`; HTTP `GET /progression/:playerId` → `{ ok: true, data: ProgressionView }` (zeroed level-1 view for an unknown account, never 404).

- [ ] **Step 1: Protocol type** (`packages/protocol/src/progression.ts`):

```ts
/**
 * Player progression as served by GET /progression/:playerId (the URL
 * segment is the stable accountId, same convention as /quests/progress).
 * Level fields are derived server-side from engine progression's levelForXp
 * so every client renders the same curve.
 */
export interface ProgressionView {
  readonly xp: number;
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForNextLevel: number;
  readonly seasonPoints: number;
  readonly wins: number;
  readonly matchesPlayed: number;
}
```

- [ ] **Step 2: Failing store test** (`progressionStore.test.ts`; in-memory path — construct with explicit `undefined` pool like `questStore`'s selection contract):

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createProgressionStore } from "./progressionStore.ts";

describe("progressionStore (in-memory)", () => {
  it("returns EMPTY progression for an unknown player", async () => {
    const store = createProgressionStore(undefined);
    assert.deepEqual(await store.get("nobody"), { xp: 0, seasonPoints: 0, wins: 0, matchesPlayed: 0 });
  });

  it("folds match_played then match_won cumulatively per player", async () => {
    const store = createProgressionStore(undefined);
    await store.recordEvent({ type: "match_played", playerId: "p1" }, []);
    await store.recordEvent({ type: "match_won", playerId: "p1" }, []);
    assert.deepEqual(await store.get("p1"), { xp: 80, seasonPoints: 0, wins: 1, matchesPlayed: 1 });
    assert.deepEqual(await store.get("p2"), { xp: 0, seasonPoints: 0, wins: 0, matchesPlayed: 0 });
  });

  it("adds completed quest rewards", async () => {
    const store = createProgressionStore(undefined);
    await store.recordEvent({ type: "skill_used", playerId: "p1", effectType: "WILD_DAUB" }, [
      { xp: 50, seasonPoints: 10 },
    ]);
    assert.deepEqual(await store.get("p1"), { xp: 50, seasonPoints: 10, wins: 0, matchesPlayed: 0 });
  });
});
```

- [ ] **Step 3: Implement the store** (`progressionStore.ts`, mirroring `questStore.ts`'s two-backend pattern exactly — module doc explaining the mirror, load-fold-upsert on the pg path):

```ts
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import {
  applyProgression,
  EMPTY_PROGRESSION,
  type ProgressionState,
} from "@thebingofi/engine/progression";
import type { GameEvent, QuestReward } from "@thebingofi/engine/quest";

export interface ProgressionStore {
  /** A player's lifetime progression; EMPTY_PROGRESSION for an account with no rows yet. */
  get(playerId: string): Promise<ProgressionState>;
  /** Folds one GameEvent plus the rewards of quests that event just completed. Returns the new state. */
  recordEvent(event: GameEvent, completedRewards: readonly QuestReward[]): Promise<ProgressionState>;
}

function createInMemoryProgressionStore(): ProgressionStore {
  const byPlayer = new Map<string, ProgressionState>();
  return {
    async get(playerId) {
      return byPlayer.get(playerId) ?? EMPTY_PROGRESSION;
    },
    async recordEvent(event, completedRewards) {
      const next = applyProgression(byPlayer.get(event.playerId) ?? EMPTY_PROGRESSION, event, completedRewards);
      byPlayer.set(event.playerId, next);
      return next;
    },
  };
}

interface ProgressionRow {
  readonly xp: number;
  readonly season_points: number;
  readonly wins: number;
  readonly matches_played: number;
}

function createPostgresProgressionStore(pg: Pool): ProgressionStore {
  async function load(playerId: string): Promise<ProgressionState> {
    const result = await pg.query<ProgressionRow>(
      `SELECT xp, season_points, wins, matches_played FROM progression WHERE player_id = $1`,
      [playerId],
    );
    const row = result.rows[0];
    return row
      ? { xp: row.xp, seasonPoints: row.season_points, wins: row.wins, matchesPlayed: row.matches_played }
      : EMPTY_PROGRESSION;
  }
  return {
    get: load,
    async recordEvent(event, completedRewards) {
      const next = applyProgression(await load(event.playerId), event, completedRewards);
      await pg.query(
        `INSERT INTO progression (player_id, xp, season_points, wins, matches_played)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (player_id)
         DO UPDATE SET xp = EXCLUDED.xp, season_points = EXCLUDED.season_points,
                       wins = EXCLUDED.wins, matches_played = EXCLUDED.matches_played`,
        [event.playerId, next.xp, next.seasonPoints, next.wins, next.matchesPlayed],
      );
      return next;
    },
  };
}

/** Picks Postgres when `pg` (default: db/pool.ts's module-level pool) is set, else in-memory - same switch as questStore. */
export function createProgressionStore(pg: Pool | undefined = defaultPool): ProgressionStore {
  return pg ? createPostgresProgressionStore(pg) : createInMemoryProgressionStore();
}

const store = createProgressionStore();

export function getProgression(playerId: string): Promise<ProgressionState> {
  return store.get(playerId);
}

export function recordProgressionEvent(
  event: GameEvent,
  completedRewards: readonly QuestReward[],
): Promise<ProgressionState> {
  return store.recordEvent(event, completedRewards);
}
```

- [ ] **Step 4: Schema** — append to `apps/server/src/db/schema.sql` (idempotent, same commentary style):

```sql
-- Lifetime progression per stable account (see api/progressionStore.ts):
-- xp/level, season points, W/L counters. player_id references players(id) -
-- progression only ever accrues to a real account, same rule as
-- quest_progress above.
CREATE TABLE IF NOT EXISTS progression (
  player_id uuid PRIMARY KEY REFERENCES players(id),
  xp int NOT NULL,
  season_points int NOT NULL,
  wins int NOT NULL,
  matches_played int NOT NULL
);
```

- [ ] **Step 5: HTTP route** in `apps/server/src/api/http.ts`, after the `/quests/progress/` block, following its exact shape (import `getProgression` from `./progressionStore.ts`, `levelForXp` from `@thebingofi/engine/progression`, `ProgressionView` type from `@thebingofi/protocol`):

```ts
if (method === "GET" && pathname.startsWith("/progression/")) {
  // `:playerId` = the stable accountId, same convention as /quests/progress/.
  const playerId = decodeURIComponent(pathname.slice("/progression/".length));
  if (playerId.length === 0) throw new HttpError(400, "playerId is required", "INVALID_PAYLOAD");
  const state = await getProgression(playerId);
  const view: ProgressionView = { ...state, ...levelForXp(state.xp) };
  ok(res, view);
  return;
}
```

(Match the file's actual handler termination style — if sibling routes `return` after `ok(...)`, do the same; if they fall through, mirror that.)

- [ ] **Step 6: Endpoint tests** in `http.test.ts` (reuse its existing server-boot harness): GET `/progression/some-uuid` with no recorded events → `{ ok: true, data: { xp: 0, level: 1, xpIntoLevel: 0, xpForNextLevel: 150, seasonPoints: 0, wins: 0, matchesPlayed: 0 } }`; after `recordProgressionEvent({ type: "match_won", playerId: X }, [])` → xp 60, wins 1, level 1.

- [ ] **Step 7: Realtime fold** — in `apps/server/src/realtime/server.ts`'s `emitQuestEvent` (line ~488), after `const result = await recordEvent(event, dateISO);` add:

```ts
await recordProgressionEvent(
  event,
  result.completed.map((quest) => quest.reward),
);
```

(Verify `ApplyEventResult.completed` element type in `@thebingofi/engine/quest` — it is the completed quest defs; map to `.reward`.) This single call site inherits both existing guarantees: events already carry the stable accountId, and bot-seat events are already filtered before `emitQuestEvent` is reached — confirm that filter by reading the call sites at ~line 530 and ~585 and note the confirmation in the report.

- [ ] **Step 8: Realtime assertion** — extend the existing finished-match test in `realtime/realtime.test.ts` (or add a sibling) to assert progression after a completed VS Bot match: winner's account has `xp = MATCH_PLAYED_XP + MATCH_WON_XP` (plus any quest rewards its events completed — compute the expectation from `exampleQuests`, don't hardcode blindly) and the bot recorded nothing.

- [ ] **Step 9: Run** — `pnpm --filter @thebingofi/server test`, `pnpm --filter @thebingofi/protocol typecheck`, then `pnpm turbo run lint typecheck --filter=@thebingofi/server --filter=@thebingofi/protocol`.

- [ ] **Step 10: Commit** — `feat(server,protocol): progression store, schema, endpoint, realtime fold`

---

### Task 3: Match moves to /play/match; /play becomes the Play hub

**Files:**
- Move: `apps/web/src/app/play/page.tsx` → `apps/web/src/app/play/match/page.tsx` (`git mv`, content untouched)
- Create: `apps/web/src/app/play/page.tsx` (the hub)
- Create: `apps/web/src/lib/playHub.ts` + `apps/web/src/lib/playHub.test.ts`
- Modify: every builder of a `/play?...` link — find them all with `grep -rn '"/play' apps/web/src` (expect at least: `app/page.tsx` mode handlers, `components/Lobby.tsx` invite link, `lib/matchShare.ts` if it embeds a URL) → point at `/play/match?...`. The old home's links are rewired here and fully replaced in Task 5.
- Modify: `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/ko.ts` (new `playHub` section)
- Test: `apps/web/src/lib/playHub.test.ts` + component test for the Ranked locked card if the repo's page-test pattern supports it cheaply

**Interfaces:**
- Consumes: existing `useRoom` param contract on the match page (`?code= | ?quick= | ?bot= | ?mode=&maxPlayers=&public=`), `MODE_CARDS` art paths (`/images/card/vs-player.webp`, `vs-bot.webp`, `create-room.webp`, `open-room.webp`), `NicknameField`, `getStoredNickname`/`setStoredNickname`, `useRoom().listRooms`.
- Produces: `/play` = hub page; `/play/match` = live room; `legacyMatchQuery(params: URLSearchParams): string | null` in `lib/playHub.ts` (Tasks 4–5 link to `/play`).

- [ ] **Step 1: Failing test** (`playHub.test.ts`):

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { legacyMatchQuery } from "./playHub.ts";

describe("legacyMatchQuery", () => {
  it("forwards room params to /play/match preserving the full query", () => {
    assert.equal(legacyMatchQuery(new URLSearchParams("code=ABCD")), "/play/match?code=ABCD");
    assert.equal(legacyMatchQuery(new URLSearchParams("quick=3")), "/play/match?quick=3");
    assert.equal(legacyMatchQuery(new URLSearchParams("bot=7")), "/play/match?bot=7");
    assert.equal(
      legacyMatchQuery(new URLSearchParams("mode=standard&maxPlayers=4&public=1")),
      "/play/match?mode=standard&maxPlayers=4&public=1",
    );
  });
  it("returns null for a plain hub visit", () => {
    assert.equal(legacyMatchQuery(new URLSearchParams("")), null);
    assert.equal(legacyMatchQuery(new URLSearchParams("utm_source=x")), null);
  });
});
```

- [ ] **Step 2: Implement** (`lib/playHub.ts`):

```ts
/**
 * Legacy-link forwarding: before wave 1 the live room lived at /play
 * itself, so shared invite links look like /play?code=XXXX. The hub page
 * forwards any visit carrying a room-entry param to /play/match with the
 * query intact, so every previously shared link keeps working.
 */
const ROOM_ENTRY_PARAMS = ["code", "quick", "bot", "maxPlayers"] as const;

export function legacyMatchQuery(params: URLSearchParams): string | null {
  const isRoomEntry = ROOM_ENTRY_PARAMS.some((key) => params.get(key) !== null);
  if (!isRoomEntry) return null;
  return `/play/match?${params.toString()}`;
}
```

- [ ] **Step 3: Move the match page** — `git mv apps/web/src/app/play/page.tsx apps/web/src/app/play/match/page.tsx`. Do not edit its component tree; only adjust its own header-comment path references if any mention `app/play/page.tsx`.

- [ ] **Step 4: Build the hub page** (`app/play/page.tsx`, client component). Layout:
  - On mount: `const legacy = legacyMatchQuery(searchParams)` (via `useSearchParams` under the same Suspense pattern the match page uses) → if non-null, `router.replace(legacy)` and render nothing else.
  - Nickname block on top (port `NicknameField` + stored-nickname handling from the old home page).
  - A 2×2 (1-col on mobile) grid of large mode cards using the existing art: **Quick Match** (player-count segmented 2–5 → push `/play/match?quick=N`), **VS Bot** (level slider/segmented 1–10, default 3 → `/play/match?bot=N`), **With Friends** (expands: create room size/mode/public → `/play/match?mode=&maxPlayers=&public=`; join by code input → `/play/match?code=X`; the live room-browser list with its 10s poll + manual refresh, joining via `/play/match?code=`), and **Ranked** — locked: art dimmed (`opacity-40 grayscale`), lock badge icon, copy `playHub.rankedLocked`; the card is not interactive (`aria-disabled`, no navigation).
  - Port the option-modal interaction style from the old home (mode card opens its options as a Dialog with the card art as backdrop) — reuse `Dialog`.
- [ ] **Step 5: i18n** — add to `en.ts` a `playHub` section (and mirrored `ko`):

```ts
playHub: {
  title: "Choose your game",
  subtitle: "Pick a mode and jump in.",
  rankedTitle: "Ranked",
  rankedLocked: "Season 1 — coming soon",
  withFriends: "With Friends",
  createTab: "Create room",
  joinTab: "Join with code",
  browserTab: "Open rooms",
},
```

ko (flag for native review in the PR body): `title: "게임을 선택하세요"`, `subtitle: "모드를 골라 바로 시작하세요."`, `rankedTitle: "랭크"`, `rankedLocked: "시즌 1 — 곧 공개됩니다"`, `withFriends: "친구와 함께"`, `createTab: "방 만들기"`, `joinTab: "코드로 참가"`, `browserTab: "공개 방"`. Reuse the existing `landing.*` keys for labels that already exist (quickMatch, vsBot, player-count strings, room browser strings) rather than duplicating them.

- [ ] **Step 6: Update `/play?` link builders** — run `grep -rn '"/play' apps/web/src` and update every room-entry link to `/play/match` (Lobby invite/share URL, matchShare if applicable, old home handlers). The nav/header "Play" link target stays `/play` (it now means the hub).
- [ ] **Step 7: Run** — `pnpm --filter @thebingofi/web test && pnpm --filter @thebingofi/web typecheck lint && pnpm lang:check`. Manually verify with `pnpm --filter @thebingofi/web dev`: `/play` shows the hub; `/play?code=XXXX` forwards; a full VS Bot match still plays at `/play/match?bot=3`.
- [ ] **Step 8: Commit** — `feat(web): /play hub with locked Ranked; live match moves to /play/match`

---

### Task 4: GameShell — sidebar, mobile tab bar, PlayerChip (Header removed)

**Files:**
- Create: `apps/web/src/components/shell/GameShell.tsx`
- Create: `apps/web/src/components/shell/PlayerChip.tsx`
- Create: `apps/web/src/hooks/useProgression.ts`
- Modify: `apps/web/src/lib/api.ts` (add `getProgression`)
- Modify: `apps/web/src/app/layout.tsx` (mount GameShell instead of Header + content wrapper)
- Delete: `apps/web/src/components/Header.tsx`
- Modify: `apps/web/src/i18n/en.ts` / `ko.ts` (`shell` section; migrate the old header's nav/wallet keys)
- Test: `apps/web/src/components/shell/shell.test.tsx` (or the repo's established component-test pattern/location — follow how existing component tests are organized)

**Interfaces:**
- Consumes: `ProgressionView` + `GET /progression/:playerId` (Task 2), `useStoredAccountId`, `useWallet`, `useLocale`/`setLocale`, `avatarTint`, `Logo` from `@thebingofi/ui`, `getStoredNickname`.
- Produces: `useProgression(): { progression: ProgressionView | null, error: UiError | null }` (Task 5 consumes); `GameShell` as the single chrome owner mounted in `layout.tsx`.

- [ ] **Step 1: API + hook.** `lib/api.ts`:

```ts
export function getProgression(playerId: string): Promise<ApiResult<ProgressionView>> {
  return request(`/progression/${encodeURIComponent(playerId)}`);
}
```

(Import `ProgressionView` from `@thebingofi/protocol`; match the file's existing `request` helper name/shape exactly.) `hooks/useProgression.ts` follows `useQuests`' pattern: `useStoredAccountId()`; no accountId → `progression` stays a local zeroed view `{ xp: 0, level: 1, xpIntoLevel: 0, xpForNextLevel: 150, seasonPoints: 0, wins: 0, matchesPlayed: 0 }` (a brand-new guest genuinely is level 1 — honest, not invented); with an accountId, fetch once on mount.
- [ ] **Step 2: GameShell.** Client component reading `usePathname()`:
  - `pathname.startsWith("/play/match")` → render `{children}` only (immersive match, zero chrome).
  - Desktop (`lg:`): fixed left sidebar (~`w-56`), night-soft surface with a frost hairline border: `Logo` at top; nav list from a local `NAV_ITEMS` (HOME `/`, PLAY `/play`, QUESTS `/quests`, MARKET `/market`, CLUBHOUSE `/plaza` — icons from `react-icons/lu`: `LuHouse, LuGamepad2, LuScrollText, LuStore, LuUsersRound`); active item = glacier fill + `aria-current="page"`; `PlayerChip` pinned at the bottom. Content area gets `lg:pl-56`.
  - Mobile: fixed bottom tab bar (5 icon+label tabs, `pb-[env(safe-area-inset-bottom)]`), PlayerChip as a compact top-right floating avatar button. Content bottom padding clears the bar.
  - Active-state rule: exact match for `/`, `startsWith` for the rest (`/play/match` is unreachable here — chrome is off).
- [ ] **Step 3: PlayerChip.** Ports the old Header's wallet menu wholesale (open/close/Escape/outside-click behavior, connect/disconnect, My Profile link, locale toggle) and adds identity: avatar disc (`avatarTint(accountId ?? nickname)`), nickname (fallback copy `shell.guest`), `Lv {level}` and a 2px XP bar (`width: xpIntoLevel/xpForNextLevel`). Data via `useProgression`.
- [ ] **Step 4: Layout swap.** In `app/layout.tsx`: replace `<Header />` + the `max-w-6xl` wrapper with `<GameShell>{children}</GameShell>`; the shell owns content padding/width now (keep a `max-w-6xl` inner container for pages so existing page layouts don't reflow badly). Background art block stays as is. Delete `components/Header.tsx`; move any still-used i18n keys into the new `shell` section (en+ko), delete orphaned ones.
- [ ] **Step 5: i18n.** `shell: { home: "Home", play: "Play", quests: "Quests", market: "Market", clubhouse: "Clubhouse", guest: "Guest", level: "Lv {level}", myProfile: ..., connect: ..., disconnect: ... }` — reuse/migrate existing header strings where they exist; ko: `홈 / 플레이 / 퀘스트 / 마켓 / 클럽하우스 / 게스트 / Lv {level}`.
- [ ] **Step 6: Tests.** Component tests (existing repo pattern): nav renders 5 items with correct hrefs; active state on `/quests`; shell renders no nav on `/play/match`; PlayerChip shows `Lv 1` zeroed for a guest and `Lv 3` for a mocked `ProgressionView` (xp 320).
- [ ] **Step 7: Run** — `pnpm --filter @thebingofi/web test typecheck lint && pnpm lang:check`; dev-server sanity pass on desktop + narrow viewport.
- [ ] **Step 8: Commit** — `feat(web): GameShell sidebar/tab-bar chrome with PlayerChip; Header removed`

---

### Task 5: Home dashboard

**Files:**
- Rewrite: `apps/web/src/app/page.tsx` (dashboard; all room-mode UI is gone — it lives in `/play` since Task 3)
- Create: `apps/web/src/components/home/PlayerBanner.tsx`, `apps/web/src/components/home/DashboardCards.tsx` (split further if a file grows past ~250 lines)
- Modify: `apps/web/src/i18n/en.ts` / `ko.ts` (`home` section)
- Modify: `apps/web/README.md` (component/props table for every new shell/home component + the play-hub/match route change)
- Test: component tests per the repo's established pattern

**Interfaces:**
- Consumes: `useProgression` (Task 4), `useDailyChallenge`, `useQuests`, `useSkillCatalog` + `useSkillOwnership` + `useWallet`, `getDailyLeaderboard` from `lib/api.ts`, existing card art `/images/card/*.webp`.
- Produces: the shipped Home dashboard.

- [ ] **Step 1: Page composition** (server data all client-fetched via existing hooks; each card isolates its own loading/error — a failed fetch renders that card's compact error state, never blanks siblings):
  - **PlayerBanner** (full width): greeting (`home.greeting` with nickname or guest), level ring (SVG circle, stroke-dasharray from `xpIntoLevel/xpForNextLevel`), XP bar with `{xpIntoLevel}/{xpForNextLevel} XP`, season points chip, `W {wins} · P {matchesPlayed}` record. Guest without a nickname: inline `NicknameField` prompt in the banner.
  - **PLAY hero card** (dominant, links `/play`): art `/images/card/vs-player.webp`, oversized `font-display` "PLAY" + `home.playCta`.
  - **Daily Challenge card** (links `/daily`): streak + played/unplayed today from `useDailyChallenge`.
  - **Quest snapshot** (links `/quests`): top 3 active quests sorted closest-to-complete (`count/target` desc, incomplete only) with mini progress bars.
  - **Owned skills row** (links `/market`): wallet linked → owned skill cards (reuse `SkillMedia`/tier badge); guest → `home.linkWalletNudge`.
  - **Daily leaderboard peek** (links `/daily`): top 5 from `getDailyLeaderboard()`.
  - Grid: mobile 1-col stack in the order above; `lg:` = banner full-width, then a 12-col grid (hero 7 + daily 5, quests 5 + skills 7, leaderboard full or 5 — implementer's judgment within the night/frost card language: `bg-night-soft`/frost borders, `font-display` headings, 10px tracked uppercase micro-labels).
- [ ] **Step 2: i18n** — `home` section en+ko: `greeting` ("Welcome back, {name}" / "{name}님, 어서 오세요"), `guestGreeting`, `playCta` ("Jump into a match" / "바로 대전 시작"), `daily`, `dailyDone`, `dailyStreak` ("{n}-day streak" / "{n}일 연속"), `quests`, `skills`, `linkWalletNudge` ("Link a wallet to own skills" / "지갑을 연결하고 스킬을 소유하세요"), `leaderboard`, `seasonPoints` ("Season points" / "시즌 포인트"), `record`. Delete the old `landing.*` keys that only served the removed home mode-cards **if** Task 3's hub no longer uses them (grep first).
- [ ] **Step 3: Tests** — PlayerBanner renders level/XP from a mocked `ProgressionView` and the nickname prompt for a guest; quest snapshot picks the 3 closest-to-complete; each card's error state renders in isolation (mock one hook failing, assert siblings render).
- [ ] **Step 4: README** — update `apps/web/README.md` tables (new `shell/` + `home/` components, route map `/play` hub + `/play/match`).
- [ ] **Step 5: Run** — `pnpm --filter @thebingofi/web test typecheck lint && pnpm lang:check`; dev-server visual pass (desktop + mobile widths).
- [ ] **Step 6: Commit** — `feat(web): Home is a game dashboard (progression banner, hero, daily/quests/skills/leaderboard)`

---

### Final verification (before the whole-branch review)

- `pnpm turbo run lint typecheck test build` — all workspaces green.
- `pnpm format:check`, `pnpm lang:check`.
- Manual smoke: guest flow (no wallet): Home shows Lv 1 banner → Play hub → VS Bot match at `/play/match?bot=3` plays with full Phase 8 juice → finishing it updates Home's XP (fetch on mount) — confirms the end-to-end progression loop.
- Legacy link `/play?code=` forwards.
