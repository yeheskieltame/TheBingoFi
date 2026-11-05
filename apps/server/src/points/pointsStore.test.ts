/**
 * The in-memory points backend - the semantics every dev run and realtime
 * test relies on. The Postgres backend is exercised by db/db.test.ts (opt-in).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

import { POINTS_CONFIG } from "@thebingofi/engine/points";
import { createPointsStore, type AccountLookup, type MatchRecord, type PointsStoreOptions } from "./pointsStore.ts";

const AT = new Date("2026-10-06T12:00:00Z");
const HOUR = 3_600_000;

/** A fake identity: wallet-linked unless listed as a guest, banned when listed. */
function accounts(opts: { guests?: string[]; banned?: string[] } = {}): AccountLookup {
  return {
    walletOf: async (id) => (opts.guests?.includes(id) ? null : `0x${id.padEnd(40, "0")}`),
    isBanned: async (id) => opts.banned?.includes(id) ?? false,
  };
}

function store(lookup: AccountLookup = accounts(), opts: PointsStoreOptions = {}) {
  return createPointsStore(lookup, undefined, opts);
}

function pvp(winner: string, loser: string, over: Partial<MatchRecord> = {}): MatchRecord {
  return {
    matchId: randomUUID(),
    roomCode: "ROOM1234",
    mode: "casual",
    botLevel: null,
    calls: 18,
    endReason: "bingo",
    startedAt: new Date(AT.getTime() - 5 * 60_000),
    endedAt: AT,
    participants: [
      { accountId: winner, nickname: `N-${winner}`, won: true, forfeited: false },
      { accountId: loser, nickname: `N-${loser}`, won: false, forfeited: false },
    ],
    ...over,
  };
}

function vsBot(accountId: string, level: number, won: boolean, at = AT): MatchRecord {
  return {
    ...pvp(accountId, "unused", { botLevel: level, endedAt: at }),
    participants: [{ accountId, nickname: `N-${accountId}`, won, forfeited: false }],
  };
}

