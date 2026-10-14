/**
 * The in-memory quest store (the Postgres one runs the same engine fold and
 * is exercised by db/db.test.ts): only the current day, ISO week and season
 * are ever read or returned.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import type { GameEvent } from "@thebingofi/engine/quest";

import { createQuestStore } from "./questStore.ts";

const progressOf = (rows: readonly { questId: string; periodKey: string; count: number; completed: boolean }[]) =>
  Object.fromEntries(rows.map((row) => [row.questId, [row.periodKey, row.count, row.completed]]));

test("daily and weekly quests reset at their period boundary: yesterday's completion never reads as today's", async () => {
  const store = createQuestStore(undefined);
  const playerId = randomUUID();
  const played: GameEvent = { type: "match_played", playerId };
  const won: GameEvent = { type: "match_won", playerId };
  // Sunday 2026-10-18 is the last day of ISO week 42.
  for (const event of [played, played, played, won]) await store.recordEvent(event, "2026-10-18");
  assert.deepEqual(progressOf(await store.getProgress(playerId, "2026-10-18")), {
    daily_play_3_matches: ["2026-10-18", 3, true],
    daily_win_1_match: ["2026-10-18", 1, true],
    weekly_win_10_matches: ["2026-W42", 1, false],
  });

  // Monday: a new day and a new ISO week, nothing played yet.
  assert.deepEqual(await store.getProgress(playerId, "2026-10-19"), []);

  await store.recordEvent(played, "2026-10-19");
  assert.deepEqual(progressOf(await store.getProgress(playerId, "2026-10-19")), {
    daily_play_3_matches: ["2026-10-19", 1, false],
  });
});

test("season quests follow the season id: S1 completions don't block or show in S2", async () => {
  const store = createQuestStore(undefined);
  const playerId = randomUUID();
  const beatLv1: GameEvent = { type: "match_won", playerId, botLevel: 1 };
  const isLadder = (id: string) => id === "season_beat_bot_lv1";

  const s1 = await store.recordEvent(beatLv1, "2026-10-14", "S1");
  assert.ok(s1.completed.some((quest) => isLadder(quest.id)));
  assert.ok((await store.getProgress(playerId, "2026-10-14", "S2")).every((row) => !isLadder(row.questId)));

  const s2 = await store.recordEvent(beatLv1, "2026-10-14", "S2");
  assert.ok(
    s2.completed.some((quest) => isLadder(quest.id)),
    "the ladder completes (and pays) again in S2",
  );
  const row = (await store.getProgress(playerId, "2026-10-14", "S2")).find((entry) => isLadder(entry.questId));
  assert.deepEqual([row?.periodKey, row?.completed], ["S2", true]);
});

test("a completed quest's count stays at its target", async () => {
  const store = createQuestStore(undefined);
  const playerId = randomUUID();
  for (let i = 0; i < 5; i++) await store.recordEvent({ type: "match_won", playerId }, "2026-10-14");
  const row = (await store.getProgress(playerId, "2026-10-14")).find((entry) => entry.questId === "daily_win_1_match");
  assert.equal(row?.count, 1);
});
