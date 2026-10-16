/**
 * The Postgres side of the Clubhouse safety fixes (safety.test.ts covers the
 * in-memory stores over sockets): hidden threads, one plaza:hidden per post,
 * keyset feed paging, serialized stamp toggles, and the display name a match
 * record writes.
 *
 * SKIPPED BY DEFAULT, like db/db.test.ts: needs RUN_DB_TESTS=1 and a
 * DATABASE_URL pointing at a scratch database. It never truncates, so it can
 * share that database with db.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { POINTS_CONFIG } from "@thebingofi/engine/points";
import { migrate } from "../db/migrate.ts";
import { pool } from "../db/pool.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { createPlazaStore } from "../plaza/plaza.ts";
import { createPointsStore, type MatchRecord } from "../points/pointsStore.ts";
import { createActivityStore, FEED_PAGE, parseFeedCursor } from "./activityStore.ts";

const RUN = process.env.RUN_DB_TESTS === "1" && !!pool;
const skip = RUN ? false : "set RUN_DB_TESTS=1 and DATABASE_URL to a scratch Postgres database to run these";

test("safety.db.test.ts", { skip }, async (t) => {
  await migrate(pool);
  const identity = createIdentityStore(pool);
  const account = async () => (await identity.hello()).playerId;

  await t.test("plaza: a hidden post takes its replies along, and only one report says it hid it", async () => {
    const plaza = createPlazaStore(pool);
    const author = await account();
    const post = await plaza.addMessage(randomUUID(), { nickname: "Theo", text: "scam link" }, Date.now(), author);
    const reply = await plaza.addMessage(
      randomUUID(),
      { nickname: "Minjun", text: "scam", replyTo: post.id.toUpperCase() },
      Date.now(),
    );
    assert.equal(reply.replyTo, post.id, "the reply carries the stored, lower-case id");

    const reporters = await Promise.all(Array.from({ length: 5 }, account));
    const results = await Promise.all(reporters.map((who) => plaza.report(post.id, who)));
    assert.equal(results.filter((r) => r?.hidden).length, 1, JSON.stringify(results));
    const ids = (await plaza.getHistory()).map((m) => m.id);
    assert.ok(!ids.includes(post.id) && !ids.includes(reply.id));
  });

  await t.test("plaza: NUL and a huge skill id are clean, never an insert failure", async () => {
    const plaza = createPlazaStore(pool);
    const msg = await plaza.addMessage(randomUUID(), { nickname: "Ann", text: "hello\u{0}world" }, Date.now());
    assert.equal(msg.text, "helloworld");
    await assert.rejects(
      plaza.addMessage(randomUUID(), { nickname: "Ann", text: "x", skillId: 2 ** 31 }, Date.now()),
      (err: unknown) => (err as { code?: string }).code === "INVALID_ATTACHMENT",
    );
  });

  await t.test("feed: paging by (before, beforeId) returns every card of a crowded millisecond", async () => {
    const feed = createActivityStore(pool);
    const author = await account();
    const at = Date.now();
    const ids = new Set<string>();
    for (let i = 0; i < FEED_PAGE + 5; i++) {
      ids.add(
        (await feed.add({ accountId: author, nickname: "Ann", data: { kind: "level_up", level: i + 2 } }, at)).id,
      );
    }
    const seen = new Set<string>();
    let page = await feed.list(undefined, undefined, [author]);
    while (page.length > 0) {
      for (const card of page) seen.add(card.id);
      const last = page.at(-1)!;
      page = await feed.list(undefined, last.at, [author], last.id);
    }
    assert.deepEqual([...seen].sort(), [...ids].sort());
  });

  await t.test(
    "feed: a cursor from before 4713 BC (Postgres' oldest timestamp) is an empty page, not an error",
    async () => {
      const feed = createActivityStore(pool);
      for (const before of [-8.64e15, -210_870_000_000_000]) {
        const { before: cursor, beforeId } = parseFeedCursor({ before, beforeId: randomUUID() });
        assert.deepEqual(await feed.list(undefined, cursor, undefined, beforeId), [], String(before));
        assert.deepEqual(await feed.list(undefined, parseFeedCursor({ before }).before), [], String(before));
      }
    },
  );

  await t.test("feed: a double-tap toggles twice (ends off), and an upper-case id answers the stored one", async () => {
    const feed = createActivityStore(pool);
    const [author, fan] = [await account(), await account()];
    const card = await feed.add({ accountId: author, nickname: "Ann", data: { kind: "level_up", level: 3 } });
    for (let round = 0; round < 5; round++) {
      await Promise.all([feed.react(card.id, fan, "clap"), feed.react(card.id, fan, "clap")]);
      const { rows } = await pool!.query(`SELECT 1 FROM activity_reactions WHERE event_id = $1`, [card.id]);
      assert.equal(rows.length, 0, `round ${round}`);
    }
    const stamped = await feed.react(card.id.toUpperCase(), fan, "gg");
    assert.equal(stamped?.eventId, card.id);
  });

  await t.test("points: the profile name follows the latest match, unless the back office renamed it", async () => {
    const store = createPointsStore(identity, pool, { config: POINTS_CONFIG });
    const [a, b] = [await account(), await account()];
    const match = (nickA: string, nickB: string): MatchRecord => ({
      matchId: randomUUID(),
      roomCode: "SAFE1",
      mode: "casual",
      botLevel: null,
      calls: 20,
      endReason: "bingo",
      startedAt: new Date(),
      endedAt: new Date(),
      participants: [
        { accountId: a, nickname: nickA, won: true, forfeited: false },
        { accountId: b, nickname: nickB, won: false, forfeited: false },
      ],
    });
    const nameOf = async (id: string) =>
      (await pool!.query<{ nickname: string }>(`SELECT nickname FROM players WHERE id = $1`, [id])).rows[0]!.nickname;

    await store.recordMatch(match("Grace", "Bomi"));
    await store.recordMatch(match("Gracie", "Bo\u{0}mi"));
    assert.equal(await nameOf(a), "Gracie");
    assert.equal(await nameOf(b), "Bomi", "a NUL can't void the record for everyone");

    // What the back office rename does (admin/store.ts): the name is pinned.
    await pool!.query(`UPDATE players SET nickname = 'Renamed', nickname_pinned = true WHERE id = $1`, [a]);
    await store.recordMatch(match("Grace again", "Bomi"));
    assert.equal(await nameOf(a), "Renamed");
  });
});
