import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameEvent } from "./events.ts";
import {
  applyEvent,
  currentPeriodKeys,
  currentProgress,
  exampleQuests,
  periodKeyFor,
  type QuestDef,
  type QuestProgress,
} from "./quest.ts";

const matchPlayedQuest: QuestDef = {
  id: "q_play_3",
  title: { en: "Play 3 matches", ko: "매치 3회 플레이" },
  eventType: "match_played",
  target: 3,
  window: "daily",
  reward: { xp: 50, seasonPoints: 10 },
};

const diagonalQuest: QuestDef = {
  id: "q_diagonal",
  title: { en: "Complete a diagonal line", ko: "대각선 라인 완성" },
  eventType: "line_completed",
  target: 1,
  window: "daily",
  reward: { xp: 30, seasonPoints: 5 },
  filter: { anyLineIndexIn: [10, 11] },
};

function matchPlayed(playerId: string): GameEvent {
  return { type: "match_played", playerId };
}

function lineCompleted(playerId: string, lineIndexes: number[]): GameEvent {
  return { type: "line_completed", playerId, lineIndexes };
}

test("applyEvent increases count on each matching event and reports completion exactly once", () => {
  const ctx = { dateISO: "2026-07-29" };
  let progress: QuestProgress[] = [];

  const r1 = applyEvent([matchPlayedQuest], progress, matchPlayed("p1"), ctx);
  progress = r1.progress;
  assert.equal(progress[0]!.count, 1);
  assert.equal(progress[0]!.completed, false);
  assert.deepEqual(r1.completed, []);

  const r2 = applyEvent([matchPlayedQuest], progress, matchPlayed("p1"), ctx);
  progress = r2.progress;
  assert.equal(progress[0]!.count, 2);
  assert.equal(progress[0]!.completed, false);
  assert.deepEqual(r2.completed, []);

  const r3 = applyEvent([matchPlayedQuest], progress, matchPlayed("p1"), ctx);
  progress = r3.progress;
  assert.equal(progress[0]!.count, 3);
  assert.equal(progress[0]!.completed, true);
  assert.deepEqual(r3.completed, [matchPlayedQuest], "quest completes on the event that reaches target");

  // 4th matching event: a completed quest is left alone - its count never
  // runs past the target ("58/1" in the quest list), it is not reported as
  // newly-completed a second time, and there is nothing for a store to write.
  const r4 = applyEvent([matchPlayedQuest], progress, matchPlayed("p1"), ctx);
  progress = r4.progress;
  assert.equal(progress[0]!.count, 3);
  assert.equal(progress[0]!.completed, true);
  assert.deepEqual(r4.completed, [], "already-completed quest is not reported again");
  assert.deepEqual(r4.updated, [], "a completed entry is not rewritten");

  assert.equal(progress.length, 1, "still a single progress entry for this player/period");
});

test("applyEvent is pure and immutable: it never mutates the progress array or entries it was given", () => {
  const ctx = { dateISO: "2026-07-29" };
  const before: QuestProgress[] = [];
  const result = applyEvent([matchPlayedQuest], before, matchPlayed("p1"), ctx);

  assert.deepEqual(before, [], "input array untouched");
  assert.notEqual(result.progress, before, "a new array is returned");
});

test("applyEvent filter: line_completed with a non-diagonal index does not match, a diagonal index does", () => {
  const ctx = { dateISO: "2026-07-29" };

  const missResult = applyEvent([diagonalQuest], [], lineCompleted("p1", [0]), ctx);
  assert.deepEqual(missResult.progress, [], "row line does not satisfy anyLineIndexIn:[10,11]");
  assert.deepEqual(missResult.completed, []);

  const hitResult = applyEvent([diagonalQuest], [], lineCompleted("p1", [10]), ctx);
  assert.equal(hitResult.progress.length, 1);
  assert.equal(hitResult.progress[0]!.count, 1);
  assert.equal(hitResult.progress[0]!.completed, true, "target is 1, so a single matching event completes it");
  assert.deepEqual(hitResult.completed, [diagonalQuest]);

  // A line_completed carrying several indexes, only one of which overlaps
  // the filter, still counts as a single match.
  const partialOverlap = applyEvent([diagonalQuest], [], lineCompleted("p1", [0, 11]), ctx);
  assert.equal(partialOverlap.progress[0]!.count, 1);
});

