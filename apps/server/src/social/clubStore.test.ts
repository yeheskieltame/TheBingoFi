import { test } from "node:test";
import assert from "node:assert/strict";

import { EngineError } from "@thebingofi/engine";

import {
  CLUB_BOT_WINS_PER_DAY,
  CLUB_CARD_GAP_MS,
  CLUB_CARD_REPEAT_MS,
  CLUB_MAX_MEMBERS,
  createClubCardThrottle,
  createClubStore,
  validateClubName,
  validateClubTag,
  weeklyGoal,
} from "./clubStore.ts";

const W = "2026-W42";
const code = (code: string) => (err: unknown) => err instanceof EngineError && err.code === code;
const member = (id: string) => ({ accountId: id, nickname: `P-${id}` });

test("names and tags: trimmed, any script, masked words and odd characters refused", () => {
  assert.equal(validateClubName("  Bingo   Bears "), "Bingo Bears");
  assert.equal(validateClubName("빙고 클럽"), "빙고 클럽");
  assert.throws(() => validateClubName("ab"), code("INVALID_CLUB_NAME"));
  assert.throws(() => validateClubName("shit squad"), code("INVALID_CLUB_NAME"));
  assert.throws(() => validateClubName("<script>"), code("INVALID_CLUB_NAME"));
  assert.equal(validateClubName("\u{FF22}ingo Club"), "Bingo Club", "full-width folds to the same name");
  assert.equal(
    validateClubName("ㅋㅋㅋ 클럽"),
    "ㅋㅋㅋ 클럽",
    "compatibility jamo stay as typed (NFKC would break them)",
  );
  assert.throws(() => validateClubName("\u{421}\u{43E}\u{441}\u{43E}"), code("INVALID_CLUB_NAME"), "Cyrillic Coco");
  assert.throws(() => validateClubName("\u{3A4}\u{391}\u{39A}\u{39F}"), code("INVALID_CLUB_NAME"), "Greek Tako");
  assert.equal(validateClubName("Бинго Клуб"), "Бинго Клуб", "a real Russian name has letters with no Latin twin");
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
  assert.deepEqual(detail.goal, { target: 10, progress: 3, reached: false });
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

test("BIN-68: at most CLUB_BOT_WINS_PER_DAY VS Bot wins per account and UTC day count; human wins are not capped", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("a"), "Alpha", "AAA");
  const day = "2026-10-14";
  for (let i = 0; i < CLUB_BOT_WINS_PER_DAY; i++) assert.ok(await clubs.recordWin("a", W, day), `bot win ${i + 1}`);
  assert.equal(await clubs.recordWin("a", W, day), undefined, "past the cap");
  assert.ok(await clubs.recordWin("a", W), "a human win still counts");
  assert.ok(await clubs.recordWin("a", W, "2026-10-15"), "the next UTC day counts again");
  assert.equal((await clubs.detail(id, W, "a"))!.goal.progress, CLUB_BOT_WINS_PER_DAY + 2);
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
  await assert.rejects(clubs.join(member("m1"), id), code("ALREADY_IN_CLUB"), "a member of the full club");
});

test("a taken tag is CLUB_TAG_TAKEN, a taken name CLUB_NAME_TAKEN", async () => {
  const clubs = createClubStore(null);
  await clubs.create(member("a"), "Alpha", "AAA");
  await assert.rejects(clubs.create(member("b"), "Beta", "AAA"), code("CLUB_TAG_TAKEN"));
  await assert.rejects(clubs.create(member("b"), "ALPHA", "BBB"), code("CLUB_NAME_TAKEN"));
});

test("club ids: any letter case resolves to the canonical id; other spellings are no club", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("a"), "Alpha", "AAA");
  assert.equal(await clubs.join(member("b"), id.toUpperCase()), id);
  assert.equal((await clubs.detail(id.toUpperCase(), W, "b"))?.id, id);
  await assert.rejects(clubs.join(member("c"), id.replace(/-/g, "")), code("NOT_FOUND"));
  assert.equal(await clubs.detail(id.replace(/-/g, ""), W, undefined), undefined);
});

