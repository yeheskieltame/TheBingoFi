import assert from "node:assert/strict";
import { test } from "node:test";

import { dailyCallSequence, resolveDailySalt } from "./dailySequence.ts";

const ONE_TO_25 = Array.from({ length: 25 }, (_, i) => i + 1);
/** Cross-checked against an independent Python hmac implementation of the same shuffle. */
const KNOWN_ANSWER = [10, 1, 23, 3, 14, 9, 5, 24, 11, 20, 2, 18, 12, 25, 21, 7, 16, 17, 4, 8, 19, 15, 13, 22, 6];

test("dailyCallSequence is a permutation of 1-25", () => {
  for (const date of ["2026-08-01", "2026-12-31", "2027-02-28"]) {
    const sequence = dailyCallSequence("salt", date);
    assert.deepEqual(
      [...sequence].sort((a, b) => a - b),
      ONE_TO_25,
    );
  }
});

test("dailyCallSequence is deterministic for the same salt and date", () => {
  assert.deepEqual(dailyCallSequence("salt-a", "2026-08-01"), dailyCallSequence("salt-a", "2026-08-01"));
});

test("dailyCallSequence differs across salts on the same date, and across dates under one salt", () => {
  assert.notDeepEqual(dailyCallSequence("salt-a", "2026-08-01"), dailyCallSequence("salt-b", "2026-08-01"));
  assert.notDeepEqual(dailyCallSequence("salt-a", "2026-08-01"), dailyCallSequence("salt-a", "2026-08-02"));
});

test("dailyCallSequence is pinned: changing the algorithm would reshuffle a live day's puzzle", () => {
  assert.deepEqual(dailyCallSequence("thebingofi-known-answer", "2026-08-01"), KNOWN_ANSWER);
});

test("resolveDailySalt refuses production without a strong DAILY_SALT", () => {
  assert.throws(() => resolveDailySalt({ NODE_ENV: "production" }), /DAILY_SALT/);
  assert.throws(() => resolveDailySalt({ NODE_ENV: "production", DAILY_SALT: "short" }), /DAILY_SALT/);
  const strong = "a".repeat(64);
  assert.equal(resolveDailySalt({ NODE_ENV: "production", DAILY_SALT: strong }), strong);
});

test("resolveDailySalt falls back to a fixed dev salt outside production", (t) => {
  t.mock.method(console, "warn", () => {});
  const devSalt = resolveDailySalt({});
  assert.ok(devSalt.length > 0);
  assert.equal(resolveDailySalt({ NODE_ENV: "test" }), devSalt);
  assert.equal(resolveDailySalt({ DAILY_SALT: "explicit" }), "explicit");
});
