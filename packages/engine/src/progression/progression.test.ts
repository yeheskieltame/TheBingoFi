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
    const next = applyProgression(EMPTY_PROGRESSION, { type: "line_completed", playerId: "a", lineIndexes: [0] }, [
      { xp: 50, seasonPoints: 10 },
      { xp: 100, seasonPoints: 20, cosmeticId: "frame_x" },
    ]);
    assert.deepEqual(next, { xp: 150, seasonPoints: 30, wins: 0, matchesPlayed: 0 });
  });
  it("ignores event types with no direct award (skill_used, friend_invited)", () => {
    const next = applyProgression(
      EMPTY_PROGRESSION,
      { type: "skill_used", playerId: "a", effectType: "WILD_DAUB" },
      [],
    );
    assert.deepEqual(next, EMPTY_PROGRESSION);
  });
  it("never mutates its input", () => {
    const before = { ...EMPTY_PROGRESSION };
    applyProgression(EMPTY_PROGRESSION, { type: "match_won", playerId: "a" }, [{ xp: 1, seasonPoints: 1 }]);
    assert.deepEqual(EMPTY_PROGRESSION, before);
  });
});
