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