test("applyEvent: different periodKey (e.g. a new day for a daily quest) starts fresh progress, old progress untouched", () => {
  const day1 = { dateISO: "2026-07-28" };
  const day2 = { dateISO: "2026-07-29" };

  const afterDay1 = applyEvent([matchPlayedQuest], [], matchPlayed("p1"), day1);
  const afterDay1Twice = applyEvent([matchPlayedQuest], afterDay1.progress, matchPlayed("p1"), day1);
  assert.equal(afterDay1Twice.progress.length, 1);
  assert.equal(afterDay1Twice.progress[0]!.count, 2);
  assert.equal(afterDay1Twice.progress[0]!.periodKey, "2026-07-28");

  const afterDay2 = applyEvent([matchPlayedQuest], afterDay1Twice.progress, matchPlayed("p1"), day2);
  assert.equal(afterDay2.progress.length, 2, "a new period gets its own progress entry");

  const day1Entry = afterDay2.progress.find((p) => p.periodKey === "2026-07-28")!;
  const day2Entry = afterDay2.progress.find((p) => p.periodKey === "2026-07-29")!;
  assert.equal(day1Entry.count, 2, "old period's progress is left exactly as it was");
  assert.equal(day2Entry.count, 1, "new period starts counting from zero");
});

test("periodKeyFor: daily is the date itself, season is the seasonId, weekly is an ISO week key", () => {
  assert.equal(periodKeyFor("daily", "2026-07-29"), "2026-07-29");
  assert.equal(periodKeyFor("season", "2026-07-29"), "S1", "defaults to S1");
  assert.equal(periodKeyFor("season", "2026-07-29", "S2"), "S2");

  // 2026-01-01 is a Thursday, so it falls in ISO week 1 of 2026 (the week
  // containing the year's first Thursday is always week 1).
  assert.equal(periodKeyFor("weekly", "2026-01-01"), "2026-W01");
  // The following Monday starts ISO week 2.
  assert.equal(periodKeyFor("weekly", "2026-01-05"), "2026-W02");
  // 2025-12-29 is a Monday whose ISO week belongs to 2026 (year rollover).
  assert.equal(periodKeyFor("weekly", "2025-12-29"), "2026-W01");
});

test("applyEvent keeps each player's progress on the same quest fully independent", () => {
  const ctx = { dateISO: "2026-07-29" };
  let progress: QuestProgress[] = [];

  progress = applyEvent([matchPlayedQuest], progress, matchPlayed("p1"), ctx).progress;
  progress = applyEvent([matchPlayedQuest], progress, matchPlayed("p1"), ctx).progress;
  progress = applyEvent([matchPlayedQuest], progress, matchPlayed("p2"), ctx).progress;

  assert.equal(progress.length, 2);
  const p1Entry = progress.find((p) => p.playerId === "p1")!;
  const p2Entry = progress.find((p) => p.playerId === "p2")!;
  assert.equal(p1Entry.count, 2);
  assert.equal(p1Entry.completed, false);
  assert.equal(p2Entry.count, 1);
  assert.equal(p2Entry.completed, false);
});

test("applyEvent ignores events whose eventType does not match any quest def", () => {
  const ctx = { dateISO: "2026-07-29" };
  const result = applyEvent([matchPlayedQuest], [], { type: "friend_invited", playerId: "p1" }, ctx);
  assert.deepEqual(result.progress, []);
  assert.deepEqual(result.completed, []);
});

