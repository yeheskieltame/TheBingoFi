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
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { migrate } from "./migrate.ts";
import { pool } from "./pool.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { createQuestStore } from "../api/questStore.ts";
import { createLeaderboardStore } from "../api/dailyLeaderboard.ts";
import { createPlazaStore } from "../plaza/plaza.ts";
import type { GameEvent } from "@thebingofi/engine/quest";

const RUN = process.env.RUN_DB_TESTS === "1" && !!pool;
const skip = RUN ? false : "set RUN_DB_TESTS=1 and DATABASE_URL to a scratch Postgres database to run these";

test("db.test.ts setup", { skip }, async (t) => {
  await migrate(pool);
  await pool!.query(`TRUNCATE plaza_messages, quest_progress, daily_scores, players RESTART IDENTITY CASCADE`);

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
      const progress = await freshStore.getProgress(playerId);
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
    const accountId = (await createIdentityStore(pool).hello()).playerId;

    const result = await store.submitScore("2026-02-01", {
      nickname: "Alice",
      score: 500,
      callsToBingo: 21,
      accountId,
      board,
    });
    assert.equal(result.inserted, true);
    assert.deepEqual(await store.getLeaderboard("2026-02-01"), [{ nickname: "Alice", score: 500, callsToBingo: 21 }]);
    const row = await pool!.query<{ board: number[] }>(`SELECT board FROM daily_scores WHERE player_id = $1`, [
      accountId,
    ]);
    assert.deepEqual(row.rows[0]!.board, board);
  });

  await t.test("dailyLeaderboard: the first play of the day is final (ON CONFLICT DO NOTHING)", async () => {
    const store = createLeaderboardStore(pool);
    const accountId = (await createIdentityStore(pool).hello()).playerId;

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
    assert.deepEqual(await store.getLeaderboard("2026-02-02"), [{ nickname: "Bob", score: 300, callsToBingo: 23 }]);
    assert.deepEqual(await store.getPlayedDates(accountId), ["2026-02-02"]);
  });

  await t.test("dailyLeaderboard: equal scores rank by submitted_at, earliest first", async () => {
    const store = createLeaderboardStore(pool);
    for (const nickname of ["Zed", "Amy", "Kim"]) {
      const accountId = (await createIdentityStore(pool).hello()).playerId;
      await store.submitScore("2026-02-03", { nickname, score: 700, callsToBingo: 19, accountId, board });
    }
    const names = (await store.getLeaderboard("2026-02-03")).map((e) => e.nickname);
    assert.deepEqual(names, ["Zed", "Amy", "Kim"]);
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

      // A fresh store instance (same pool) must resolve the SAME parent by id
      // - findById isn't limited to the PLAZA_HISTORY_LIMIT window like
      // getHistory() is.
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
});
