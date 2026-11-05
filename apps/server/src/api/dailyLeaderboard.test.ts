/**
 * In-memory LeaderboardStore behavior. The Postgres backend honors the same
 * contract and is exercised by the opt-in integration suite (`pnpm --filter
 * @thebingofi/server test:db`).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLeaderboardStore, type DailySubmission } from "./dailyLeaderboard.ts";

const BOARD = Array.from({ length: 25 }, (_, i) => i + 1);

const WALLET = `0x${"a".repeat(40)}`;

/** A wallet-linked account's play; `wallet` null for a guest's. */
function play(accountId: string, nickname: string, score: number, wallet: string | null = WALLET): DailySubmission {
  return { accountId, nickname, score, callsToBingo: 26 - score / 100, board: BOARD, ...(wallet ? { wallet } : {}) };
}

describe("dailyLeaderboard (in-memory)", () => {
  it("returns no played dates for an unknown account", async () => {
    const store = createLeaderboardStore(undefined);
    assert.deepEqual(await store.getPlayedDates("550e8400-e29b-41d4-a716-446655440000"), []);
  });

  it("keeps the first play of the day: a repeat is not inserted and gets the stored play back", async () => {
    const store = createLeaderboardStore(undefined);
    const first = await store.submitScore("2026-08-01", play("acc-1", "Alice", 500));
    const repeat = await store.submitScore("2026-08-01", {
      ...play("acc-1", "Alias", 900),
      board: [...BOARD].reverse(),
    });

    assert.equal(first.inserted, true);
    assert.equal(repeat.inserted, false);
    assert.deepEqual(repeat.play, { nickname: "Alice", score: 500, callsToBingo: 21, wallet: WALLET, board: BOARD });
    assert.deepEqual(await store.getLeaderboard("2026-08-01"), [
      { nickname: "Alice", score: 500, callsToBingo: 21, wallet: WALLET },
    ]);
  });

  it("records one date per day played, per account", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", play("acc-1", "Alice", 800));
    await store.submitScore("2026-08-01", play("acc-1", "Alice", 900));
    await store.submitScore("2026-08-02", play("acc-1", "Alice", 700));
    await store.submitScore("2026-08-02", play("acc-2", "Bob", 700));

    assert.deepEqual([...(await store.getPlayedDates("acc-1"))].sort(), ["2026-08-01", "2026-08-02"]);
    assert.deepEqual(await store.getPlayedDates("acc-2"), ["2026-08-02"]);
  });

  it("keys by account, not nickname: two accounts named Alice keep two rows", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", play("acc-1", "Alice", 800));
    await store.submitScore("2026-08-01", play("acc-2", "Alice", 600));

    assert.deepEqual(await store.getLeaderboard("2026-08-01"), [
      { nickname: "Alice", score: 800, callsToBingo: 18, wallet: WALLET },
      { nickname: "Alice", score: 600, callsToBingo: 20, wallet: WALLET },
    ]);
  });

  it("ranks by score, the earlier submission first on a tie", async () => {
    const store = createLeaderboardStore(undefined);
    await store.submitScore("2026-08-01", play("acc-z", "Zed", 700));
    await store.submitScore("2026-08-01", play("acc-a", "Amy", 700));
    await store.submitScore("2026-08-01", play("acc-b", "Bea", 900));

    const names = (await store.getLeaderboard("2026-08-01")).map((e) => e.nickname);
    assert.deepEqual(names, ["Bea", "Zed", "Amy"]);
  });

  it("BIN-68: lists wallet-linked plays only; a guest's play still counts for its own streak", async () => {
    const store = createLeaderboardStore(undefined);
    const guest = await store.submitScore("2026-08-01", play("guest", "Probe", 1000, null));
    await store.submitScore("2026-08-01", play("acc-1", "Alice", 500));

    assert.equal(guest.inserted, true);
    assert.deepEqual(
      (await store.getLeaderboard("2026-08-01", "guest")).map((e) => e.nickname),
      ["Alice"],
    );
    assert.deepEqual(await store.getPlayedDates("guest"), ["2026-08-01"]);
  });
});
