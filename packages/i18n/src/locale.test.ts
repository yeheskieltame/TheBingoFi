import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_LOCALE, isLocale, LOCALES, negotiateLocale } from "./locale.ts";

test("LOCALES is exactly the English/Korean pair, English default", () => {
  assert.deepEqual([...LOCALES], ["en", "ko"]);
  assert.equal(DEFAULT_LOCALE, "en");
});

test("isLocale accepts supported tags only", () => {
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("ko"), true);
  // "id" was dropped in Phase 2 - a stored/legacy preference must not survive.
  assert.equal(isLocale("id"), false);
  assert.equal(isLocale("EN"), false);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(undefined), false);
  assert.equal(isLocale(42), false);
});

test("negotiateLocale picks the highest-q supported language, ignoring region subtags", () => {
  assert.equal(negotiateLocale("en-US,en;q=0.9"), "en");
  assert.equal(negotiateLocale("ko-KR,ko;q=0.9,en;q=0.8"), "ko");
  assert.equal(negotiateLocale("ko-XX;q=0.8,en;q=0.7"), "ko");
  assert.equal(negotiateLocale("fr-FR,fr;q=0.9,en;q=0.1"), "en");
});

test("negotiateLocale falls back to the default for missing, empty, malformed, or unsupported headers", () => {
  assert.equal(negotiateLocale(null), DEFAULT_LOCALE);
  assert.equal(negotiateLocale(""), DEFAULT_LOCALE);
  assert.equal(negotiateLocale("*"), DEFAULT_LOCALE);
  assert.equal(negotiateLocale(";;;q=abc"), DEFAULT_LOCALE);
  assert.equal(negotiateLocale("fr,de"), DEFAULT_LOCALE);
  // Indonesian is no longer supported - it must negotiate down to English.
  assert.equal(negotiateLocale("id-ID,id;q=0.9"), "en");
});
