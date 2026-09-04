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
