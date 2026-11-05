import { test } from "node:test";
import assert from "node:assert/strict";

import { setBounded } from "./boundedMap.ts";

test("setBounded keeps at most `max` keys, forgetting the one written to longest ago", () => {
  const map = new Map<string, number>();
  setBounded(map, "a", 1, 2);
  setBounded(map, "b", 2, 2);
  setBounded(map, "a", 3, 2); // a rewrite makes "a" the newest
  setBounded(map, "c", 4, 2);
  assert.deepEqual(
    [...map],
    [
      ["a", 3],
      ["c", 4],
    ],
  );
});
