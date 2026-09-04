/**
 * In-memory LeaderboardStore behavior. The Postgres backend is exercised
 * only by the opt-in integration suite (`pnpm --filter @thebingofi/server
 * test:db`), so these tests pin the contract both backends must honor -
 * see dailyLeaderboard.ts's doc for where the two deliberately differ.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLeaderboardStore } from "./dailyLeaderboard.ts";

describe("dailyLeaderboard (in-memory)", () => {
  it("returns no played dates for an unknown account", async () => {
    const store = createLeaderboardStore(undefined);
    assert.deepEqual(await store.getPlayedDates("550e8400-e29b-41d4-a716-446655440000"), []);
  });

  it("records one date per accountId submission, deduplicated", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", { nickname: "Alice", score: 800, callsToBingo: 18, accountId: "acc-1" });
    await store.submitScore("2026-08-01", { nickname: "Alice", score: 900, callsToBingo: 17, accountId: "acc-1" });
    await store.submitScore("2026-08-02", { nickname: "Alice", score: 700, callsToBingo: 20, accountId: "acc-1" });

    const dates = await store.getPlayedDates("acc-1");
    assert.deepEqual([...dates].sort(), ["2026-08-01", "2026-08-02"]);
  });

  it("keeps accounts separate", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", { nickname: "Alice", score: 800, callsToBingo: 18, accountId: "acc-1" });
    await store.submitScore("2026-08-02", { nickname: "Bob", score: 800, callsToBingo: 18, accountId: "acc-2" });

    assert.deepEqual(await store.getPlayedDates("acc-1"), ["2026-08-01"]);
    assert.deepEqual(await store.getPlayedDates("acc-2"), ["2026-08-02"]);
  });

  it("records nothing for a submission without an accountId (guest play)", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", { nickname: "Guest", score: 800, callsToBingo: 18 });
    assert.deepEqual(await store.getPlayedDates("Guest"), []);
  });

  it("still dedupes the leaderboard by nickname, keeping the best score", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", { nickname: "Alice", score: 800, callsToBingo: 18, accountId: "acc-1" });
    await store.submitScore("2026-08-01", { nickname: "Alice", score: 900, callsToBingo: 17 });
    await store.submitScore("2026-08-01", { nickname: "Bob", score: 500, callsToBingo: 22 });

    assert.deepEqual(await store.getLeaderboard("2026-08-01"), [
      { nickname: "Alice", score: 900, callsToBingo: 17 },
      { nickname: "Bob", score: 500, callsToBingo: 22 },
    ]);
  });
});
