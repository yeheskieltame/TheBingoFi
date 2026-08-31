import assert from "node:assert/strict";
import { test } from "node:test";

import { CELL_SWAP, DOUBLE_CALL, GHOST_CALL, NULLIFY, WILD_DAUB } from "@thebingofi/engine";
import { assertKeyParity, LOCALES } from "@thebingofi/i18n";

import { en } from "./en.ts";
import { dictionaries } from "./index.ts";
import { KO_INTENTIONALLY_LATIN, ko } from "./ko.ts";

/** Every dotted path whose leaf is a string, in declaration order. */
function leafPaths(value: unknown, path = ""): string[] {
  if (typeof value === "string") return [path];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, path ? `${path}.${key}` : key));
}

function leafAt(dictionary: unknown, path: string): string {
  let cursor: unknown = dictionary;
  for (const key of path.split(".")) cursor = (cursor as Record<string, unknown>)[key];
  return cursor as string;
}

test("dictionaries cover every supported locale", () => {
  for (const locale of LOCALES) assert.ok(dictionaries[locale], `no dictionary for ${locale}`);
  assert.equal(dictionaries.en, en);
  assert.equal(dictionaries.ko, ko);
});

test("en and ko have full key parity in both directions", () => {
  assertKeyParity(en, ko);
  assertKeyParity(ko, en);
});

test("skill effect names cover every engine effectType in both locales", () => {
  for (const effectType of [WILD_DAUB, DOUBLE_CALL, GHOST_CALL, CELL_SWAP, NULLIFY]) {
    for (const locale of LOCALES) {
      const names: Record<string, string> = dictionaries[locale].play.skills.effectNames;
      assert.ok(names[effectType], `${locale} is missing an effect name for ${effectType}`);
    }
  }
});

test("no Korean value is an untranslated copy of its English counterpart", () => {
  const allowlist = new Set(KO_INTENTIONALLY_LATIN);
  const leftovers = leafPaths(en).filter((path) => leafAt(en, path) === leafAt(ko, path) && !allowlist.has(path));
  assert.deepEqual(leftovers, [], `untranslated Korean strings (add a translation, or allowlist them): ${leftovers}`);
});

test("KO_INTENTIONALLY_LATIN has no stale entries", () => {
  const identical = new Set(leafPaths(en).filter((path) => leafAt(en, path) === leafAt(ko, path)));
  const stale = KO_INTENTIONALLY_LATIN.filter((path) => !identical.has(path));
  assert.deepEqual(stale, [], `allowlisted paths that are no longer identical (drop them): ${stale}`);
});