test("only current members count: a leaver's wins leave the score, the goal and the roster together", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("a"), "Alpha", "AAA");
  await clubs.join(member("b"), id);
  for (let i = 0; i < 3; i++) await clubs.recordWin("a", W);
  for (let i = 0; i < 2; i++) await clubs.recordWin("b", W);
  await clubs.leave("b");
  const after = (await clubs.detail(id, W, undefined))!;
  assert.equal(after.score, 3);
  assert.equal(after.goal.progress, 3);
  assert.equal(
    after.roster.reduce((sum, m) => sum + m.wins, 0),
    3,
  );
  assert.equal((await clubs.list(W))[0]!.score, 3);
  await clubs.join(member("b"), id);
  assert.equal((await clubs.detail(id, W, undefined))!.score, 5, "a rejoin the same week brings them back");
});

test("the weekly goal is announced once: a growing target doesn't re-fire it, a shrinking one fires on the next win", async () => {
  const grow = createClubStore(null);
  const owls = await grow.create(member("a"), "Owls", "OWL");
  await grow.join(member("b"), owls);
  let reached = 0;
  for (let i = 0; i < 10; i++) if ((await grow.recordWin("a", W))?.reachedGoal) reached++;
  assert.equal(reached, 1);
  await grow.join(member("c"), owls); // weeklyGoal(3) = 15
  for (let i = 0; i < 6; i++) if ((await grow.recordWin("c", W))?.reachedGoal) reached++;
  assert.equal(reached, 1, "no second card when a join raises the target");
  assert.deepEqual((await grow.detail(owls, W, undefined))!.goal, { target: 10, progress: 16, reached: true });

  const shrink = createClubStore(null);
  const jeju = await shrink.create(member("a"), "Jeju", "JJ");
  await shrink.join(member("b"), jeju);
  await shrink.join(member("c"), jeju); // target 15
  for (let i = 0; i < 12; i++) assert.equal((await shrink.recordWin("a", W))?.reachedGoal, false);
  await shrink.leave("c"); // target 10, progress 12
  assert.deepEqual((await shrink.detail(jeju, W, undefined))!.goal, { target: 10, progress: 12, reached: true });
  assert.deepEqual(await shrink.recordWin("b", W), { name: "Jeju", tag: "JJ", target: 10, reachedGoal: true });
  assert.equal((await shrink.recordWin("b", W))?.reachedGoal, false);
});

test("a departing owner hands the club to the oldest member still in it", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("a"), "Alpha", "AAA");
  await clubs.join(member("b"), id);
  await clubs.join(member("c"), id);
  await Promise.all([clubs.leave("a"), clubs.leave("b")]);
  assert.deepEqual(
    (await clubs.detail(id, W, "c"))!.roster.map((m) => [m.nickname, m.owner]),
    [["P-c", true]],
  );
});

test("the club feed scope: the club's tag and founding time, and each member's join time", async () => {
  const clubs = createClubStore(null);
  const id = await clubs.create(member("a"), "Alpha", "AAA");
  await clubs.join(member("b"), id);
  const scope = (await clubs.feedScope(id.toUpperCase()))!;
  assert.equal(scope.tag, "AAA");
  assert.deepEqual(scope.members.map((m) => m.accountId).sort(), ["a", "b"]);
  assert.ok(scope.members.every((m) => m.joinedAt >= scope.since));
  assert.equal(await clubs.feedScope("nope"), undefined);
});

test("club_joined cards: one per account per 10 minutes, one per account and club per week", () => {
  let now = 0;
  const cards = createClubCardThrottle(() => now);
  assert.equal(cards.shouldPost("a", "OWL"), true);
  assert.equal(cards.shouldPost("a", "OWL"), false, "a leave/rejoin loop");
  assert.equal(cards.shouldPost("b", "OWL"), true, "other players are unaffected");
  now += CLUB_CARD_GAP_MS;
  assert.equal(cards.shouldPost("a", "OWL"), false, "the same club again this week");
  assert.equal(cards.shouldPost("a", "BGL"), true, "a different club after the gap");
  now += CLUB_CARD_REPEAT_MS;
  assert.equal(cards.shouldPost("a", "OWL"), true);
});
