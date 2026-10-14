import assert from "node:assert/strict";
import { test } from "node:test";

import { LEVEL_XP } from "@thebingofi/engine/progression";
import { exampleQuests } from "@thebingofi/engine/quest";

import {
  createLevelCardGate,
  LEVEL_CARD_GAP_MS,
  mergeOutcomes,
  milestoneLevel,
  progressCards,
  type ProgressOutcome,
} from "./progressCards.ts";

const quest = (id: string) => exampleQuests.find((q) => q.id === id)!;
/** The first XP of `level`. */
const xpAt = (level: number) => (level - 1) * LEVEL_XP;

test("milestoneLevel: only every 5th level, the highest one crossed", () => {
  assert.equal(milestoneLevel(1, 2), undefined);
  assert.equal(milestoneLevel(4, 5), 5);
  assert.equal(milestoneLevel(5, 6), undefined, "already at 5 before");
  assert.equal(milestoneLevel(3, 12), 10);
  assert.equal(milestoneLevel(7, 7), undefined);
});

test("daily quests post no card; weekly and season quests do", () => {
  const gate = createLevelCardGate();
  const outcome: ProgressOutcome = {
    completed: [quest("daily_win_1_match"), quest("daily_play_3_matches"), quest("season_beat_bot_lv1")],
    xpBefore: 0,
    xpAfter: 0,
  };
  assert.deepEqual(progressCards("a", outcome, gate), [
    { kind: "quest_completed", titles: [quest("season_beat_bot_lv1").title] },
  ]);
  assert.deepEqual(progressCards("a", { ...outcome, completed: [quest("daily_share_result")] }, gate), []);
});

test("a level card only for a milestone, never twice for the same level, at most one per gap", () => {
  const gate = createLevelCardGate();
  const jump = (from: number, to: number): ProgressOutcome => ({
    completed: [],
    xpBefore: xpAt(from),
    xpAfter: xpAt(to),
  });
  assert.deepEqual(progressCards("a", jump(1, 2), gate, 0), [], "level 2 is not news");
  assert.deepEqual(progressCards("a", jump(4, 5), gate, 0), [{ kind: "level_up", level: 5 }]);
  // Two overlapping calls both saw the 4 -> 5 jump: only the first announces it.
  assert.deepEqual(progressCards("a", jump(4, 5), gate, 1), []);
  // Level 10 inside the gap is skipped; after it, the next milestone posts.
  assert.deepEqual(progressCards("a", jump(9, 10), gate, LEVEL_CARD_GAP_MS - 1), []);
  assert.deepEqual(progressCards("a", jump(14, 15), gate, LEVEL_CARD_GAP_MS), [{ kind: "level_up", level: 15 }]);
  // Another player has their own gate entry.
  assert.deepEqual(progressCards("b", jump(4, 5), gate, 0), [{ kind: "level_up", level: 5 }]);
});

test("mergeOutcomes spans every event of one call", () => {
  const a: ProgressOutcome = { completed: [quest("daily_win_1_match")], xpBefore: 580, xpAfter: 600 };
  const b: ProgressOutcome = { completed: [quest("weekly_win_10_matches")], xpBefore: 600, xpAfter: 1200 };
  assert.deepEqual(mergeOutcomes(undefined, a), a);
  assert.deepEqual(mergeOutcomes(a, b), { completed: [...a.completed, ...b.completed], xpBefore: 580, xpAfter: 1200 });
});
