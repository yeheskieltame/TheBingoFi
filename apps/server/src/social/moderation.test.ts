import { test } from "node:test";
import assert from "node:assert/strict";

import { cleanText } from "./moderation.ts";

test("cleanText masks whole English words in any case and leaves look-alikes alone", () => {
  assert.equal(cleanText("what the FUCK was that"), "what the **** was that");
  assert.equal(cleanText("classic scrap Dickens"), "classic scrap Dickens");
  assert.equal(cleanText("gg, shit happens"), "gg, **** happens");
});

test("cleanText masks Korean slurs inside words", () => {
  assert.equal(cleanText("아 씨발 졌다"), "아 ** 졌다");
  assert.equal(cleanText("병신같이"), "**같이");
  assert.equal(cleanText("좋은 게임이었습니다"), "좋은 게임이었습니다");
});