describe("points store (in-memory): match awards", () => {
  it("a PvP win pays the wallet-linked winner; the guest loser earns nothing", async () => {
    const points = store(accounts({ guests: ["g"] }));
    const result = await points.recordMatch(pvp("a", "g"));
    assert.equal(result.recorded, true);
    assert.deepEqual(result.awards, [
      { accountId: "a", kind: "match_played", delta: 2 },
      { accountId: "a", kind: "match_won", delta: 10 },
    ]);
    assert.equal(await points.seasonBalance("a"), 12);
    assert.equal(await points.seasonBalance("g"), 0);
  });

  it("recording the same match twice is a no-op", async () => {
    const points = store();
    const record = pvp("a", "b");
    await points.recordMatch(record);
    const replay = await points.recordMatch(record);
    assert.deepEqual(replay, { recorded: false, awards: [], flags: [], repeatPair: [] });
    assert.equal(await points.seasonBalance("a"), 12);
    assert.equal(await points.seasonBalance("b"), 2);
  });

  it("a match under 8 calls records but pays nothing", async () => {
    const points = store();
    const result = await points.recordMatch(pvp("a", "b", { calls: 7 }));
    assert.equal(result.recorded, true);
    assert.deepEqual(result.awards, []);
  });

  it("a banned account earns nothing", async () => {
    const points = store(accounts({ banned: ["a"] }));
    const result = await points.recordMatch(pvp("a", "b"));
    assert.deepEqual(result.awards, [{ accountId: "b", kind: "match_played", delta: 2 }]);
  });

  it("the same pair pays for 3 matches in 24h, then nothing; older matches fall out of the window", async () => {
    const points = store();
    const at = (hoursAgo: number) => new Date(AT.getTime() - hoursAgo * HOUR);
    await points.recordMatch(pvp("a", "b", { endedAt: at(30) })); // outside the 24h window
    for (const hoursAgo of [3, 2, 1]) {
      const result = await points.recordMatch(pvp("a", "b", { endedAt: at(hoursAgo) }));
      assert.equal(result.awards.length, 3);
      assert.deepEqual(result.repeatPair, []);
    }
    const fourth = await points.recordMatch(pvp("a", "b"));
    assert.deepEqual(fourth.awards, [], "4th match within 24h");
    assert.deepEqual([...fourth.repeatPair].sort(), ["a", "b"], "both seats hit the limit (no Club Battle win)");
    assert.equal((await points.recordMatch(pvp("a", "c"))).awards.length, 3, "a new opponent is unaffected");
  });

  it("bot farming stops at the bot cap; the BP keep counting toward the daily cap", async () => {
    const points = store();
    let botEarned = 0;
    for (let i = 0; i < 12; i++) {
      for (const award of (await points.recordMatch(vsBot("h", 10, true))).awards) botEarned += award.delta;
    }
    assert.equal(botEarned, POINTS_CONFIG.botDailyCap);
    assert.equal((await points.summary("h", AT)).earnedToday, POINTS_CONFIG.botDailyCap);

    // Human matches still pay the same day.
    const human = (await points.recordMatch(pvp("h", "x"))).awards.filter((award) => award.accountId === "h");
    assert.deepEqual(
      human.map((award) => award.delta),
      [2, 10],
    );
    // And the bot cap resets the next UTC day.
    const tomorrow = new Date(AT.getTime() + 24 * HOUR);
    assert.equal((await points.recordMatch(vsBot("h", 10, true, tomorrow))).awards.length, 2);
  });

  it("the daily cap covers every source", async () => {
    const points = store(accounts(), { config: { ...POINTS_CONFIG, dailyCap: 30 } });
    assert.equal(
      await points.awardQuest({ accountId: "a", questId: "q1", periodKey: "p", seasonPoints: 20, at: AT }),
      20,
    );
    assert.equal(await points.awardDaily({ accountId: "a", date: "2026-10-06", score: 900, at: AT }), 9);
    const match = await points.recordMatch(pvp("a", "b"));
    assert.deepEqual(
      match.awards.filter((x) => x.accountId === "a"),
      [{ accountId: "a", kind: "match_played", delta: 1 }],
    );
    assert.equal((await points.summary("a", AT)).earnedToday, 30);
  });

  it("a quest pays in full past the daily cap; matches after it earn nothing more that day", async () => {
    const points = store(accounts(), { config: { ...POINTS_CONFIG, dailyCap: 30 } });
    const quest = { accountId: "a", questId: "q1", periodKey: "p", seasonPoints: 20, at: AT };
    assert.equal(await points.awardQuest(quest), 20);
    assert.equal(await points.awardQuest({ ...quest, questId: "q2" }), 20, "not clamped to the 10 left under the cap");
    const match = await points.recordMatch(pvp("a", "b"));
    assert.deepEqual(
      match.awards.filter((x) => x.accountId === "a"),
      [],
    );
    assert.equal(await points.seasonBalance("a"), 40);
  });

  it("currentSeasonId: the running season, else the latest", async () => {
    const s1 = { id: "S1", name: "Season 1", startsAt: new Date(0), endsAt: new Date(1), snapshotAt: new Date(1) };
    const s2 = { id: "S2", name: "Season 2", startsAt: new Date(2), endsAt: null, snapshotAt: null };
    assert.equal(await store(accounts(), { seasons: [s1, s2] }).currentSeasonId(), "S2");
    assert.equal(await store(accounts(), { seasons: [s1] }).currentSeasonId(), "S1");
    assert.equal(await store().currentSeasonId(), "S1");
  });

  it("no running season, or a frozen one, pays nothing but still records", async () => {
    const ended = { id: "S0", name: "Season 0", startsAt: new Date(0), endsAt: new Date(1), snapshotAt: new Date(1) };
    for (const seasons of [[ended], [{ ...ended, endsAt: null }]]) {
      const points = store(accounts(), { seasons });
      const result = await points.recordMatch(pvp("a", "b"));
      assert.equal(result.recorded, true);
      assert.deepEqual(result.awards, []);
      assert.equal(await points.awardQuest({ accountId: "a", questId: "q", periodKey: "p", seasonPoints: 5 }), 0);
    }
  });
});

describe("points store (in-memory): quest and daily awards", () => {
  it("a quest period pays once", async () => {
    const points = store();
    const award = { accountId: "a", questId: "daily_win_1_match", periodKey: "2026-10-06", seasonPoints: 20, at: AT };
    assert.equal(await points.awardQuest(award), 20);
    assert.equal(await points.awardQuest(award), 0);
    assert.equal(await points.awardQuest({ ...award, periodKey: "2026-10-07" }), 20);
    assert.equal(await points.seasonBalance("a"), 40);
  });

  it("the daily challenge pays floor(score / 100), once per date, wallet-linked only", async () => {
    const points = store(accounts({ guests: ["g"] }));
    assert.equal(await points.awardDaily({ accountId: "a", date: "2026-10-06", score: 1000, at: AT }), 10);
    assert.equal(await points.awardDaily({ accountId: "a", date: "2026-10-06", score: 1000, at: AT }), 0);
    assert.equal(await points.awardDaily({ accountId: "g", date: "2026-10-06", score: 1000, at: AT }), 0);
  });

  it("a Daily-only player is listed under their Daily name; the first name sticks", async () => {
    const points = store();
    await points.awardDaily({ accountId: "a", date: "2026-10-06", score: 900, nickname: "Ella", at: AT });
    await points.awardDaily({ accountId: "a", date: "2026-10-07", score: 900, nickname: "Other", at: AT });
    assert.equal((await points.leaderboard()).entries[0]!.nickname, "Ella");
  });
});

