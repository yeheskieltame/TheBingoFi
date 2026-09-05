import assert from "node:assert/strict";
import { test } from "node:test";

import { LOCALES } from "./locale.ts";
import { assertKeyParity } from "./parity.ts";
import { pickText } from "./text.ts";
import { brandVocabulary } from "./vocabulary/brand.ts";
import { MODE_KEYS, modesVocabulary } from "./vocabulary/modes.ts";
import { SKILL_EFFECT_TYPES, skillEffectNames, skillsVocabulary } from "./vocabulary/skills.ts";

/**
 * Mirrors the effectType constants exported by @thebingofi/engine
 * (packages/engine/src/engine/skills.ts). Duplicated rather than imported so
 * this package keeps zero dependencies; apps/web's dictionary.test.ts asserts
 * the same list against the real engine constants.
 */
const ENGINE_EFFECT_TYPES = ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"];

test("assertKeyParity accepts identical shapes and reports both missing and extra keys", () => {
  assert.doesNotThrow(() => assertKeyParity({ a: "1", b: { c: "2" } }, { a: "x", b: { c: "y" } }));
  assert.throws(() => assertKeyParity({ a: "1", b: { c: "2" } }, { a: "x", b: {} }), /missing.*b\.c/s);
  assert.throws(() => assertKeyParity({ a: "1" }, { a: "x", z: "y" }), /extra.*z/s);
  assert.throws(() => assertKeyParity({ a: "1" }, { a: { nested: "x" } }), /type mismatch.*a/s);
});

test("assertKeyParity accepts a matching string-array leaf (e.g. a codex entry's howTo/strengths)", () => {
  assert.doesNotThrow(() => assertKeyParity({ steps: ["a", "b", "c"] }, { steps: ["x", "y", "z"] }));
});

test("assertKeyParity rejects a string-array leaf of a different length", () => {
  assert.throws(
    () => assertKeyParity({ steps: ["a", "b", "c"] }, { steps: ["x", "y"] }),
    /array length mismatch.*steps/s,
  );
});

test("assertKeyParity rejects a string-array leaf carrying a non-string element", () => {
  assert.throws(
    () => assertKeyParity({ steps: ["a", "b", "c"] }, { steps: ["x", "y", 3] }),
    /type mismatch.*steps.*expected an array of strings/s,
  );
});

test("assertKeyParity rejects a string-array leaf matched against a non-array value", () => {
  assert.throws(
    () => assertKeyParity({ steps: ["a", "b", "c"] }, { steps: "not an array" }),
    /type mismatch.*steps.*expected an array of strings/s,
  );
});

test("pickText returns the string for the requested locale", () => {
  const text = { en: "Play Now", ko: "지금 플레이" };
  assert.equal(pickText(text, "en"), "Play Now");
  assert.equal(pickText(text, "ko"), "지금 플레이");
});

test("every vocabulary module covers every supported locale", () => {
  for (const locale of LOCALES) {
    assert.ok(skillsVocabulary[locale], `skills vocabulary missing ${locale}`);
    assert.ok(modesVocabulary[locale], `modes vocabulary missing ${locale}`);
    assert.ok(brandVocabulary[locale], `brand vocabulary missing ${locale}`);
  }
});

test("skills vocabulary has an entry per engine effectType, in every locale", () => {
  assert.deepEqual([...SKILL_EFFECT_TYPES], ENGINE_EFFECT_TYPES);
  for (const locale of LOCALES) {
    for (const effectType of ENGINE_EFFECT_TYPES) {
      const copy = skillsVocabulary[locale][effectType as (typeof SKILL_EFFECT_TYPES)[number]];
      assert.ok(copy, `${locale}/${effectType} missing`);
      assert.ok(copy.name.length > 0 && copy.effect.length > 0 && copy.counter.length > 0);
      assert.equal(skillEffectNames[locale][effectType as (typeof SKILL_EFFECT_TYPES)[number]], copy.name);
    }
  }
});

test("skill names stay Latin in every locale (brand policy: skills are proper nouns)", () => {
  for (const effectType of SKILL_EFFECT_TYPES) {
    assert.equal(skillsVocabulary.ko[effectType].name, skillsVocabulary.en[effectType].name);
  }
});

test("vocabulary translations have full key parity between en and ko", () => {
  assertKeyParity(skillsVocabulary.en, skillsVocabulary.ko);
  assertKeyParity(skillsVocabulary.ko, skillsVocabulary.en);
  assertKeyParity(modesVocabulary.en, modesVocabulary.ko);
  assertKeyParity(modesVocabulary.ko, modesVocabulary.en);
  assertKeyParity(brandVocabulary.en, brandVocabulary.ko);
  assertKeyParity(brandVocabulary.ko, brandVocabulary.en);
});

test("mode vocabulary carries a title and a description for each mode card", () => {
  for (const locale of LOCALES) {
    for (const key of MODE_KEYS) {
      const copy = modesVocabulary[locale][key];
      assert.ok(copy.title.length > 0, `${locale}/${key}.title empty`);
      assert.ok(copy.desc.length > 0, `${locale}/${key}.desc empty`);
    }
  }
});

test("brand copy keeps the product name Latin and translates the rest", () => {
  assert.equal(brandVocabulary.en.productName, "TheBingoFi");
  assert.equal(brandVocabulary.ko.productName, "TheBingoFi");
  assert.notEqual(brandVocabulary.ko.tagline, brandVocabulary.en.tagline);
  assert.notEqual(brandVocabulary.ko.launchApp, brandVocabulary.en.launchApp);
});
