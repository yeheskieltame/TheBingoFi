import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import { countText } from "./plural.ts";

test("English uses the singular form for exactly one", () => {
  assert.equal(countText(en.clubhouse.clubs.winsCount, 1), "1 win");
  assert.equal(countText(en.clubhouse.clubs.winsCount, 0), "0 wins");
  assert.equal(countText(en.clubhouse.clubs.winsCount, 2), "2 wins");
  assert.equal(countText(en.play.skills.chargesLeft, 1), "1 charge left");
  assert.equal(countText(en.clubhouse.resultCalls, 1), "1 call");
  assert.equal(countText(en.clubhouse.mutedNote, 3), "You muted 3 players.");
});

test("Korean counters read the same for every count", () => {
  assert.equal(countText(ko.clubhouse.clubs.winsCount, 1), "1승");
  assert.equal(countText(ko.clubhouse.clubs.winsCount, 7), "7승");
});

test("only {count} is filled; other placeholders stay for the caller", () => {
  assert.equal(countText(en.clubhouse.clubs.rankLine, 1), "#{rank} this week · 1 win");
  assert.equal(countText(en.clubhouse.clubs.rankLine, 12), "#{rank} this week · 12 wins");
});