describe("points store (in-memory): review flags", () => {
  it("bot_farm at 30 bot wins in 24h, raised once while open", async () => {
    const points = store();
    const raised = [];
    for (let i = 0; i < 31; i++) raised.push(...(await points.recordMatch(vsBot("h", 1, true))).flags);
    assert.equal(raised.length, 1);
    assert.equal(raised[0]!.kind, "bot_farm");
    assert.equal(raised[0]!.detail.count24h, 30);
  });

  it("forfeit_rate at 10 forfeits in 24h", async () => {
    const points = store();
    const raised = [];
    for (let i = 0; i < 10; i++) {
      const record = pvp(`w${i}`, "quitter");
      raised.push(
        ...(
          await points.recordMatch({
            ...record,
            endReason: "forfeit",
            participants: [record.participants[0]!, { ...record.participants[1]!, forfeited: true }],
          })
        ).flags,
      );
    }
    assert.deepEqual(
      raised.map((f) => [f.accountId, f.kind]),
      [["quitter", "forfeit_rate"]],
    );
  });

  it("repeat_opponent flags both accounts when a pair reaches 10 matches in 24h", async () => {
    const points = store();
    const raised = [];
    for (let i = 0; i < 10; i++) raised.push(...(await points.recordMatch(pvp("a", "b"))).flags);
    assert.deepEqual(raised.map((f) => [f.accountId, f.kind, f.detail.opponent]).sort(), [
      ["a", "repeat_opponent", "b"],
      ["b", "repeat_opponent", "a"],
    ]);
  });

  it("BIN-68: a win over no established opponent pays played only; 5 of them in a UTC day raise farmed_wins", async () => {
    const points = store();
    const farmed = (guest: string, at: Date) => {
      const record = pvp("host", guest, { endedAt: at });
      const [win, loss] = record.participants;
      return { ...record, participants: [{ ...win!, winCounted: false }, loss!] };
    };
    const first = await points.recordMatch(farmed("g0", AT));
    assert.deepEqual(
      first.awards.filter((a) => a.accountId === "host").map((a) => a.kind),
      ["match_played"],
      "no match_won BP",
    );
    const raised = [];
    for (let i = 1; i < 6; i++) raised.push(...(await points.recordMatch(farmed(`g${i}`, AT))).flags);
    assert.deepEqual(
      raised.map((f) => [f.accountId, f.kind, f.detail.uncounted]),
      [["host", "farmed_wins", 5]],
      "raised once, at the 5th, and only while open",
    );

    // Mostly counted wins: a strong player beating a few newcomers is not flagged.
    const veteran = store();
    for (let i = 0; i < 6; i++) await veteran.recordMatch(pvp("pro", `rival${i}`));
    const flags = [];
    for (let i = 0; i < 5; i++) {
      const record = pvp("pro", `newbie${i}`);
      const [win, loss] = record.participants;
      flags.push(
        ...(await veteran.recordMatch({ ...record, participants: [{ ...win!, winCounted: false }, loss!] })).flags,
      );
    }
    assert.deepEqual(flags, []);
  });
});

describe("points store (in-memory): summary and leaderboard", () => {
  it("summary: eligibility, rank only with a positive balance, today's earnings and the cap", async () => {
    const points = store(accounts({ guests: ["g"] }));
    assert.deepEqual(await points.summary("g", AT), {
      seasonId: "S1",
      seasonName: "Season 1",
      balance: 0,
      eligible: false,
      earnedToday: 0,
      dailyCap: POINTS_CONFIG.dailyCap,
    });
    await points.recordMatch(pvp("a", "b"));
    const a = await points.summary("a", AT);
    assert.equal(a.eligible, true);
    assert.equal(a.balance, 12);
    assert.equal(a.rank, 1);
    assert.equal((await points.summary("b", AT)).rank, 2);
  });

  it("leaderboard: wallet-linked, non-banned, positive balances with competition ranks", async () => {
    const points = store(accounts({ banned: ["banned"] }));
    await points.recordMatch(pvp("a", "b"));
    await points.recordMatch(pvp("c", "d"));
    await points.recordMatch(pvp("banned", "e"));
    await points.awardQuest({ accountId: "q", questId: "x", periodKey: "p", seasonPoints: 3 });

    const board = await points.leaderboard();
    assert.equal(board.seasonId, "S1");
    assert.deepEqual(
      board.entries.map((e) => [e.rank, e.nickname, e.balance]),
      [
        [1, "N-a", 12],
        [1, "N-c", 12],
        [3, "0xq000...0000", 3], // never played a match: the short wallet stands in for a nickname
        [4, "N-b", 2],
        [4, "N-d", 2],
        [4, "N-e", 2],
      ],
    );
    assert.ok(board.entries.every((e) => e.wallet.startsWith("0x")));
  });
});
