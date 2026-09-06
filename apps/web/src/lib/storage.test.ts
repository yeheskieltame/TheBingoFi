import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cachedDailyRecordFromRaw, cachedWalletSessionsFromRaw } from "./storage.ts";

// getStoredDailyRecord/setStoredDailyRecord themselves go through
// window.localStorage, which doesn't exist under `node --test` (this
// workspace has no DOM test harness - see web/README.md's "Division of
// work"), so `readKey`/`writeKey` in storage.ts are no-ops here and the
// localStorage-backed functions can't be exercised end-to-end in this file.
// `cachedDailyRecordFromRaw` is the pure caching step factored out of
// `getStoredDailyRecord` for exactly this reason - these tests pin its
// identity-caching behavior directly, simulating what a `raw` string read
// from localStorage would be across calls.
describe("cachedDailyRecordFromRaw", () => {
  it("returns the SAME object identity for the same raw string across calls", () => {
    const raw = JSON.stringify({ date: "2026-09-04", streak: 3 });

    const first = cachedDailyRecordFromRaw(raw);
    const second = cachedDailyRecordFromRaw(raw);

    assert.equal(first, second, "Object.is must see the same identity, or useSyncExternalStore loops forever");
    assert.deepEqual(first, { date: "2026-09-04", streak: 3 });
  });

  it("a new raw string (i.e. a write) yields a new, differently-valued object", () => {
    const before = cachedDailyRecordFromRaw(JSON.stringify({ date: "2026-09-04", streak: 3 }));
    const after = cachedDailyRecordFromRaw(JSON.stringify({ date: "2026-09-05", streak: 4 }));

    assert.notEqual(after, before);
    assert.deepEqual(after, { date: "2026-09-05", streak: 4 });
  });

  it("re-reading the earlier raw string again still returns a stable (re-parsed) identity", () => {
    const rawA = JSON.stringify({ date: "2026-09-04", streak: 3 });
    const rawB = JSON.stringify({ date: "2026-09-05", streak: 4 });

    cachedDailyRecordFromRaw(rawA);
    cachedDailyRecordFromRaw(rawB);
    const backToA1 = cachedDailyRecordFromRaw(rawA);
    const backToA2 = cachedDailyRecordFromRaw(rawA);

    assert.deepEqual(backToA1, { date: "2026-09-04", streak: 3 });
    assert.equal(backToA1, backToA2, "consecutive reads of the same raw string must share identity");
  });

  it("null raw (no stored record) clears the cache and returns null", () => {
    cachedDailyRecordFromRaw(JSON.stringify({ date: "2026-09-04", streak: 3 }));

    assert.equal(cachedDailyRecordFromRaw(null), null);
  });

  it("an invalid raw string parses to null without caching a stale record", () => {
    const parsed = cachedDailyRecordFromRaw("not json", () => null);

    assert.equal(parsed, null);
  });
});

// Same no-window constraint as above: getWalletSessions/setWalletSession go
// through localStorage, so what node --test can (and must) pin is the pure
// cached-parse step - identity stability is what keeps lib/sessionStore.ts's
// useSyncExternalStore snapshot from looping (the repo's twice-shipped bug).
describe("cachedWalletSessionsFromRaw", () => {
  it("returns the SAME object identity for the same raw string across calls", () => {
    const raw = JSON.stringify({ "0xabc": { token: "t1", accountId: "a1" } });

    const first = cachedWalletSessionsFromRaw(raw);
    const second = cachedWalletSessionsFromRaw(raw);

    assert.equal(first, second, "Object.is must see the same identity, or useSyncExternalStore loops forever");
    assert.deepEqual(first, { "0xabc": { token: "t1", accountId: "a1" } });
  });

  it("a new raw string (i.e. a write) yields a new, differently-valued map", () => {
    const before = cachedWalletSessionsFromRaw(JSON.stringify({ "0xabc": { token: "t1", accountId: "a1" } }));
    const after = cachedWalletSessionsFromRaw(JSON.stringify({ "0xdef": { token: "t2", accountId: "a2" } }));

    assert.notEqual(after, before);
    assert.deepEqual(after, { "0xdef": { token: "t2", accountId: "a2" } });
  });

  it("null raw (nothing stored) is an empty map with a stable identity", () => {
    assert.deepEqual(cachedWalletSessionsFromRaw(null), {});
    assert.equal(cachedWalletSessionsFromRaw(null), cachedWalletSessionsFromRaw(null));
  });

  it("malformed JSON degrades to an empty map, never a throw", () => {
    assert.deepEqual(cachedWalletSessionsFromRaw("not json"), {});
  });

  it("entries without a string token AND accountId are dropped; map keys are lowercased", () => {
    const raw = JSON.stringify({
      "0xABC": { token: "t1", accountId: "a1" },
      "0xbad": { token: 42, accountId: "a2" },
      "0xworse": "not-an-object",
    });

    assert.deepEqual(cachedWalletSessionsFromRaw(raw), { "0xabc": { token: "t1", accountId: "a1" } });
  });
});
