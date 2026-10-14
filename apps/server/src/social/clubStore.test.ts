import { test } from "node:test";
import assert from "node:assert/strict";

import { EngineError } from "@thebingofi/engine";

import { CLUB_MAX_MEMBERS, createClubStore, validateClubName, validateClubTag, weeklyGoal } from "./clubStore.ts";

const W = "2026-W42";
const code = (code: string) => (err: unknown) => err instanceof EngineError && err.code === code;
const member = (id: string) => ({ accountId: id, nickname: `P-${id}` });

test("names and tags: trimmed, any script, masked words and odd characters refused", () => {
  assert.equal(validateClubName("  Bingo   Bears "), "Bingo Bears");
  assert.equal(validateClubName("빙고 클럽"), "빙고 클럽");
  assert.throws(() => validateClubName("ab"), code("INVALID_CLUB_NAME"));
  assert.throws(() => validateClubName("shit squad"), code("INVALID_CLUB_NAME"));
  assert.throws(() => validateClubName("<script>"), code("INVALID_CLUB_NAME"));
  assert.equal(validateClubTag("bb7"), "BB7");
  assert.throws(() => validateClubTag("TOOLONG"), code("INVALID_CLUB_NAME"));
});

test("weekly goal is 5 wins a member, between 10 and 100", () => {
  assert.deepEqual([1, 2, 4, 30].map(weeklyGoal), [10, 10, 20, 100]);
});

test("create, join, standings by top members' wins, and the weekly goal", async () => {
  const clubs = createClubStore(null);
  const a = await clubs.create(member("a"), "Alpha", "AAA");
  const b = await clubs.create(member("b"), "Beta", "BBB");
  await clubs.join(member("c"), a);
  await assert.rejects(clubs.create(member("c"), "Gamma", "CCC"), code("ALREADY_IN_CLUB"));
  await assert.rejects(clubs.create(member("d"), "alpha", "DDD"), code("CLUB_NAME_TAKEN"));
  await assert.rejects(clubs.join(member("c"), b), code("ALREADY_IN_CLUB"));

  await clubs.recordWin("b", W);
  await clubs.recordWin("b", W);
  for (let i = 0; i < 3; i++) await clubs.recordWin("a", W);
  assert.equal(await clubs.recordWin("nobody", W), undefined);

  const standings = await clubs.list(W);
  assert.deepEqual(
    standings.map((s) => [s.tag, s.score, s.rank, s.members]),
    [
      ["AAA", 3, 1, 2],
      ["BBB", 2, 2, 1],
    ],
  );

  const detail = (await clubs.detail(a, W, "c"))!;
  assert.deepEqual(detail.goal, { target: 10, progress: 3 });
  assert.deepEqual(
    detail.roster.map((m) => [m.nickname, m.wins, m.owner, m.me]),
    [
      ["P-a", 3, true, false],
      ["P-c", 0, false, true],
    ],
  );
  assert.ok(!JSON.stringify(detail).includes('"a"'), "no account id in the view");

  let last;
  for (let i = 0; i < 7; i++) last = await clubs.recordWin("c", W);
  assert.equal(last?.reachedGoal, true, "the 10th win reaches the goal");
  assert.equal((await clubs.recordWin("c", W))?.reachedGoal, false, "and only once");
});

test("leaving hands an owner's club to the oldest member, and the last one out closes it", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("a"), "Alpha", "AAA");
  await clubs.join(member("b"), id);
  await clubs.join(member("c"), id);
  await clubs.leave("a");
  assert.deepEqual(
    (await clubs.detail(id, W, undefined))!.roster.filter((m) => m.owner).map((m) => m.nickname),
    ["P-b"],
  );
  await clubs.leave("b");
  await clubs.leave("c");
  assert.equal(await clubs.detail(id, W, undefined), undefined);
  await assert.rejects(clubs.leave("c"), code("NOT_IN_CLUB"));
});

test("a club holds 30 members", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("owner"), "Full House", "FULL");
  for (let i = 1; i < CLUB_MAX_MEMBERS; i++) await clubs.join(member(`m${i}`), id);
  await assert.rejects(clubs.join(member("late"), id), code("CLUB_FULL"));
  await assert.rejects(clubs.join(member("late"), "no-such-club"), code("NOT_FOUND"));
});
