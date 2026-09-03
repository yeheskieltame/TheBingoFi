import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { levelForXp } from "@thebingofi/engine/progression";
import type { ProgressionView } from "@thebingofi/protocol";

import { GUEST_PROGRESSION, progressionFetchKey, resolveProgression } from "./progression.ts";

const SERVED: ProgressionView = {
  xp: 320,
  ...levelForXp(320),
  seasonPoints: 12,
  wins: 2,
  matchesPlayed: 5,
};

describe("resolveProgression", () => {
  it("gives a guest with no accountId the genuinely zeroed level-1 view", () => {
    const view = resolveProgression(null, null);
    assert.deepEqual(view, GUEST_PROGRESSION);
    assert.equal(view?.level, 1);
    assert.equal(view?.xp, 0);
    assert.equal(view?.wins, 0);
    assert.equal(view?.matchesPlayed, 0);
    // The level SIZE comes off the engine's own curve, never a copied constant.
    assert.equal(view?.xpForNextLevel, levelForXp(0).xpForNextLevel);
  });

  it("renders nothing while a known account's fetch is still in flight", () => {
    assert.equal(resolveProgression(null, "acct-1"), null);
  });

  it("hands back exactly what the server served for a known account", () => {
    assert.equal(resolveProgression(SERVED, "acct-1"), SERVED);
  });

  it("never shows one account the zero state just because a fetch failed", () => {
    // A failed fetch leaves `fetched` null - that is the loading/none state
    // above, not a fabricated zero row for a real account.
    assert.notEqual(resolveProgression(null, "acct-1"), GUEST_PROGRESSION);
  });
});

describe("progressionFetchKey", () => {
  it("is the same key however many consumers ask for it - one page, one GET", () => {
    // The shell's sidebar chip subscribes, then Home's banner does: the key
    // the provider's effect runs on must not change, or the second consumer
    // would fire a duplicate request (the bug this key exists to prevent).
    const one = progressionFetchKey("acct-1", "/", 1);
    assert.equal(progressionFetchKey("acct-1", "/", 2), one);
    assert.equal(progressionFetchKey("acct-1", "/", 3), one);
  });

  it("asks for nothing while no consumer needs a level", () => {
    // The compact chip alone (it prints no level, so it passes enabled=false),
    // or a live match, which renders no chrome at all.
    assert.equal(progressionFetchKey("acct-1", "/market", 0), null);
  });

  it("asks for nothing for a guest - the zero state is built, not fetched", () => {
    assert.equal(progressionFetchKey(null, "/", 2), null);
  });

  it("refetches once on the next page view, so Home shows the XP a match just earned", () => {
    assert.notEqual(progressionFetchKey("acct-1", "/", 1), progressionFetchKey("acct-1", "/play/match", 1));
  });

  it("refetches when the account itself changes", () => {
    assert.notEqual(progressionFetchKey("acct-1", "/", 1), progressionFetchKey("acct-2", "/", 1));
  });
});
