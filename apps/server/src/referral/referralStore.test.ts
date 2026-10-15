import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

import { migrate } from "../db/migrate.ts";
import { createReferralStore, normalizeCode, type ReferralStore } from "./referralStore.ts";

async function exercise(store: ReferralStore, [alice, bob, carol]: readonly string[]): Promise<void> {
  const mine = await store.view(alice!);
  assert.match(mine.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal((await store.view(alice!)).code, mine.code, "the code is stable");

  assert.equal(await store.claim(bob!, "NOPE1234"), "unknown_code");
  assert.equal(await store.claim(alice!, mine.code), "self");
  assert.equal(await store.claim(bob!, ` ${mine.code.toLowerCase()} `), "claimed", "case and spaces don't matter");
  assert.equal(await store.claim(bob!, mine.code), "already_referred");
  assert.deepEqual(await store.view(alice!), { code: mine.code, joined: 1, qualified: 0, referredBy: false });
  assert.equal((await store.view(bob!)).referredBy, true);
  assert.equal(await store.claim(alice!, (await store.view(bob!)).code), "self", "no referral cycles");

  assert.equal(await store.qualify(carol!), null, "no referral, nothing to qualify");
  assert.equal(await store.qualify(bob!), alice, "the first qualifying finish names the referrer");
  assert.equal(await store.qualify(bob!), null, "and only once");
  assert.equal((await store.view(alice!)).qualified, 1);
  assert.equal(await store.release(bob!), null, "a qualified referral stays");
}

/** Longer rings, accounts that already played, and moving a pending claim. */
async function exerciseRings(store: ReferralStore, [a, b, c, d]: readonly string[]): Promise<void> {
  const code = async (id: string) => (await store.view(id)).code;
  assert.equal(await store.claim(b!, await code(a!)), "claimed");
  assert.equal(await store.claim(c!, await code(b!)), "claimed");
  assert.equal(await store.claim(a!, await code(c!)), "self", "a 3-cycle A->B->C->A");
  assert.equal(await store.claim(d!, await code(c!), true), "too_old", "an account that already finished a match");

  assert.equal(await store.release(c!), await code(b!), "a pending claim is released with its referrer's code");
  assert.equal((await store.view(b!)).joined, 0);
  assert.equal(await store.claim(d!, await code(b!)), "claimed", "and can be claimed for another account");
}

test("normalizeCode trims and uppercases", () => {
  assert.equal(normalizeCode("  ab12cd34 "), "AB12CD34");
});

test("in-memory referral store: codes, claims, one-time qualification", async () => {
  await exercise(createReferralStore(null), [randomUUID(), randomUUID(), randomUUID()]);
});

test("in-memory referral store: rings of any length, played accounts, released claims", async () => {
  await exerciseRings(createReferralStore(null), [randomUUID(), randomUUID(), randomUUID(), randomUUID()]);
});

const DATABASE_URL = process.env.DATABASE_URL;
const skip =
  process.env.RUN_DB_TESTS === "1" && DATABASE_URL
    ? false
    : "set RUN_DB_TESTS=1 and DATABASE_URL to run against Postgres";

test("Postgres referral store: same rules, plus the 7-day claim window", { skip }, async () => {
  const pool = new Pool({ connectionString: DATABASE_URL, options: "-c search_path=referral_test" });
  try {
    await pool.query("DROP SCHEMA IF EXISTS referral_test CASCADE");
    await pool.query("CREATE SCHEMA referral_test");
    await migrate(pool);
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    for (const id of ids) await pool.query(`INSERT INTO players (id, token_hash) VALUES ($1, $2)`, [id, id]);
    const store = createReferralStore(pool);
    await exercise(store, ids);

    const old = ids[3]!;
    await pool.query(`UPDATE players SET created_at = now() - interval '8 days' WHERE id = $1`, [old]);
    assert.equal(await store.claim(old, (await store.view(ids[0]!)).code), "too_old");

    const fresh = async () => {
      const id = randomUUID();
      await pool.query(`INSERT INTO players (id, token_hash) VALUES ($1, $2)`, [id, id]);
      return id;
    };
    await exerciseRings(store, [await fresh(), await fresh(), await fresh(), await fresh()]);

    // Simultaneous mutual claims: the claim lock lets exactly one through.
    for (let round = 0; round < 8; round++) {
      const [x, y] = [await fresh(), await fresh()];
      const [xCode, yCode] = [(await store.view(x)).code, (await store.view(y)).code];
      const results = await Promise.all([store.claim(x, yCode), store.claim(y, xCode)]);
      assert.deepEqual([...results].sort(), ["claimed", "self"], `round ${round}`);
    }
  } finally {
    await pool.query("DROP SCHEMA IF EXISTS referral_test CASCADE").catch(() => {});
    await pool.end();
  }
});