test("exampleQuests contains the 5 quests described in docs/social-growth.mdx plus the 5 bot-ladder quests from §2b plus the daily skill_used, share and referral quests", () => {
  assert.equal(exampleQuests.length, 13);

  const byId = new Map(exampleQuests.map((q) => [q.id, q]));
  assert.equal(byId.size, 13, "every quest id is unique");

  const dailyPlay = [...exampleQuests].find((q) => q.eventType === "match_played" && q.window === "daily");
  assert.ok(dailyPlay);
  assert.equal(dailyPlay!.target, 3);

  const dailyWin = [...exampleQuests].find((q) => q.eventType === "match_won" && q.window === "daily");
  assert.ok(dailyWin);
  assert.equal(dailyWin!.target, 1);

  const dailyDiagonal = [...exampleQuests].find((q) => q.eventType === "line_completed" && q.window === "daily");
  assert.ok(dailyDiagonal);
  assert.deepEqual(dailyDiagonal!.filter?.anyLineIndexIn, [10, 11]);

  const dailySkillUsed = [...exampleQuests].find((q) => q.eventType === "skill_used" && q.window === "daily");
  assert.ok(dailySkillUsed, "expected a daily skill_used quest");
  assert.equal(dailySkillUsed!.target, 1);

  const weeklyWin = [...exampleQuests].find((q) => q.eventType === "match_won" && q.window === "weekly");
  assert.ok(weeklyWin);
  assert.equal(weeklyWin!.target, 10);

  const weeklyInvite = [...exampleQuests].find((q) => q.eventType === "friend_invited" && q.window === "weekly");
  assert.ok(weeklyInvite);
  assert.equal(weeklyInvite!.target, 1);

  const botLadderIds = [
    "season_beat_bot_lv1",
    "season_beat_bot_lv3",
    "season_beat_bot_lv5",
    "season_beat_bot_lv7",
    "season_beat_bot_lv10",
  ];
  const botLadderLevels = [1, 3, 5, 7, 10];
  for (let i = 0; i < botLadderIds.length; i++) {
    const quest = byId.get(botLadderIds[i]!);
    assert.ok(quest, `expected quest ${botLadderIds[i]}`);
    assert.equal(quest!.eventType, "match_won");
    assert.equal(quest!.window, "season");
    assert.equal(quest!.target, 1);
    assert.equal(quest!.filter?.minBotLevel, botLadderLevels[i]);
  }
  assert.equal(
    byId.get("season_beat_bot_lv10")!.reward.cosmeticId,
    "badge_bot_lv10_slayer",
    "the Lv10 milestone grants a profile badge",
  );

  // Reward is never money/tokens (CLAUDE.md core rule) - just structural sanity.
  for (const quest of exampleQuests) {
    assert.equal(typeof quest.reward.xp, "number");
    assert.equal(typeof quest.reward.seasonPoints, "number");
  }
});

test("exampleQuests: every quest has a non-empty, distinct en/ko title (LocalizedText - CLAUDE.md i18n)", () => {
  for (const quest of exampleQuests) {
    assert.ok(quest.title.en.length > 0, `${quest.id} missing en title`);
    assert.ok(quest.title.ko.length > 0, `${quest.id} missing ko title`);
    assert.notEqual(quest.title.en, quest.title.ko, `${quest.id} en/ko titles should differ`);
  }
});

// -- bot ladder quests (docs/gameplay.mdx) --------------------------------

function matchWonVsBot(playerId: string, botLevel?: number): GameEvent {
  return { type: "match_won", playerId, botLevel };
}

test("QuestFilter.minBotLevel: a match_won without botLevel (human opponent) never matches a bot-ladder quest", () => {
  const ctx = { dateISO: "2026-07-29" };
  const lv3Quest = exampleQuests.find((q) => q.id === "season_beat_bot_lv3")!;

  const result = applyEvent([lv3Quest], [], matchWonVsBot("p1", undefined), ctx);
  assert.deepEqual(result.progress, []);
  assert.deepEqual(result.completed, []);
});

test("QuestFilter.minBotLevel: botLevel below the threshold does not match, botLevel at/above it does", () => {
  const ctx = { dateISO: "2026-07-29" };
  const lv5Quest = exampleQuests.find((q) => q.id === "season_beat_bot_lv5")!;

  const tooLow = applyEvent([lv5Quest], [], matchWonVsBot("p1", 4), ctx);
  assert.deepEqual(tooLow.progress, [], "Lv4 win does not satisfy minBotLevel:5");

  const exact = applyEvent([lv5Quest], [], matchWonVsBot("p1", 5), ctx);
  assert.equal(exact.progress.length, 1);
  assert.equal(exact.completed.length, 1);

  const harder = applyEvent([lv5Quest], [], matchWonVsBot("p1", 10), ctx);
  assert.equal(harder.progress.length, 1, "beating a HARDER bot also satisfies a lower milestone");
  assert.equal(harder.completed.length, 1);
});

