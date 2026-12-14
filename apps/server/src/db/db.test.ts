/**
 * Opt-in integration tests against a REAL Postgres: exercises migrate.ts (versioned migrations),
 * identity/identity.ts, api/questStore.ts, api/dailyLeaderboard.ts, and
 * plaza/plaza.ts's Postgres-backed implementations end-to-end - the
 * in-memory paths (used by every other test file, no Postgres required)
 * are already covered elsewhere (identity/identity.test.ts,
 * plaza/plaza.test.ts, realtime/realtime.test.ts, api/http.test.ts).
 *
 * SKIPPED BY DEFAULT. Requires BOTH `RUN_DB_TESTS=1` and a real
 * `DATABASE_URL` pointing at a scratch Postgres database (tables are
 * created via migrate() and then TRUNCATEd before each test - point this
 * at a database you don't mind wiping, never production):
 *
 *   RUN_DB_TESTS=1 DATABASE_URL=postgres://user@localhost:5432/thebingofi_test \
 *     node --test src/db/db.test.ts
 *
 * or `pnpm test:db` with DATABASE_URL exported in your shell.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { migrate } from "./migrate.ts";
import { pool } from "./pool.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { createQuestStore } from "../api/questStore.ts";
import { createCosmeticStore } from "../api/cosmeticStore.ts";
import { createLeaderboardStore } from "../api/dailyLeaderboard.ts";
import { createPlazaStore, PLAZA_HISTORY_LIMIT } from "../plaza/plaza.ts";
import { createActivityStore } from "../social/activityStore.ts";
import { createClubStore } from "../social/clubStore.ts";
import { createPointsStore, type MatchRecord } from "../points/pointsStore.ts";
import { createProgressionStore } from "../api/progressionStore.ts";
import { POINTS_CONFIG } from "@thebingofi/engine/points";
import type { GameEvent } from "@thebingofi/engine/quest";

const RUN = process.env.RUN_DB_TESTS === "1" && !!pool;
const skip = RUN ? false : "set RUN_DB_TESTS=1 and DATABASE_URL to a scratch Postgres database to run these";

test("db.test.ts setup", { skip }, async (t) => {
  await migrate(pool);
  await pool!.query(`TRUNCATE plaza_messages, quest_progress, daily_scores, players RESTART IDENTITY CASCADE`);
  await pool!.query(`TRUNCATE match_results, account_flags RESTART IDENTITY CASCADE`);

  await t.test("migrate() is idempotent - running it twice does not error", async () => {
    await migrate(pool);
  });

  await t.test("migrate() records 001 over a database the old boot-time schema.sql created", async () => {
    await pool!.query(`DELETE FROM schema_migrations WHERE version = '001'`); // baseline tables exist without its history row: a pre-migrations database
    await migrate(pool);
    const { rows } = await pool!.query<{ version: string }>(`SELECT version FROM schema_migrations`);
    assert.ok(rows.some((r) => r.version === "001"));
  });

  await t.test("migrate() rolls back a failing file: no partial table, no version row", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "migrations-"));
    writeFileSync(path.join(dir, "900_probe_ok.sql"), `CREATE TABLE probe_ok (x int);`);
    writeFileSync(path.join(dir, "901_probe_bad.sql"), `CREATE TABLE probe_bad (x int); SELECT no_such_fn();`);
    try {
      await assert.rejects(migrate(pool, dir), /901_probe_bad\.sql failed/);
      const versions = await pool!.query<{ version: string }>(`SELECT version FROM schema_migrations`);
      assert.ok(versions.rows.some((r) => r.version === "900"));
      assert.ok(!versions.rows.some((r) => r.version === "901"));
      const bad = await pool!.query(`SELECT to_regclass('probe_bad') AS t`);
      assert.equal(bad.rows[0].t, null);
    } finally {
      await pool!.query(`DROP TABLE IF EXISTS probe_ok, probe_bad`);
      await pool!.query(`DELETE FROM schema_migrations WHERE version IN ('900', '901')`);
      rmSync(dir, { recursive: true });
    }
  });

  // -- identity ------------------------------------------------------------

  await t.test("identity: hello() persists a real players row; reusing the token resolves the same id", async () => {
    const identity = createIdentityStore(pool);
    const first = await identity.hello();
    assert.equal(typeof first.playerId, "string");

    const row = await pool!.query<{ id: string; token_hash: string }>(
      `SELECT id, token_hash FROM players WHERE id = $1`,
      [first.playerId],
    );
    assert.equal(row.rows.length, 1);
    assert.notEqual(row.rows[0]!.token_hash, first.token, "only the HASH is stored, never the plaintext token");

    const second = await identity.hello(first.token);
    assert.equal(second.playerId, first.playerId);
    assert.equal(second.token, first.token);
  });

  await t.test(
    "identity: linkWallet persists the wallet and rejects a wallet already linked elsewhere (real unique constraint)",
    async () => {
      const identity = createIdentityStore(pool);
      const a = await identity.hello();
      const b = await identity.hello();

      await identity.linkWallet(a.playerId, "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
      const row = await pool!.query<{ wallet: string }>(`SELECT wallet FROM players WHERE id = $1`, [a.playerId]);
      assert.equal(row.rows[0]!.wallet, "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");

      await assert.rejects(
        () => identity.linkWallet(b.playerId, "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
        /already linked/i,
      );

      // A link is permanent: the account is never re-bound to another wallet.
      await assert.rejects(
        () => identity.linkWallet(a.playerId, "0xcccccccccccccccccccccccccccccccccccccccc"),
        (err: unknown) => (err as { code?: string }).code === "ACCOUNT_ALREADY_LINKED",
      );
      assert.equal(await identity.walletOf(a.playerId), "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
      assert.equal(await identity.walletOf(b.playerId), null);
      await assert.rejects(
        () => identity.linkWallet("00000000-0000-0000-0000-000000000000", "0xdddddddddddddddddddddddddddddddddddddddd"),
        (err: unknown) => (err as { code?: string }).code === "UNKNOWN_PLAYER",
      );
    },
  );

  await t.test(
    "identity: hello() reports the linked wallet, loginByWallet rotates the stored token_hash, isWalletLinked probes it",
    async () => {
      const identity = createIdentityStore(pool);
      const wallet = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
      const original = await identity.hello();
      assert.equal(original.wallet, null, "a brand-new row is a guest");

      assert.equal(await identity.isWalletLinked(wallet), false);
      await assert.rejects(() => identity.loginByWallet(wallet), /No account is linked/i);

      await identity.linkWallet(original.playerId, wallet);
      assert.equal(await identity.isWalletLinked(wallet), true);
      assert.equal((await identity.hello(original.token)).wallet, wallet);

      const login = await identity.loginByWallet(wallet);
      assert.equal(login.playerId, original.playerId);
      assert.equal(login.wallet, wallet);
      assert.notEqual(login.token, original.token);

      // Rotation, straight off the real row: the stored hash is the NEW
      // token's (never a plaintext), and the old token no longer resumes
      // the account at all.
      const row = await pool!.query<{ token_hash: string }>(`SELECT token_hash FROM players WHERE id = $1`, [
        original.playerId,
      ]);
      assert.notEqual(row.rows[0]!.token_hash, login.token, "only the HASH is stored, never the plaintext token");
      assert.notEqual(
        (await identity.hello(original.token)).playerId,
        original.playerId,
        "the pre-rotation token must be dead",
      );
      assert.equal((await identity.hello(login.token)).playerId, original.playerId);
    },
  );

  // -- quest store -----------------------------------------------------------

  await t.test(
    "questStore: recordEvent persists progress that a FRESH store instance (same pool) can read back",
    async () => {
      const identity = createIdentityStore(pool);
      const { playerId } = await identity.hello(); // quest_progress.player_id FKs to players(id)

      const store = createQuestStore(pool);
      const event: GameEvent = { type: "match_played", playerId };
      const result = await store.recordEvent(event, "2026-01-01");
      assert.ok(result.progress.some((p) => p.questId === "daily_play_3_matches" && p.count === 1));

      // A brand-new store instance sharing the same pool must see the same
      // row - proves this went to Postgres, not some in-process cache.
      const freshStore = createQuestStore(pool);
      const progress = await freshStore.getProgress(playerId, "2026-01-01");
      const entry = progress.find((p) => p.questId === "daily_play_3_matches" && p.periodKey === "2026-01-01");
      assert.ok(entry, "expected persisted progress for daily_play_3_matches");
      assert.equal(entry!.count, 1);
      assert.equal(entry!.completed, false);
    },
  );

  await t.test("questStore: recordEvent accumulates count across calls for the same player/quest/period", async () => {
    const identity = createIdentityStore(pool);
    const { playerId } = await identity.hello();
    const store = createQuestStore(pool);

    await store.recordEvent({ type: "match_played", playerId }, "2026-01-02");
    await store.recordEvent({ type: "match_played", playerId }, "2026-01-02");
    const result = await store.recordEvent({ type: "match_played", playerId }, "2026-01-02");

    const entry = result.progress.find((p) => p.questId === "daily_play_3_matches" && p.periodKey === "2026-01-02");
    assert.ok(entry);
    assert.equal(entry!.count, 3);
    assert.equal(entry!.completed, true, "target is 3 - should be completed on the 3rd event");
  });

  await t.test("cosmeticStore: a grant is kept once, in grant order (migration 010)", async () => {
    const { playerId } = await createIdentityStore(pool).hello();
    const store = createCosmeticStore(pool);
    await store.grant(playerId, "badge_bot_lv10_slayer");
    await store.grant(playerId, "frame_weekly_champion");
    await store.grant(playerId, "badge_bot_lv10_slayer");
    assert.deepEqual(await createCosmeticStore(pool).list(playerId), [
      "badge_bot_lv10_slayer",
      "frame_weekly_champion",
    ]);
  });

  await t.test(
    "questStore: only the current periods are read, and an event writes only the rows it changed",
    async () => {
      const { playerId } = await createIdentityStore(pool).hello();
      const store = createQuestStore(pool);
      const beatLv1: GameEvent = { type: "match_won", playerId, botLevel: 1 };
      await store.recordEvent(beatLv1, "2026-01-04", "S1"); // a Sunday, ISO week 2026-W01

      // Monday, a new week and season S2: none of the earlier rows is current.
      assert.deepEqual(await store.getProgress(playerId, "2026-01-05", "S2"), []);
      const xminOf = async () =>
        (
          await pool!.query<{ quest_id: string; period_key: string; xmin: string }>(
            `SELECT quest_id, period_key, xmin::text FROM quest_progress WHERE player_id = $1`,
            [playerId],
          )
        ).rows;
      const before = await xminOf();
      const s2 = await store.recordEvent(beatLv1, "2026-01-05", "S2");
      assert.ok(
        s2.completed.some((quest) => quest.id === "season_beat_bot_lv1"),
        "S1's ladder row doesn't block S2",
      );
      const after = await xminOf();
      for (const row of before) {
        const same = after.find((r) => r.quest_id === row.quest_id && r.period_key === row.period_key);
        assert.equal(same?.xmin, row.xmin, `${row.quest_id}/${row.period_key} was rewritten`);
      }
    },
  );

  // -- daily (bearer auth + leaderboard) ------------------------------------

  await t.test("identity: resolveToken finds a token's account read-only, never minting a row", async () => {
    const identity = createIdentityStore(pool);
    const { playerId, token } = await identity.hello();
    const count = async () => (await pool!.query(`SELECT 1 FROM players`)).rows.length;
    const before = await count();

    assert.deepEqual(await identity.resolveToken(token), { playerId, wallet: null });
    assert.equal(await identity.resolveToken("no-such-token"), undefined);
    assert.equal(await count(), before, "resolveToken must not create accounts");
  });

  const board = Array.from({ length: 25 }, (_, i) => i + 1);

  await t.test("dailyLeaderboard: submit + leaderboard round-trip via Postgres, board stored", async () => {
    const store = createLeaderboardStore(pool);
    const accountId = await linkedAccount();

    const result = await store.submitScore("2026-02-01", {
      nickname: "Alice",
      score: 500,
      callsToBingo: 21,
      accountId,
      board,
    });
    assert.equal(result.inserted, true);
    assert.deepEqual(
      (await store.getLeaderboard("2026-02-01")).map((e) => ({
        nickname: e.nickname,
        score: e.score,
        callsToBingo: e.callsToBingo,
      })),
      [{ nickname: "Alice", score: 500, callsToBingo: 21 }],
    );
    const row = await pool!.query<{ board: number[] }>(`SELECT board FROM daily_scores WHERE player_id = $1`, [
      accountId,
    ]);
    assert.deepEqual(row.rows[0]!.board, board);
  });

  await t.test("dailyLeaderboard: the first play of the day is final (ON CONFLICT DO NOTHING)", async () => {
    const store = createLeaderboardStore(pool);
    const accountId = await linkedAccount();

    await store.submitScore("2026-02-02", { nickname: "Bob", score: 300, callsToBingo: 23, accountId, board });
    const repeat = await store.submitScore("2026-02-02", {
      nickname: "Bobby",
      score: 900,
      callsToBingo: 17,
      accountId,
      board: [...board].reverse(),
    });

    assert.equal(repeat.inserted, false);
    assert.deepEqual(repeat.play, { nickname: "Bob", score: 300, callsToBingo: 23, board });
    assert.deepEqual(
      (await store.getLeaderboard("2026-02-02")).map((e) => ({
        nickname: e.nickname,
        score: e.score,
        callsToBingo: e.callsToBingo,
      })),
      [{ nickname: "Bob", score: 300, callsToBingo: 23 }],
    );
    assert.deepEqual(await store.getPlayedDates(accountId), ["2026-02-02"]);
  });

  await t.test("dailyLeaderboard: equal scores rank by submitted_at, earliest first", async () => {
    const store = createLeaderboardStore(pool);
    for (const nickname of ["Zed", "Amy", "Kim"]) {
      const accountId = await linkedAccount();
      await store.submitScore("2026-02-03", { nickname, score: 700, callsToBingo: 19, accountId, board });
    }
    const names = (await store.getLeaderboard("2026-02-03")).map((e) => e.nickname);
    assert.deepEqual(names, ["Zed", "Amy", "Kim"]);
  });

  await t.test("dailyLeaderboard: only the viewer's row carries `me`, whatever its nickname", async () => {
    const store = createLeaderboardStore(pool);
    const [a, b] = [await linkedAccount(), await linkedAccount()];
    await store.submitScore("2026-02-04", { nickname: "Ella", score: 700, callsToBingo: 19, accountId: a, board });
    await store.submitScore("2026-02-04", { nickname: "Ella", score: 600, callsToBingo: 20, accountId: b, board });
    assert.deepEqual(
      (await store.getLeaderboard("2026-02-04", b)).map((e) => e.me),
      [undefined, true],
    );
    assert.ok((await store.getLeaderboard("2026-02-04")).every((e) => e.me === undefined));
  });

  // -- plaza ---------------------------------------------------------------

  await t.test(
    "plaza: addMessage persists to Postgres; a FRESH store instance sees the same history, oldest -> newest",
    async () => {
      const store = createPlazaStore(pool);
      const accountId = (await createIdentityStore(pool).hello()).playerId;

      await store.addMessage("socket-1", { nickname: "Alice", text: "first" }, 1_000, accountId);
      await store.addMessage("socket-2", { nickname: "Bob", text: "second" }, 2_000);

      const freshStore = createPlazaStore(pool);
      const history = await freshStore.getHistory();
      const texts = history.map((m) => m.text);
      assert.ok(texts.indexOf("first") < texts.indexOf("second"), "oldest -> newest ordering");

      const row = await pool!.query<{ player_id: string | null }>(
        `SELECT player_id FROM plaza_messages WHERE text = $1`,
        ["first"],
      );
      assert.equal(row.rows[0]!.player_id, accountId, "accountId is persisted when the socket had one");

      const guestRow = await pool!.query<{ player_id: string | null }>(
        `SELECT player_id FROM plaza_messages WHERE text = $1`,
        ["second"],
      );
      assert.equal(guestRow.rows[0]!.player_id, null, "no accountId supplied -> player_id stays NULL (guest chat)");
    },
  );

  await t.test("profile links: a wallet-linked author shows its wallet on plaza posts and daily rows", async () => {
    const identity = createIdentityStore(pool);
    const accountId = (await identity.hello()).playerId;
    const wallet = "0x1111111111111111111111111111111111111111";
    await identity.linkWallet(accountId, wallet);
    assert.deepEqual(await identity.accountByWallet(wallet), { playerId: accountId, nickname: null });
    assert.equal(await identity.accountByWallet("0x2222222222222222222222222222222222222222"), undefined);

    await createPlazaStore(pool).addMessage("socket-w", { nickname: "Wally", text: "linked post" }, 3_000, accountId);
    const post = (await createPlazaStore(pool).getHistory()).find((m) => m.text === "linked post");
    assert.equal(post?.wallet, wallet);

    const scores = createLeaderboardStore(pool);
    await scores.submitScore("2026-02-09", { nickname: "Wally", score: 400, callsToBingo: 20, accountId, board });
    assert.deepEqual(await scores.getLeaderboard("2026-02-09"), [
      { nickname: "Wally", score: 400, callsToBingo: 20, wallet },
    ]);
  });

  await t.test("feed: cards persist with stamps; three plaza reports hide a message", async () => {
    const identity = createIdentityStore(pool);
    const [a, b] = [(await identity.hello()).playerId, (await identity.hello()).playerId];
    const feed = createActivityStore(pool);
    const card = await feed.add({ accountId: a, nickname: "Ann", data: { kind: "level_up", level: 4 } }, 10_000);
    assert.deepEqual(card.reactions, {});
    assert.deepEqual(await feed.react(card.id, b, "fire"), {
      eventId: card.id,
      reactions: { fire: 1 },
      mine: ["fire"],
    });
    const [listed] = await createActivityStore(pool).list(b);
    assert.equal(listed!.id, card.id);
    assert.deepEqual(listed!.data, { kind: "level_up", level: 4 });
    assert.deepEqual(listed!.mine, ["fire"]);
    assert.deepEqual((await feed.react(card.id, b, "fire"))!.reactions, {});
    assert.equal(await feed.react("not-a-uuid", b, "fire"), undefined);

    const plaza = createPlazaStore(pool);
    const message = await plaza.addMessage("socket-r", { nickname: "Ann", text: "report me" }, 11_000, a);
    const reporters = [b, (await identity.hello()).playerId, (await identity.hello()).playerId];
    const hidden = [];
    for (const reporter of reporters) hidden.push((await plaza.report(message.id, reporter))?.hidden);
    assert.deepEqual(hidden, [false, false, true]);
    assert.ok((await plaza.getHistory()).every((m) => m.id !== message.id));
  });

  await t.test("clubs: found, join, credit wins, standings, ownership hand-over and closing", async () => {
    const identity = createIdentityStore(pool);
    const [a, b, c] = [
      (await identity.hello()).playerId,
      (await identity.hello()).playerId,
      (await identity.hello()).playerId,
    ];
    const clubs = createClubStore(pool);
    const week = "2026-W42";
    const alpha = await clubs.create({ accountId: a, nickname: "Ann" }, "Alpha", "AAA");
    await clubs.join({ accountId: b, nickname: "Ben" }, alpha);
    await assert.rejects(clubs.create({ accountId: c, nickname: "Cy" }, "ALPHA", "ZZZ"), /taken/);
    await assert.rejects(clubs.create({ accountId: b, nickname: "Ben" }, "Other", "OTH"), /Leave your club/);
    await assert.rejects(clubs.join({ accountId: c, nickname: "Cy" }, "not-a-uuid"), /No such club/);
    assert.equal(await clubs.clubOf(b), alpha);

    await clubs.recordWin(a, week);
    const credited = await clubs.recordWin(b, week);
    assert.deepEqual(credited, { name: "Alpha", tag: "AAA", target: 10, reachedGoal: false });
    const [standing] = await clubs.list(week);
    assert.deepEqual({ ...standing }, { id: alpha, name: "Alpha", tag: "AAA", members: 2, score: 2, rank: 1 });

    const view = (await clubs.detail(alpha, week, b))!;
    assert.deepEqual(view.goal, { target: 10, progress: 2, reached: false });
    assert.deepEqual(
      view.roster.map((m) => [m.nickname, m.wins, m.owner, m.me]),
      [
        ["Ann", 1, true, false],
        ["Ben", 1, false, true],
      ],
    );

    await clubs.leave(a);
    assert.deepEqual(
      (await clubs.detail(alpha, week, undefined))!.roster.map((m) => [m.nickname, m.owner]),
      [["Ben", true]],
    );
    await clubs.leave(b);
    assert.equal(await clubs.detail(alpha, week, undefined), undefined);
    await assert.rejects(clubs.leave(b), /not in a club/);
  });

  // -- clubs under concurrency (social/clubStore.ts's club row lock) -----------

  const freshAccounts = async (n: number): Promise<string[]> => {
    const identity = createIdentityStore(pool);
    return Promise.all(Array.from({ length: n }, async () => (await identity.hello()).playerId));
  };
  const tagOf = () => randomBytes(2).toString("hex").toUpperCase();
  const isCode = (code: string) => (err: unknown) => (err as { code?: string }).code === code;

  await t.test("clubs: the 30-member cap holds when the last seat is raced", async () => {
    const clubs = createClubStore(pool);
    const [owner, ...rest] = await freshAccounts(34);
    const tag = tagOf();
    const id = await clubs.create({ accountId: owner!, nickname: "Owner" }, `Cap ${tag}`, tag);
    for (const accountId of rest.slice(0, 28)) await clubs.join({ accountId, nickname: "M" }, id);
    const racers = rest.slice(28);
    const results = await Promise.allSettled(racers.map((accountId) => clubs.join({ accountId, nickname: "R" }, id)));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.ok(results.every((r) => r.status === "fulfilled" || isCode("CLUB_FULL")(r.reason)));
    assert.equal((await clubs.detail(id, "2026-W42", undefined))!.members, 30);
    await assert.rejects(clubs.join({ accountId: rest[0]!, nickname: "M" }, id), isCode("ALREADY_IN_CLUB"));
  });

  await t.test(
    "clubs: the last two leaving at once close the club; owner and heir leaving at once hand it on",
    async () => {
      const clubs = createClubStore(pool);
      const [a, b, c, d, e] = await freshAccounts(5);
      const tagA = tagOf();
      const pair = await clubs.create({ accountId: a!, nickname: "A" }, `Pair ${tagA}`, tagA);
      await clubs.join({ accountId: b!, nickname: "B" }, pair);
      await Promise.all([clubs.leave(a!), clubs.leave(b!)]);
      assert.equal(await clubs.detail(pair, "2026-W42", undefined), undefined, "no empty zombie club");

      const tagC = tagOf();
      const trio = await clubs.create({ accountId: c!, nickname: "C" }, `Trio ${tagC}`, tagC);
      await clubs.join({ accountId: d!, nickname: "D" }, trio);
      await clubs.join({ accountId: e!, nickname: "E" }, trio);
      await Promise.all([clubs.leave(c!), clubs.leave(d!)]);
      assert.deepEqual(
        (await clubs.detail(trio, "2026-W42", e!))!.roster.map((m) => [m.nickname, m.owner]),
        [["E", true]],
      );
    },
  );

  await t.test("clubs: a join racing the last member's leave is NOT_FOUND or a join, never INTERNAL", async () => {
    const clubs = createClubStore(pool);
    for (let i = 0; i < 5; i++) {
      const [owner, joiner] = await freshAccounts(2);
      const tag = tagOf();
      const id = await clubs.create({ accountId: owner!, nickname: "O" }, `Race ${tag}`, tag);
      const [, joined] = await Promise.allSettled([
        clubs.leave(owner!),
        clubs.join({ accountId: joiner!, nickname: "J" }, id),
      ]);
      if (joined.status === "rejected") assert.ok(isCode("NOT_FOUND")(joined.reason), String(joined.reason));
    }
  });

  await t.test("clubs: an upper-case id is the same club; a dashless one is none; a taken tag says so", async () => {
    const clubs = createClubStore(pool);
    const [a, b, c] = await freshAccounts(3);
    const tag = tagOf();
    const id = await clubs.create({ accountId: a!, nickname: "A" }, `Case ${tag}`, tag);
    assert.equal(await clubs.join({ accountId: b!, nickname: "B" }, id.toUpperCase()), id);
    assert.equal((await clubs.detail(id.toUpperCase(), "2026-W42", b!))?.id, id);
    await assert.rejects(clubs.join({ accountId: c!, nickname: "C" }, id.replace(/-/g, "")), isCode("NOT_FOUND"));
    await assert.rejects(clubs.create({ accountId: c!, nickname: "C" }, `Other ${tag}`, tag), isCode("CLUB_TAG_TAKEN"));
  });

  await t.test(
    "clubs: the goal card fires once under simultaneous wins, once per week, and after a shrink",
    async () => {
      const clubs = createClubStore(pool);
      const week = "2026-W43";
      for (let round = 0; round < 4; round++) {
        const [a, b] = await freshAccounts(2);
        const tag = tagOf();
        const id = await clubs.create({ accountId: a!, nickname: "A" }, `Goal ${tag}`, tag);
        await clubs.join({ accountId: b!, nickname: "B" }, id);
        for (let i = 0; i < 9; i++) await clubs.recordWin(a!, week);
        const both = await Promise.all([clubs.recordWin(a!, week), clubs.recordWin(b!, week)]);
        assert.equal(both.filter((r) => r?.reachedGoal).length, 1, `round ${round}`);
        assert.equal((await clubs.recordWin(b!, week))?.reachedGoal, false);
      }

      const [a, b, c] = await freshAccounts(3);
      const tag = tagOf();
      const id = await clubs.create({ accountId: a!, nickname: "A" }, `Shrink ${tag}`, tag);
      await clubs.join({ accountId: b!, nickname: "B" }, id);
      await clubs.join({ accountId: c!, nickname: "C" }, id);
      for (let i = 0; i < 12; i++) assert.equal((await clubs.recordWin(a!, week))?.reachedGoal, false);
      await clubs.leave(c!);
      assert.equal((await clubs.recordWin(b!, week))?.reachedGoal, true, "13/10 after the shrink: sealed now");
      await clubs.join({ accountId: c!, nickname: "C" }, id);
      for (let i = 0; i < 3; i++)
        assert.equal((await clubs.recordWin(c!, week))?.reachedGoal, false, "no re-fire at 15");
      assert.deepEqual((await clubs.detail(id, week, undefined))!.goal, { target: 10, progress: 16, reached: true });
    },
  );

  await t.test("clubs: only current members' wins count toward the score and the goal", async () => {
    const clubs = createClubStore(pool);
    const week = "2026-W44";
    const [a, b] = await freshAccounts(2);
    const tag = tagOf();
    const id = await clubs.create({ accountId: a!, nickname: "A" }, `Roster ${tag}`, tag);
    await clubs.join({ accountId: b!, nickname: "B" }, id);
    for (let i = 0; i < 3; i++) await clubs.recordWin(a!, week);
    for (let i = 0; i < 2; i++) await clubs.recordWin(b!, week);
    await clubs.leave(b!);
    const view = (await clubs.detail(id, week, undefined))!;
    assert.deepEqual([view.score, view.goal.progress, view.roster.reduce((n, m) => n + m.wins, 0)], [3, 3, 3]);
  });

  await t.test("clubs: the club feed keeps to its own cards and its members' cards since they joined", async () => {
    const clubs = createClubStore(pool);
    const activity = createActivityStore(pool);
    const [a, b] = await freshAccounts(2);
    const tag = tagOf();
    await activity.add({ accountId: a!, nickname: "A", data: { kind: "level_up", level: 2 } }, Date.now() - 60_000);
    const id = await clubs.create({ accountId: a!, nickname: "A" }, `Feed ${tag}`, tag);
    await activity.add({ accountId: a!, nickname: "A", data: { kind: "club_joined", club: "Feed", tag } });
    await activity.add({ accountId: b!, nickname: "B", data: { kind: "club_joined", club: "Elsewhere", tag: "ZZZZ" } });
    await clubs.join({ accountId: b!, nickname: "B" }, id);
    await activity.add({ accountId: b!, nickname: "B", data: { kind: "level_up", level: 5 } });
    await clubs.leave(b!);
    const events = await activity.clubFeed(undefined, (await clubs.feedScope(id))!);
    assert.deepEqual(
      events.map((e) => `${e.nickname}:${e.data.kind}`),
      ["A:club_joined"],
      "B's cards left with B; A's card from before the club and B's other club never showed",
    );
  });

  await t.test("identity: nicknameFor stores a first name and returns a pinned one", async () => {
    const identity = createIdentityStore(pool);
    const { playerId } = await identity.hello();
    assert.equal(await identity.nicknameFor(playerId, "Doyun"), "Doyun");
    assert.equal(await identity.nicknameFor(playerId, "Later"), "Later", "the client's name until pinned");
    const stored = await pool!.query(`SELECT nickname FROM players WHERE id = $1`, [playerId]);
    assert.equal(stored.rows[0].nickname, "Doyun", "the first one is stored, so the back office finds it");
    assert.equal(await identity.storedNickname(playerId), "Doyun", "and outlives a restart for Plaza and clubs");
    await pool!.query(`UPDATE players SET nickname = 'Pinned', nickname_pinned = true WHERE id = $1`, [playerId]);
    assert.equal(await identity.nicknameFor(playerId, "Troll"), "Pinned");
  });

  await t.test("BIN-96: identity counts qualifying matches toward established status", async () => {
    const identity = createIdentityStore(pool);
    const { playerId } = await identity.hello();
    assert.equal(await identity.establishedMatches(playerId), 0);
    await identity.addEstablishedMatch(playerId);
    await identity.addEstablishedMatch(playerId);
    assert.equal(await identity.establishedMatches(playerId), 2);
  });

  await t.test(
    "plaza: a reply's replyTo round-trips through Postgres (reply_to column, added via idempotent ALTER)",
    async () => {
      const store = createPlazaStore(pool);

      const parent = await store.addMessage("socket-parent", { nickname: "Alice", text: "parent post" }, 10_000);
      const reply = await store.addMessage(
        "socket-reply",
        { nickname: "Bob", text: "a reply", replyTo: parent.id },
        20_000,
      );
      assert.equal(reply.replyTo, parent.id);

      const row = await pool!.query<{ reply_to: string | null }>(`SELECT reply_to FROM plaza_messages WHERE id = $1`, [
        reply.id,
      ]);
      assert.equal(row.rows[0]!.reply_to, parent.id);

      // A fresh store instance (same pool) must resolve the SAME parent by id.
      const freshStore = createPlazaStore(pool);
      await assert.rejects(
        () =>
          freshStore.addMessage(
            "socket-nested",
            { nickname: "Carol", text: "nested reply", replyTo: reply.id },
            30_000,
          ),
        /max thread depth is 1/i,
      );
      await assert.rejects(
        () =>
          freshStore.addMessage(
            "socket-orphan",
            { nickname: "Dave", text: "orphan reply", replyTo: "00000000-0000-0000-0000-000000000000" },
            40_000,
          ),
        /Parent message not found/,
      );
    },
  );

  await t.test("plaza: a post pushed out of the history window takes no new replies", async () => {
    const store = createPlazaStore(pool);
    const parent = await store.addMessage("socket-old", { nickname: "Alice", text: "old post" }, 60_000);
    await pool!.query(
      `INSERT INTO plaza_messages (id, nickname, text, created_at)
       SELECT gen_random_uuid(), 'Filler', 'filler', to_timestamp(61 + n) FROM generate_series(1, $1) AS n`,
      [PLAZA_HISTORY_LIMIT],
    );
    await assert.rejects(
      () => store.addMessage("socket-late", { nickname: "Bob", text: "too late", replyTo: parent.id }, 999_000),
      (err: unknown) => (err as { code?: string }).code === "REPLY_TARGET_TOO_OLD",
    );
    await pool!.query(`DELETE FROM plaza_messages WHERE nickname = 'Filler'`);
  });

  await t.test("plaza: a structured attachment (jsonb) round-trips through Postgres for every kind", async () => {
    const store = createPlazaStore(pool);

    const skillMsg = await store.addMessage(
      "socket-skill",
      { nickname: "Alice", text: "check my skill", attachment: { kind: "skill", skillId: 3 } },
      50_000,
    );
    const resultMsg = await store.addMessage(
      "socket-result",
      {
        nickname: "Bob",
        text: "gg",
        attachment: { kind: "result", won: true, lines: 5, calls: 18, opponent: "Alice" },
      },
      51_000,
    );
    const boardMsg = await store.addMessage(
      "socket-board",
      {
        nickname: "Carol",
        text: "my board",
        attachment: { kind: "board", numbers: Array.from({ length: 25 }, (_, i) => i + 1), marked: [1, 2, 3] },
      },
      52_000,
    );

    // The jsonb column itself, read back raw - proves storage, not just this
    // process's in-memory return value.
    const rows = await pool!.query<{ id: string; attachment: unknown }>(
      `SELECT id, attachment FROM plaza_messages WHERE id = ANY($1::uuid[])`,
      [[skillMsg.id, resultMsg.id, boardMsg.id]],
    );
    const byId = new Map(rows.rows.map((r) => [r.id, r.attachment]));
    assert.deepEqual(byId.get(skillMsg.id), { kind: "skill", skillId: 3 });
    assert.deepEqual(byId.get(resultMsg.id), { kind: "result", won: true, lines: 5, calls: 18, opponent: "Alice" });
    assert.deepEqual(byId.get(boardMsg.id), {
      kind: "board",
      numbers: Array.from({ length: 25 }, (_, i) => i + 1),
      marked: [1, 2, 3],
    });

    // A FRESH store instance (same pool) reading via getHistory sees the
    // same attachments, unchanged - proves the read path (rowToMessage),
    // not just raw SQL.
    const freshStore = createPlazaStore(pool);
    const history = await freshStore.getHistory();
    const historyById = new Map(history.map((m) => [m.id, m.attachment]));
    assert.deepEqual(historyById.get(skillMsg.id), { kind: "skill", skillId: 3 });
    assert.deepEqual(historyById.get(resultMsg.id), {
      kind: "result",
      won: true,
      lines: 5,
      calls: 18,
      opponent: "Alice",
    });
    assert.deepEqual(historyById.get(boardMsg.id), {
      kind: "board",
      numbers: Array.from({ length: 25 }, (_, i) => i + 1),
      marked: [1, 2, 3],
    });
  });

  await t.test(
    "plaza: a pre-existing row with skill_id but no attachment (legacy data) is normalized on read",
    async () => {
      // Simulates a row written by the OLD code, before the `attachment`
      // column existed - inserted directly via SQL, bypassing addMessage
      // entirely, so it genuinely has attachment NULL.
      const id = "11111111-1111-1111-1111-111111111111";
      await pool!.query(
        `INSERT INTO plaza_messages (id, nickname, text, skill_id, created_at) VALUES ($1, $2, $3, $4, now())`,
        [id, "LegacyAlice", "legacy skill flex", 9],
      );

      const store = createPlazaStore(pool);
      const history = await store.getHistory();
      const legacy = history.find((m) => m.id === id);
      assert.ok(legacy, "expected the directly-inserted legacy row to appear in history");
      assert.equal(legacy!.skillId, 9);
      assert.deepEqual(
        legacy!.attachment,
        { kind: "skill", skillId: 9 },
        "legacy skill_id-only row must be normalized into attachment on read",
      );
    },
  );

  // -- Bingo Points (points/postgresPointsStore.ts, migration 003) ----------

  const AT = new Date("2026-10-06T12:00:00Z");

  /** A fresh account with a linked wallet (the only kind that earns BP). */
  async function linkedAccount(): Promise<string> {
    const identity = createIdentityStore(pool);
    const { playerId } = await identity.hello();
    await identity.linkWallet(playerId, `0x${randomBytes(20).toString("hex")}`);
    return playerId;
  }

  function pvp(winner: string, loser: string, over: Partial<MatchRecord> = {}): MatchRecord {
    return {
      matchId: randomUUID(),
      roomCode: "PGTEST01",
      mode: "casual",
      botLevel: null,
      calls: 18,
      endReason: "bingo",
      startedAt: new Date(AT.getTime() - 300_000),
      endedAt: AT,
      participants: [
        { accountId: winner, nickname: "Winner", won: true, forfeited: false },
        { accountId: loser, nickname: "Loser", won: false, forfeited: false },
      ],
      ...over,
    };
  }

  function vsBot(accountId: string, level: number): MatchRecord {
    return {
      ...pvp(accountId, accountId, { botLevel: level }),
      participants: [{ accountId, nickname: "Farmer", won: true, forfeited: false }],
    };
  }

  const points = (config = POINTS_CONFIG) => createPointsStore(createIdentityStore(pool), pool, { config });

  async function ledgerSum(accountId: string): Promise<number> {
    const { rows } = await pool!.query<{ sum: number }>(
      `SELECT COALESCE(SUM(delta), 0)::int AS sum FROM points_ledger WHERE account_id = $1`,
      [accountId],
    );
    return rows[0]!.sum;
  }

  await t.test("migration 003 applies: a running Season 1 is seeded", async () => {
    const versions = await pool!.query<{ version: string }>(`SELECT version FROM schema_migrations`);
    assert.ok(versions.rows.some((r) => r.version === "003"));
    const seasons = await pool!.query(`SELECT id FROM seasons WHERE ends_at IS NULL AND snapshot_at IS NULL`);
    assert.deepEqual(seasons.rows, [{ id: "S1" }]);
  });

  await t.test("points: the same quest source twice writes one ledger row", async () => {
    const accountId = await linkedAccount();
    const store = points();
    const award = { accountId, questId: "daily_win_1_match", periodKey: "2026-10-06", seasonPoints: 20, at: AT };
    assert.equal(await store.awardQuest(award), 20);
    assert.equal(await store.awardQuest(award), 0);
    const rows = await pool!.query(`SELECT 1 FROM points_ledger WHERE source_id = $1`, [
      `quest:daily_win_1_match:2026-10-06:${accountId}`,
    ]);
    assert.equal(rows.rows.length, 1);
    assert.equal(await store.seasonBalance(accountId), 20);
  });

  await t.test("points: recording a match twice is a no-op; balances equal the ledger sum", async () => {
    const [a, b] = [await linkedAccount(), await linkedAccount()];
    const store = points();
    const record = pvp(a, b);
    const first = await store.recordMatch(record);
    assert.equal(first.recorded, true);
    assert.equal(first.awards.length, 3);
    assert.deepEqual(await store.recordMatch(record), { recorded: false, awards: [], flags: [], repeatPair: [] });

    const participants = await pool!.query(`SELECT 1 FROM match_participants WHERE match_id = $1`, [record.matchId]);
    assert.equal(participants.rows.length, 2);
    assert.equal(await store.seasonBalance(a), 12);
    assert.equal(await ledgerSum(a), 12);
    assert.equal(await store.seasonBalance(b), 2);

    const drift = await pool!.query(
      `SELECT b.account_id FROM points_balances b
       LEFT JOIN (SELECT account_id, season_id, SUM(delta)::int AS sum FROM points_ledger GROUP BY 1, 2) l
         USING (account_id, season_id)
       WHERE b.balance <> COALESCE(l.sum, 0)`,
    );
    assert.deepEqual(drift.rows, [], "every balance equals its ledger sum");

    const activity = await pool!.query(`SELECT day::text FROM activity_days WHERE account_id = $1`, [a]);
    assert.deepEqual(activity.rows, [{ day: "2026-10-06" }]);
    const nickname = await pool!.query(`SELECT nickname FROM players WHERE id = $1`, [a]);
    assert.equal(nickname.rows[0].nickname, "Winner");
  });

  await t.test("points: the bot cap and the daily cap hold under Postgres", async () => {
    const accountId = await linkedAccount();
    const store = points({ ...POINTS_CONFIG, dailyCap: 60 });
    let botEarned = 0;
    for (let i = 0; i < 12; i++) {
      for (const award of (await store.recordMatch(vsBot(accountId, 10))).awards) botEarned += award.delta;
    }
    assert.equal(botEarned, POINTS_CONFIG.botDailyCap);
    assert.equal(await store.awardDaily({ accountId, date: "2026-10-06", score: 1000, at: AT }), 10);
    // A quest pays in full past the cap (see engine questAward); the cap then stops everything else.
    assert.equal(await store.awardQuest({ accountId, questId: "q", periodKey: "p", seasonPoints: 20, at: AT }), 20);
    assert.deepEqual((await store.recordMatch(vsBot(accountId, 1))).awards, []);
    assert.equal((await store.summary(accountId, AT)).earnedToday, 80);
    assert.equal(await ledgerSum(accountId), 80);
  });

  await t.test("points: concurrent awards for one account never overshoot the cap (advisory lock)", async () => {
    const accountId = await linkedAccount();
    const store = points({ ...POINTS_CONFIG, dailyCap: 30 });
    // Ten daily-challenge plays (10 BP each, distinct dates so each is its own source) on one UTC day.
    const paid = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        store.awardDaily({ accountId, date: `2026-09-${10 + i}`, score: 1000, at: AT }),
      ),
    );
    assert.equal(
      paid.reduce((sum, n) => sum + n, 0),
      30,
    );
    assert.equal(await ledgerSum(accountId), 30);
  });

  await t.test("points: guests and banned accounts earn nothing; isBanned reads banned_at", async () => {
    const identity = createIdentityStore(pool);
    const guest = (await identity.hello()).playerId;
    const banned = await linkedAccount();
    await pool!.query(`UPDATE players SET banned_at = now(), ban_reason = 'test' WHERE id = $1`, [banned]);
    assert.equal(await identity.isBanned(banned), true);
    assert.equal(await identity.isBanned(guest), false);

    const store = points();
    assert.deepEqual((await store.recordMatch(pvp(banned, guest))).awards, []);
    assert.equal(await store.awardDaily({ accountId: guest, date: "2026-10-06", score: 1000, at: AT }), 0);
    assert.equal((await store.summary(banned, AT)).eligible, false);
  });

  await t.test("points: a Daily play names an unnamed account; the first name sticks", async () => {
    const accountId = await linkedAccount();
    const store = points();
    await store.awardDaily({ accountId, date: "2026-10-06", score: 900, nickname: "Ella", at: AT });
    await store.awardDaily({ accountId, date: "2026-10-07", score: 900, nickname: "Other", at: AT });
    const { rows } = await pool!.query(`SELECT nickname FROM players WHERE id = $1`, [accountId]);
    assert.equal(rows[0].nickname, "Ella");
  });

  await t.test("points: a pair pays 3 matches a day, then nothing; 10 together flags both", async () => {
    const [a, b] = [await linkedAccount(), await linkedAccount()];
    const store = points();
    const paid: number[] = [];
    const flags: string[] = [];
    for (let i = 0; i < 11; i++) {
      const result = await store.recordMatch(pvp(a, b));
      paid.push(result.awards.length);
      flags.push(...result.flags.map((f) => `${f.accountId}:${f.kind}`));
    }
    assert.deepEqual(paid, [3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(flags.sort(), [`${a}:repeat_opponent`, `${b}:repeat_opponent`].sort());
    const open = await pool!.query<{ account_id: string; detail: { opponent?: string } }>(
      `SELECT account_id, detail FROM account_flags
       WHERE kind = 'repeat_opponent' AND status = 'open' AND account_id = ANY($1::uuid[])`,
      [[a, b]],
    );
    assert.equal(open.rows.length, 2, "11 matches still leave one open flag each");
    assert.equal(open.rows.find((r) => r.account_id === a)!.detail.opponent, b);
  });

  await t.test("points: a resolved repeat_opponent flag stays quiet for that pair for 24h", async () => {
    const [a, b, c] = [await linkedAccount(), await linkedAccount(), await linkedAccount()];
    const store = points();
    for (let i = 0; i < 10; i++) await store.recordMatch(pvp(a, b));
    await pool!.query(
      `UPDATE account_flags SET status = 'dismissed', resolved_at = $2 WHERE account_id = ANY($1::uuid[])`,
      [[a, b], AT],
    );
    assert.deepEqual((await store.recordMatch(pvp(a, b))).flags, [], "the same pair, just after the dismissal");
    const raised = [];
    for (let i = 0; i < 10; i++) raised.push(...(await store.recordMatch(pvp(a, c))).flags);
    assert.ok(
      raised.some((f) => f.accountId === a && f.kind === "repeat_opponent" && f.detail.opponent === c),
      "a new opponent is new evidence",
    );
  });

  await t.test("points: bot_farm is raised once while open, and again after a dismissal", async () => {
    const accountId = await linkedAccount();
    const store = points();
    let raised = 0;
    for (let i = 0; i < 31; i++) raised += (await store.recordMatch(vsBot(accountId, 1))).flags.length;
    assert.equal(raised, 1);
    await pool!.query(`UPDATE account_flags SET status = 'dismissed' WHERE account_id = $1`, [accountId]);
    assert.equal((await store.recordMatch(vsBot(accountId, 1))).flags.length, 1);
  });

  await t.test(
    "BIN-68 points: uncounted wins pay played only, persist win_counted, and raise farmed_wins",
    async () => {
      const host = await linkedAccount();
      const store = points();
      const raised = [];
      for (let i = 0; i < 5; i++) {
        const record = pvp(host, await linkedAccount());
        const [win, loss] = record.participants;
        const result = await store.recordMatch({ ...record, participants: [{ ...win!, winCounted: false }, loss!] });
        assert.deepEqual(
          result.awards.filter((a) => a.accountId === host).map((a) => a.kind),
          ["match_played"],
        );
        raised.push(...result.flags.filter((f) => f.kind === "farmed_wins"));
      }
      assert.deepEqual(
        raised.map((f) => [f.accountId, f.detail.uncounted, f.detail.counted]),
        [[host, 5, 0]],
      );
      const { rows } = await pool!.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM match_participants WHERE account_id = $1 AND won AND NOT win_counted`,
        [host],
      );
      assert.equal(rows[0]!.n, 5);
    },
  );

  await t.test("BIN-68 clubs: VS Bot wins count 3 per account and UTC day", async () => {
    const accountId = await linkedAccount();
    const clubs = createClubStore(pool);
    const club = await clubs.create(
      { accountId, nickname: "Botter" },
      `Bots ${randomBytes(3).toString("hex")}`,
      tagOf(),
    );
    const week = "2026-W42";
    for (let i = 0; i < 3; i++) assert.ok(await clubs.recordWin(accountId, week, "2026-10-14"));
    assert.equal(await clubs.recordWin(accountId, week, "2026-10-14"), undefined);
    assert.ok(await clubs.recordWin(accountId, week), "a human win is not capped");
    assert.equal((await clubs.detail(club, week, undefined))!.goal.progress, 4);
  });

  await t.test("BIN-68 plaza: reports that don't count are stored but never hide", async () => {
    const plaza = createPlazaStore(pool);
    const message = await plaza.addMessage("socket-b68", { nickname: "Ann", text: "fine post" }, 12_000);
    for (let i = 0; i < 4; i++) {
      assert.equal((await plaza.report(message.id, await linkedAccount(), false))?.hidden, false);
    }
    const { rows } = await pool!.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM plaza_reports WHERE message_id = $1 AND NOT counted`,
      [message.id],
    );
    assert.equal(rows[0]!.n, 4);
    assert.ok((await plaza.getHistory()).some((m) => m.id === message.id));
  });

  await t.test("BIN-68 dailyLeaderboard: a guest's play is stored but not listed", async () => {
    const store = createLeaderboardStore(pool);
    const guest = (await createIdentityStore(pool).hello()).playerId;
    await store.submitScore("2026-02-19", {
      nickname: "Probe",
      score: 1000,
      callsToBingo: 16,
      accountId: guest,
      board,
    });
    assert.deepEqual(await store.getLeaderboard("2026-02-19", guest), []);
    assert.deepEqual(await store.getPlayedDates(guest), ["2026-02-19"]);
  });

  await t.test("points: a frozen season pays nothing", async () => {
    const accountId = await linkedAccount();
    const store = points();
    await pool!.query(`UPDATE seasons SET snapshot_at = now() WHERE id = 'S1'`);
    try {
      assert.equal(await store.awardQuest({ accountId, questId: "q", periodKey: "p", seasonPoints: 5, at: AT }), 0);
      assert.equal((await store.recordMatch(vsBot(accountId, 5))).recorded, true);
      assert.equal(await ledgerSum(accountId), 0);
    } finally {
      await pool!.query(`UPDATE seasons SET snapshot_at = NULL WHERE id = 'S1'`);
    }
  });

  await t.test("points: summary ranks, and the leaderboard skips guests and banned accounts", async () => {
    await pool!.query(`TRUNCATE points_ledger, points_balances`);
    const [top, second] = [await linkedAccount(), await linkedAccount()];
    const banned = await linkedAccount();
    const guest = (await createIdentityStore(pool).hello()).playerId;
    const store = points();
    await store.recordMatch(pvp(top, second));
    await store.awardQuest({ accountId: banned, questId: "q", periodKey: "p", seasonPoints: 50, at: AT });
    await pool!.query(`UPDATE players SET banned_at = now() WHERE id = $1`, [banned]);
    await pool!.query(`INSERT INTO points_balances (account_id, season_id, balance) VALUES ($1, 'S1', 99)`, [guest]);

    const board = await store.leaderboard();
    assert.deepEqual(
      board.entries.map((e) => [e.rank, e.nickname, e.balance]),
      [
        [1, "Winner", 12],
        [2, "Loser", 2],
      ],
    );
    assert.equal((await store.summary(top, AT)).rank, 1);
    assert.equal((await store.summary(second, AT)).rank, 2);
  });

  await t.test("progression no longer accrues season_points; touchActivity is idempotent", async () => {
    const accountId = await linkedAccount();
    await createProgressionStore(pool).recordEvent({ type: "match_won", playerId: accountId }, [
      { xp: 10, seasonPoints: 10 },
    ]);
    const row = await pool!.query(`SELECT xp, season_points FROM progression WHERE player_id = $1`, [accountId]);
    assert.deepEqual(row.rows[0], { xp: 70, season_points: 0 });

    const store = points();
    await store.touchActivity(accountId, AT);
    await store.touchActivity(accountId, AT);
    const days = await pool!.query(`SELECT 1 FROM activity_days WHERE account_id = $1`, [accountId]);
    assert.equal(days.rows.length, 1);
  });
});
