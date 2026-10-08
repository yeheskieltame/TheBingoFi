import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { QuestProgress } from "@thebingofi/protocol";

import { questSummary, winRatePercent } from "./profileStats.ts";

/** One row of GET /quests/progress/:playerId (the segment MEANS accountId - see server/API.md). */
function progressOf(questId: string, completed: boolean): QuestProgress {
  return { questId, playerId: "acct-1", periodKey: "2026-09-03", count: completed ? 3 : 1, completed };
}

describe("questSummary", () => {
  it("reports null when there is no progress data at all", () => {
    // A guest who has never handshaken an accountId, or a fetch still in
    // flight: the page prints a dash, never a zero it cannot vouch for.
    assert.equal(questSummary(null), null);
  });

  it("counts completed rows against the total", () => {
    const summary = questSummary([
      progressOf("a", true),
      progressOf("b", false),
      progressOf("c", true),
      progressOf("d", false),
    ]);

    assert.deepEqual(summary, { completed: 2, total: 4 });
  });

  it("reports a genuine zero for an account the server has no rows for", () => {
    // Distinct from null above: the server answered, and the answer is "none".
    assert.deepEqual(questSummary([]), { completed: 0, total: 0 });
  });

  it("counts only the completed flag, not how far a count has run", () => {
    // The server owns completion (a quest can be over target and still be
    // marked incomplete until the evaluator says otherwise) - see
    // packages/engine's quest evaluator.
    const summary = questSummary([{ questId: "a", playerId: "acct-1", periodKey: "p", count: 99, completed: false }]);

    assert.deepEqual(summary, { completed: 0, total: 1 });
  });
});

describe("winRatePercent", () => {
  it("is null before any match and a rounded percent after", () => {
    assert.equal(winRatePercent(0, 0), null);
    assert.equal(winRatePercent(1, 2), 50);
    assert.equal(winRatePercent(2, 3), 67);
    assert.equal(winRatePercent(5, 3), 100);
  });
});
