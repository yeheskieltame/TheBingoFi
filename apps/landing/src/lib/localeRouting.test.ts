import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveLocaleRoute } from "./localeRouting.ts";

test("valid prefix passes through with its locale", () => {
  assert.deepEqual(resolveLocaleRoute("/en", undefined, null), { kind: "pass", locale: "en" });
  assert.deepEqual(resolveLocaleRoute("/ko/anything", undefined, "en"), { kind: "pass", locale: "ko" });
});

test("root negotiates from Accept-Language when there is no cookie", () => {
  assert.deepEqual(resolveLocaleRoute("/", undefined, "ko-KR,ko;q=0.9,en;q=0.8"), { kind: "redirect", to: "/ko" });
  assert.deepEqual(resolveLocaleRoute("/", undefined, "en-US"), { kind: "redirect", to: "/en" });
  assert.deepEqual(resolveLocaleRoute("/", undefined, null), { kind: "redirect", to: "/en" });
});

test("a valid cookie wins over Accept-Language; an invalid cookie is ignored", () => {
  assert.deepEqual(resolveLocaleRoute("/", "en", "ko"), { kind: "redirect", to: "/en" });
  assert.deepEqual(resolveLocaleRoute("/", "id", "ko"), { kind: "redirect", to: "/ko" });
});

test("unprefixed and unknown-prefixed paths are re-prefixed, path kept", () => {
  assert.deepEqual(resolveLocaleRoute("/whatever", undefined, null), { kind: "redirect", to: "/en/whatever" });
  assert.deepEqual(resolveLocaleRoute("/xx/foo", undefined, "ko"), { kind: "redirect", to: "/ko/xx/foo" });
});

test("a locale is only recognised as a whole first segment", () => {
  // `/enigma` starts with "en" but is not the English tree.
  assert.deepEqual(resolveLocaleRoute("/enigma", undefined, null), { kind: "redirect", to: "/en/enigma" });
  assert.deepEqual(resolveLocaleRoute("/koala", "ko", null), { kind: "redirect", to: "/ko/koala" });
});
