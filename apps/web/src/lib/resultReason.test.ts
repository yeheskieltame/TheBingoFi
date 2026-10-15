import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "../i18n/en.ts";
import { resultReasonKey } from "./resultReason.ts";

test("a BINGO finish has no reason line", () => {
  assert.equal(resultReasonKey(undefined, "a", "a"), undefined);
});

test("only the winner of a forfeit reads 'Won by forfeit'", () => {
  assert.equal(resultReasonKey("forfeit", "a", "a"), "reasonForfeitWon");
  assert.equal(en.play.result[resultReasonKey("forfeit", "a", "a")!], "Won by forfeit");
});

test("the player who forfeited does not read 'Won by forfeit'", () => {
  const key = resultReasonKey("forfeit", "bot:1", "a");
  assert.equal(key, "reasonForfeitLost");
  assert.notEqual(en.play.result[key!], en.play.result.reasonForfeitWon);
});

test("without a known viewer the forfeit line is neutral", () => {
  assert.equal(resultReasonKey("forfeit", "a", undefined), "reasonForfeit");
  assert.equal(resultReasonKey("forfeit", "a", null), "reasonForfeit");
});
