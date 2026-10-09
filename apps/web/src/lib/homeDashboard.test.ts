import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { QuestDef, QuestProgress } from "@thebingofi/protocol";

import {
  advanceDailyStreak,
  dailyStreakStatus,
  homeCardState,
  nextStreakGoal,
  questSnapshot,
} from "./homeDashboard.ts";

/** A catalog entry shaped exactly like GET /quests serves it. */
function quest(id: string, target: number): QuestDef {
  return {
    id,
    title: { en: id, ko: id },
    eventType: "match_played",
    target,
    window: "daily",
    reward: { xp: 10, seasonPoints: 1 },
  };
}

/** One row of GET /quests/progress/:playerId. */
function progressOf(questId: string, count: number, completed = false): QuestProgress {
  return { questId, playerId: "acct-1", periodKey: "2026-09-03", count, completed };
}

describe("questSnapshot", () => {
  it("picks the three closest to complete, most complete first", () => {
    const quests = [quest("a", 10), quest("b", 4), quest("c", 100), quest("d", 5)];
    const progress = [progressOf("a", 2), progressOf("b", 3), progressOf("c", 1), progressOf("d", 2)];

    const picked = questSnapshot(quests, progress);

    assert.deepEqual(
      picked.map((entry) => entry.quest.id),
      ["b", "d", "a"],
    );
    assert.deepEqual(picked[0], { quest: quests[1], count: 3, target: 4, percent: 75 });
  });

  it("leaves out quests that are already done", () => {
    const quests = [quest("done", 3), quest("open", 3)];
    const progress = [progressOf("done", 3, true), progressOf("open", 1)];

    assert.deepEqual(
      questSnapshot(quests, progress).map((entry) => entry.quest.id),
      ["open"],
    );
  });

  it("treats a count that already reached the target as done, even without the flag", () => {
    const quests = [quest("reached", 2), quest("open", 2)];
    const progress = [progressOf("reached", 2), progressOf("open", 1)];

    assert.deepEqual(
      questSnapshot(quests, progress).map((entry) => entry.quest.id),
      ["open"],
    );
  });

  it("shows a guest with no progress row the catalog at 0, in catalog order", () => {
    const quests = [quest("a", 3), quest("b", 3), quest("c", 3), quest("d", 3)];

    const picked = questSnapshot(quests, null);

    assert.deepEqual(
      picked.map((entry) => entry.quest.id),
      ["a", "b", "c"],
    );
    assert.equal(picked[0]?.count, 0);
    assert.equal(picked[0]?.percent, 0);
  });

  it("is empty while the catalog is still loading", () => {
    assert.deepEqual(questSnapshot(null, null), []);
  });

  it("never reports more than 100 percent or divides by a zero target", () => {
    const quests = [quest("zero", 0)];
    assert.deepEqual(questSnapshot(quests, [progressOf("zero", 5)]), []);
  });
});

describe("homeCardState", () => {
  it("is loading until either data or an error lands", () => {
    assert.equal(homeCardState(null, null), "loading");
    assert.equal(homeCardState(undefined, null), "loading");
  });

  it("is ready once data lands", () => {
    assert.equal(homeCardState([], null), "ready");
    assert.equal(homeCardState({ number: 4 }, null), "ready");
  });

  it("is error only while that card's own data is missing", () => {
    assert.equal(homeCardState(null, { message: "boom" }), "error");
    // The sibling that DID load keeps rendering its data - one failed fetch
    // never blanks another card (see the module's isolation note).
    assert.equal(homeCardState([], { message: "boom" }), "ready");
  });
});

describe("daily streak", () => {
  it("counts a play on the next day as a continued streak", () => {
    assert.deepEqual(advanceDailyStreak({ date: "2026-09-02", streak: 3 }, "2026-09-03"), {
      date: "2026-09-03",
      streak: 4,
    });
  });

  it("starts over after a missed day", () => {
    assert.deepEqual(advanceDailyStreak({ date: "2026-08-31", streak: 9 }, "2026-09-03"), {
      date: "2026-09-03",
      streak: 1,
    });
  });

  it("does not double-count a second play on the same day", () => {
    assert.deepEqual(advanceDailyStreak({ date: "2026-09-03", streak: 4 }, "2026-09-03"), {
      date: "2026-09-03",
      streak: 4,
    });
  });

  it("starts at one for a first-ever play", () => {
    assert.deepEqual(advanceDailyStreak(null, "2026-09-03"), { date: "2026-09-03", streak: 1 });
  });

  it("crosses a month boundary", () => {
    assert.deepEqual(advanceDailyStreak({ date: "2026-08-31", streak: 2 }, "2026-09-01"), {
      date: "2026-09-01",
      streak: 3,
    });
  });

  it("reports today's play and the running streak", () => {
    assert.deepEqual(dailyStreakStatus({ date: "2026-09-03", streak: 4 }, "2026-09-03"), {
      playedToday: true,
      streak: 4,
    });
  });

  it("keeps yesterday's streak alive before today's play", () => {
    assert.deepEqual(dailyStreakStatus({ date: "2026-09-02", streak: 4 }, "2026-09-03"), {
      playedToday: false,
      streak: 4,
    });
  });

  it("drops a streak that already missed a day", () => {
    assert.deepEqual(dailyStreakStatus({ date: "2026-08-30", streak: 9 }, "2026-09-03"), {
      playedToday: false,
      streak: 0,
    });
  });

  it("has nothing to report for a player who never played", () => {
    assert.deepEqual(dailyStreakStatus(null, "2026-09-03"), { playedToday: false, streak: 0 });
  });
});

describe("nextStreakGoal", () => {
  it("counts toward 3, 7 and 30 days, then every further 30", () => {
    assert.equal(nextStreakGoal(0), 3);
    assert.equal(nextStreakGoal(3), 7);
    assert.equal(nextStreakGoal(6), 7);
    assert.equal(nextStreakGoal(7), 30);
    assert.equal(nextStreakGoal(30), 60);
    assert.equal(nextStreakGoal(61), 90);
  });
});
