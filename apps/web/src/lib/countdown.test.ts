import { test } from "node:test";
import assert from "node:assert/strict";
import { secondsLeft } from "./countdown.ts";

test("secondsLeft rounds up, floors at zero, and is null without a deadline", () => {
  assert.equal(secondsLeft(10_500, 0), 11);
  assert.equal(secondsLeft(10_000, 10_000), 0);
  assert.equal(secondsLeft(5_000, 9_000), 0);
  assert.equal(secondsLeft(undefined, 0), null);
});