test("beating Bot Lv5 completes the Lv1 + Lv3 + Lv5 milestones simultaneously (3 separate progress entries), leaving Lv7/Lv10 untouched", () => {
  const ctx = { dateISO: "2026-07-29" };
  const botQuests = exampleQuests.filter((q) => q.id.startsWith("season_beat_bot_lv"));

  const result = applyEvent(botQuests, [], matchWonVsBot("p1", 5), ctx);

  const completedIds = result.completed.map((q) => q.id).sort();
  assert.deepEqual(completedIds, ["season_beat_bot_lv1", "season_beat_bot_lv3", "season_beat_bot_lv5"]);
  assert.equal(result.progress.length, 3, "exactly 3 separate progress entries, one per satisfied quest");
  assert.ok(
    !result.progress.some((p) => p.questId === "season_beat_bot_lv7" || p.questId === "season_beat_bot_lv10"),
    "Lv7/Lv10 milestones must not be touched by a Lv5 win",
  );
});

test("winning against a human (no botLevel) does not touch any bot-ladder quest progress", () => {
  const ctx = { dateISO: "2026-07-29" };
  const botQuests = exampleQuests.filter((q) => q.id.startsWith("season_beat_bot_lv"));

  const result = applyEvent(botQuests, [], matchWonVsBot("p1", undefined), ctx);
  assert.deepEqual(result.progress, []);
  assert.deepEqual(result.completed, []);
});

test("applyEvent reports only the entries it created or changed in `updated`, never other periods' rows", () => {
  const yesterday = {
    questId: matchPlayedQuest.id,
    playerId: "p1",
    periodKey: "2026-07-28",
    count: 3,
    completed: true,
  };
  const seasonQuest: QuestDef = { ...matchPlayedQuest, id: "q_season", window: "season", target: 10 };
  const r = applyEvent([matchPlayedQuest, seasonQuest], [yesterday], matchPlayed("p1"), {
    dateISO: "2026-07-29",
    seasonId: "S2",
  });
  assert.deepEqual(
    r.updated.map((entry) => [entry.questId, entry.periodKey, entry.count]),
    [
      [matchPlayedQuest.id, "2026-07-29", 1],
      [seasonQuest.id, "S2", 1],
    ],
  );
  assert.ok(r.progress.includes(yesterday), "an old period's row is carried over untouched");
});

test("season quests key on the season they are played in: S1 progress never blocks S2", () => {
  const ladder = exampleQuests.find((quest) => quest.id === "season_beat_bot_lv1")!;
  const win: GameEvent = { type: "match_won", playerId: "p1", botLevel: 1 };
  const s1 = applyEvent([ladder], [], win, { dateISO: "2026-10-01", seasonId: "S1" });
  assert.deepEqual(s1.completed, [ladder]);
  const s2 = applyEvent([ladder], s1.progress, win, { dateISO: "2026-12-01", seasonId: "S2" });
  assert.deepEqual(s2.completed, [ladder], "a new season completes the ladder quest again");
  assert.equal(s2.updated[0]!.periodKey, "S2");
});

test("currentPeriodKeys / currentProgress: only the rows of each quest's current day, ISO week and season", () => {
  const ctx = { dateISO: "2026-10-14", seasonId: "S2" };
  assert.deepEqual(currentPeriodKeys(ctx), ["2026-10-14", "2026-W42", "S2"]);

  const weekly: QuestDef = { ...matchPlayedQuest, id: "q_week", window: "weekly" };
  const season: QuestDef = { ...matchPlayedQuest, id: "q_season", window: "season" };
  const row = (questId: string, periodKey: string): QuestProgress => ({
    questId,
    playerId: "p1",
    periodKey,
    count: 1,
    completed: true,
  });
  const rows = [
    row(matchPlayedQuest.id, "2026-10-13"), // yesterday
    row(matchPlayedQuest.id, "2026-10-14"),
    row(weekly.id, "2026-W41"), // last week
    row(weekly.id, "2026-W42"),
    row(season.id, "S1"), // last season
    row(season.id, "S2"),
    row("q_retired", "2026-10-14"), // no longer in the catalog
  ];
  assert.deepEqual(
    currentProgress([matchPlayedQuest, weekly, season], rows, ctx).map((entry) => [entry.questId, entry.periodKey]),
    [
      [matchPlayedQuest.id, "2026-10-14"],
      [weekly.id, "2026-W42"],
      [season.id, "S2"],
    ],
  );
});
