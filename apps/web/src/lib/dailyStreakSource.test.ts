import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveStreak } from "./dailyStreakSource.ts";

describe("resolveStreak", () => {
  it("prefers a fetched server streak over the local record", () => {
    const resolved = resolveStreak({ playedToday: true, streak: 4 }, { playedToday: false, streak: 1 });

    assert.deepEqual(resolved, { playedToday: true, streak: 4, source: "server" });
  });

  it("prefers a real server zero over a local guess (a real account, never played)", () => {
    const resolved = resolveStreak({ playedToday: false, streak: 0 }, { playedToday: true, streak: 7 });

    assert.deepEqual(resolved, { playedToday: false, streak: 0, source: "server" });
  });

  it("falls back to the local record when the server value is null (guest, or the fetch hasn't landed/failed)", () => {
    const resolved = resolveStreak(null, { playedToday: true, streak: 3 });

    assert.deepEqual(resolved, { playedToday: true, streak: 3, source: "local" });
  });

  it("falls back to the local zero record too, when there is no server value", () => {
    const resolved = resolveStreak(null, { playedToday: false, streak: 0 });

    assert.deepEqual(resolved, { playedToday: false, streak: 0, source: "local" });
  });
});
