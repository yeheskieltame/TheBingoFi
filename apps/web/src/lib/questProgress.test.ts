import assert from "node:assert/strict";
import { test } from "node:test";

import type { QuestProgress } from "@thebingofi/protocol";

import { questRowProgress } from "./questProgress.ts";

const row = (questId: string, count: number, completed: boolean): QuestProgress => ({
  questId,
  playerId: "acct-1",
  periodKey: "2026-10-14",
  count,
  completed,
});

test("questRowProgress clamps the count to the target and shows a done quest as target/target", () => {
  const quest = { id: "q", target: 3 };
  assert.deepEqual(questRowProgress(quest, null), { count: 0, completed: false });
  assert.deepEqual(questRowProgress(quest, [row("q", 2, false)]), { count: 2, completed: false });
  assert.deepEqual(questRowProgress(quest, [row("q", 58, true)]), { count: 3, completed: true });
  // Target raised from 1 to 3 after the player finished it: still done, never "1/3 done".
  assert.deepEqual(questRowProgress(quest, [row("q", 1, true)]), { count: 3, completed: true });
  assert.deepEqual(questRowProgress(quest, [row("other", 2, true)]), { count: 0, completed: false });
});
