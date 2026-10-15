import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  coachTip,
  parseTourState,
  serializeTourState,
  shouldAutoStart,
  TOUR_STEPS,
  type CoachInput,
  type CoachTipId,
} from "./tour.ts";

describe("TOUR_STEPS", () => {
  it("opens on Learn and ends on Play's nickname field, ready for the first match", () => {
    assert.equal(TOUR_STEPS[0]!.path, "/learn");
    assert.deepEqual(TOUR_STEPS.at(-1), { id: "ready", path: "/play", target: "nickname" });
    assert.equal(new Set(TOUR_STEPS.map((step) => step.id)).size, TOUR_STEPS.length);
  });
});

describe("tour state storage", () => {
  it("round-trips an active step and done", () => {
    assert.deepEqual(parseTourState(serializeTourState({ status: "active", step: 3 })), { status: "active", step: 3 });
    assert.deepEqual(parseTourState(serializeTourState({ status: "done" })), { status: "done" });
  });

  it("treats missing or out-of-range values as no state", () => {
    for (const raw of [null, "", "x", "-1", "1.5", String(TOUR_STEPS.length)]) {
      assert.equal(parseTourState(raw), null, String(raw));
    }
  });
});

describe("shouldAutoStart", () => {
  it("starts for a brand-new player on an ordinary page", () => {
    assert.equal(shouldAutoStart(null, 0, "/", ""), true);
  });

  it("waits for progression, and skips players who already played or already saw the tour", () => {
    assert.equal(shouldAutoStart(null, undefined, "/", ""), false);
    assert.equal(shouldAutoStart(null, 3, "/", ""), false);
    assert.equal(shouldAutoStart({ status: "done" }, 0, "/", ""), false);
    assert.equal(shouldAutoStart({ status: "active", step: 2 }, 0, "/", ""), false);
  });

  it("leaves visitors who followed a profile or room invite link where they are", () => {
    assert.equal(shouldAutoStart(null, 0, "/profile/0xabc", ""), false);
    assert.equal(shouldAutoStart(null, 0, "/play", "?invite=ABCD1234"), false);
    assert.equal(shouldAutoStart(null, 0, "/", "?ref=KIEL1234"), true);
  });
});

describe("coachTip", () => {
  const base: CoachInput = { phase: "playing", boardLocked: true, myTurn: true, lineCount: 0, won: false };
  const seen = (...ids: CoachTipId[]) => new Set(ids);

  it("walks the draft: explain the board, then point at Lock Board, then nothing once locked", () => {
    const draft = { ...base, phase: "draft" as const, boardLocked: false };
    assert.equal(coachTip(draft, seen()), "draft");
    assert.equal(coachTip(draft, seen("draft")), "lock");
    assert.equal(coachTip({ ...draft, boardLocked: true }, seen("draft")), null);
  });

  it("teaches calling on the first turn, strategy on the next, and the bot's turn in between", () => {
    assert.equal(coachTip(base, seen()), "firstCall");
    assert.equal(coachTip({ ...base, myTurn: false }, seen("firstCall")), "botTurn");
    assert.equal(coachTip(base, seen("firstCall", "botTurn")), "strategy");
    assert.equal(coachTip(base, seen("firstCall", "botTurn", "strategy")), null);
  });

  it("keeps the bot-turn and strategy tips up until they're dismissed, even when the turn moves on", () => {
    assert.equal(coachTip(base, seen("firstCall"), "botTurn"), "botTurn");
    assert.equal(coachTip({ ...base, myTurn: false }, seen("firstCall", "botTurn"), "strategy"), "strategy");
    assert.equal(coachTip(base, seen("firstCall"), "firstCall"), "strategy", "firstCall is not sticky");
  });

  it("says nothing until the match view says whose turn it is", () => {
    // The phase flips to "playing" before the first match:state: guessing "not my turn" put up a sticky bot tip.
    assert.equal(coachTip({ ...base, myTurn: null }, seen("draft", "lock")), null);
    assert.equal(coachTip({ ...base, myTurn: null }, seen()), null);
  });

  it("lets the player's first turn replace a bot-turn tip still on screen", () => {
    assert.equal(coachTip({ ...base, myTurn: false }, seen()), "botTurn");
    assert.equal(coachTip(base, seen(), "botTurn"), "firstCall");
    assert.equal(coachTip({ ...base, myTurn: false }, seen("botTurn", "firstCall")), null);
  });

  it("celebrates the first line once, and closes with the result", () => {
    assert.equal(coachTip({ ...base, lineCount: 1 }, seen("firstCall")), "line");
    assert.equal(coachTip({ ...base, lineCount: 2 }, seen("firstCall", "line")), "strategy");
    assert.equal(coachTip({ ...base, phase: "finished", won: true }, seen()), "won");
    assert.equal(coachTip({ ...base, phase: "finished" }, seen()), "lost");
  });
});
