import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import { loadoutNames } from "./loadoutNames.ts";

const catalog = new Map([
  [1, "WILD_DAUB"],
  [2, "DOUBLE_CALL"],
]);

test("token ids render as skill names, never raw ids", () => {
  assert.equal(loadoutNames([1, 2], catalog, en.play.skills.effectNames), "Wild Daub, Double Call");
  assert.equal(loadoutNames([2], catalog, ko.play.skills.effectNames), "Double Call");
});

test("an id the catalog doesn't know yet falls back to #id", () => {
  assert.equal(loadoutNames([1, 9], catalog, en.play.skills.effectNames), "Wild Daub, #9");
  assert.equal(loadoutNames([3], new Map(), en.play.skills.effectNames), "#3");
});
