import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  awardsForMatch,
  botWinPoints,
  clampToCap,
  dailyChallengeAward,
  flagsFor,
  isEligible,
  matchCounts,
  type MatchAwardInput,
  type MatchAwardParticipant,
  pairKey,
  POINTS_CONFIG,
  questAward,
} from "./points.ts";
import { playChallenge } from "../daily/challenge.ts";

function seat(accountId: string, over: Partial<MatchAwardParticipant> = {}): MatchAwardParticipant {
  return {
    accountId,
    won: false,
    forfeited: false,
    walletLinked: true,
    earnedToday: 0,
    botEarnedToday: 0,
    ...over,
  };
}

function pvp(over: Partial<MatchAwardInput> = {}): MatchAwardInput {
  return { participants: [seat("a", { won: true }), seat("b")], botLevel: null, calls: 12, ...over };
}

describe("POINTS_CONFIG", () => {
  it("holds the owner's defaults", () => {
    assert.equal(POINTS_CONFIG.matchPlayed, 2);
    assert.equal(POINTS_CONFIG.winVsHuman, 10);
    assert.deepEqual(POINTS_CONFIG.winVsBot, [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    assert.equal(POINTS_CONFIG.botDailyCap, 50);
    assert.equal(POINTS_CONFIG.dailyCap, 300);
    assert.equal(POINTS_CONFIG.minCalls, 8);
    assert.equal(POINTS_CONFIG.repeatPairLimit, 3);
  });
});

describe("pairKey / isEligible / clampToCap", () => {
  it("pairKey is order-independent", () => {
    assert.equal(pairKey("x", "y"), pairKey("y", "x"));
    assert.notEqual(pairKey("x", "y"), pairKey("x", "z"));
  });
  it("eligibility needs a linked wallet and no ban", () => {
    assert.equal(isEligible({ walletLinked: true }), true);
    assert.equal(isEligible({ walletLinked: false }), false);
    assert.equal(isEligible({ walletLinked: true, banned: true }), false);
  });
  it("clampToCap never goes negative and never exceeds the raw amount", () => {
    assert.equal(clampToCap(10, 0, 300), 10);
    assert.equal(clampToCap(10, 295, 300), 5);
    assert.equal(clampToCap(10, 300, 300), 0);
    assert.equal(clampToCap(10, 310, 300), 0);
  });
});

describe("awardsForMatch: human matches", () => {
  it("winner gets played + won, loser gets played", () => {
    assert.deepEqual(awardsForMatch(pvp()), [
      { accountId: "a", kind: "match_played", delta: 2 },
      { accountId: "a", kind: "match_won", delta: 10 },
      { accountId: "b", kind: "match_played", delta: 2 },
    ]);
  });

  it("a guest (no wallet) earns nothing; the wallet-linked opponent still does", () => {
    const awards = awardsForMatch(
      pvp({ participants: [seat("a", { won: true }), seat("b", { walletLinked: false })] }),
    );
    assert.deepEqual(
      awards.map((a) => a.accountId),
      ["a", "a"],
    );
    const guestWins = awardsForMatch(pvp({ participants: [seat("a", { won: true, walletLinked: false }), seat("b")] }));
    assert.deepEqual(guestWins, [{ accountId: "b", kind: "match_played", delta: 2 }]);
  });

  it("a banned account earns nothing", () => {
    const awards = awardsForMatch(pvp({ participants: [seat("a", { won: true, banned: true }), seat("b")] }));
    assert.deepEqual(awards, [{ accountId: "b", kind: "match_played", delta: 2 }]);
  });

  it("a match under minCalls gives nobody match BP", () => {
    assert.deepEqual(awardsForMatch(pvp({ calls: 7 })), []);
    assert.equal(awardsForMatch(pvp({ calls: 8 })).length, 3);
  });

  it("matchCounts is the one minCalls gate: under it a match counts for nothing, at it it counts", () => {
    assert.equal(matchCounts(0), false, "a 0-call forfeit");
    assert.equal(matchCounts(POINTS_CONFIG.minCalls - 1), false);
    assert.equal(matchCounts(POINTS_CONFIG.minCalls), true);
    assert.equal(matchCounts(3, { ...POINTS_CONFIG, minCalls: 3 }), true, "the back office's value wins");
  });

  it("a forfeited seat earns nothing; the player left standing still wins", () => {
    const awards = awardsForMatch(pvp({ participants: [seat("a", { won: true }), seat("b", { forfeited: true })] }));
    assert.deepEqual(awards, [
      { accountId: "a", kind: "match_played", delta: 2 },
      { accountId: "a", kind: "match_won", delta: 10 },
    ]);
  });

  it("repeat-opponent dampening: a pair with 3+ matches together in 24h earns 0 match BP", () => {
    const counts = { [pairKey("a", "b")]: 2 };
    assert.equal(awardsForMatch(pvp({ pairMatchesLast24h: counts })).length, 3, "2 earlier matches: still awarded");
    assert.deepEqual(awardsForMatch(pvp({ pairMatchesLast24h: { [pairKey("b", "a")]: 3 } })), []);
  });

  it("dampening only hits the repeat pair, not a third player in the same match", () => {
    const awards = awardsForMatch({
      participants: [seat("a", { won: true }), seat("b"), seat("c")],
      botLevel: null,
      calls: 12,
      pairMatchesLast24h: { [pairKey("a", "b")]: 5, [pairKey("a", "c")]: 0 },
    });
    assert.deepEqual(awards, [{ accountId: "c", kind: "match_played", delta: 2 }]);
  });

  it("the daily cap trims an award to what is left and drops a capped-out one", () => {
    const awards = awardsForMatch(
      pvp({ participants: [seat("a", { won: true, earnedToday: 295 }), seat("b", { earnedToday: 300 })] }),
    );
    assert.deepEqual(awards, [
      { accountId: "a", kind: "match_played", delta: 2 },
      { accountId: "a", kind: "match_won", delta: 3 },
    ]);
  });

  it("bot-earned BP do not limit a human match", () => {
    const awards = awardsForMatch(pvp({ participants: [seat("a", { won: true, botEarnedToday: 50 }), seat("b")] }));
    assert.equal(awards.length, 3);
  });
});

describe("awardsForMatch: bot matches", () => {
  function vsBot(level: number, over: Partial<MatchAwardParticipant> = {}): MatchAwardInput {
    return { participants: [seat("h", { won: true, ...over })], botLevel: level, calls: 12 };
  }

  it("a bot win scales with the bot's level", () => {
    for (let level = 1; level <= 10; level++) {
      const won = awardsForMatch(vsBot(level)).find((a) => a.kind === "match_won");
      assert.equal(won?.delta, POINTS_CONFIG.winVsBot[level - 1], `level ${level}`);
    }
    assert.equal(botWinPoints(1), 1);
    assert.equal(botWinPoints(10), 5);
    assert.equal(botWinPoints(11), 0);
    assert.equal(botWinPoints(1.5), 0);
  });

  it("losing to a bot still earns match played", () => {
    assert.deepEqual(awardsForMatch(vsBot(5, { won: false })), [{ accountId: "h", kind: "match_played", delta: 2 }]);
  });

  it("bot-derived BP stop at the bot cap of 50 a day", () => {
    assert.deepEqual(awardsForMatch(vsBot(10, { botEarnedToday: 46, earnedToday: 46 })), [
      { accountId: "h", kind: "match_played", delta: 2 },
      { accountId: "h", kind: "match_won", delta: 2 },
    ]);
    assert.deepEqual(awardsForMatch(vsBot(10, { botEarnedToday: 50, earnedToday: 50 })), []);
  });

  it("the total cap applies to bot matches too", () => {
    assert.deepEqual(awardsForMatch(vsBot(10, { botEarnedToday: 0, earnedToday: 299 })), [
      { accountId: "h", kind: "match_played", delta: 1 },
    ]);
  });

  it("farming a bot all day tops out at exactly the bot cap", () => {
    let earned = 0;
    for (let match = 0; match < 40; match++) {
      for (const award of awardsForMatch(vsBot(10, { earnedToday: earned, botEarnedToday: earned }))) {
        earned += award.delta;
      }
    }
    assert.equal(earned, POINTS_CONFIG.botDailyCap);
  });

  it("min calls and eligibility apply to bot matches as well", () => {
    assert.deepEqual(awardsForMatch({ ...vsBot(10), calls: 5 }), []);
    assert.deepEqual(awardsForMatch(vsBot(10, { walletLinked: false })), []);
    assert.deepEqual(awardsForMatch(vsBot(10, { forfeited: true, won: false })), []);
  });
});

describe("questAward / dailyChallengeAward", () => {
  const linked = { walletLinked: true, earnedToday: 0 };

  it("a quest's seasonPoints become BP in full, eligibility-gated", () => {
    assert.equal(questAward(20, linked), 20);
    // Past the daily cap a quest still pays: it pays once per period, and a
    // capped-out quest could never be paid again (it is already completed).
    assert.equal(questAward(20, { ...linked, earnedToday: 290 }), 20);
    assert.equal(questAward(20, { ...linked, earnedToday: 300 }), 20);
    assert.equal(questAward(20, { walletLinked: false, earnedToday: 0 }), 0);
    assert.equal(questAward(20, { ...linked, banned: true }), 0);
    assert.equal(questAward(0, linked), 0);
  });

  it("daily challenge: floor(score / 100), max 10", () => {
    assert.equal(dailyChallengeAward(1000, linked), 10);
    assert.equal(dailyChallengeAward(999, linked), 9);
    assert.equal(dailyChallengeAward(100, linked), 1);
    assert.equal(dailyChallengeAward(99, linked), 0);
    assert.equal(dailyChallengeAward(5000, linked), 10);
    assert.equal(dailyChallengeAward(1000, { walletLinked: false, earnedToday: 0 }), 0);
    assert.equal(dailyChallengeAward(1000, { ...linked, earnedToday: 295 }), 5);
  });

  it("the best real daily score maps to exactly dailyChallengeMax", () => {
    // Rows 0 and 4, column 1 and both diagonals: 5 lines out of 16 cells, the fastest possible BINGO.
    const fastest = [0, 1, 2, 3, 4, 6, 8, 11, 12, 16, 18, 20, 21, 22, 23, 24];
    const board = Array.from({ length: 25 }, (_, i) => i + 1);
    const sequence = [...fastest.map((i) => i + 1), ...board.filter((n) => !fastest.includes(n - 1))];
    const best = playChallenge(board, "2026-08-10", sequence);
    assert.equal(best.callsToBingo, 16);
    assert.equal(dailyChallengeAward(best.score, linked), POINTS_CONFIG.dailyChallengeMax);
  });
});

describe("flagsFor", () => {
  it("raises each flag at its threshold", () => {
    assert.deepEqual(flagsFor({ botWins24h: 29, forfeits24h: 9, maxPairMatches24h: 9 }), []);
    assert.deepEqual(flagsFor({ botWins24h: 30, forfeits24h: 10, maxPairMatches24h: 10 }), [
      "bot_farm",
      "forfeit_rate",
      "repeat_opponent",
    ]);
  });
});
