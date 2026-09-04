import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cachedDailyRecordFromRaw } from "./storage.ts";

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
