import assert from "node:assert/strict";
import { test } from "node:test";

import { assertKeyParity } from "@thebingofi/i18n";

import { en } from "./en.ts";
import { getDictionary } from "./index.ts";
import { KO_INTENTIONALLY_LATIN, ko } from "./ko.ts";

/** Every dotted path whose leaf is a string, paired with that string. Arrays index by position. */
function leaves(value: unknown, path: string[] = [], out: Array<[string, string]> = []): Array<[string, string]> {
  if (typeof value === "string") out.push([path.join("."), value]);
  else if (Array.isArray(value)) value.forEach((item, index) => leaves(item, [...path, String(index)], out));
  else if (value && typeof value === "object")
    for (const [key, child] of Object.entries(value)) leaves(child, [...path, key], out);
  return out;
}

/**
 * `assertKeyParity` walks strings, plain objects, and same-length string
 * arrays (treated as a single leaf, checked only for matching length). This
 * dictionary's one array, `howToPlay.steps`, holds objects (`{title, body}`)
 * rather than strings, so it still isn't a leaf the shared check can handle
 * directly. Re-keying arrays by index turns them into plain objects so the
 * shared check runs over the whole tree at full strength: a missing step, an
 * extra step, or a leaf that is a string on one side and an object on the
 * other still fails.
 */
function indexArrays(value: unknown): unknown {
  if (Array.isArray(value)) return Object.fromEntries(value.map((item, index) => [String(index), indexArrays(item)]));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, indexArrays(child)]));
  return value;
}

test("en and ko carry the same keys", () => {
  const enKeyed = indexArrays(en) as object;
  const koKeyed = indexArrays(ko) as object;
  assertKeyParity(enKeyed, koKeyed);
  assertKeyParity(koKeyed, enKeyed);
});

test("every ko leaf differs from en unless allowlisted", () => {
  const allow = new Set(KO_INTENTIONALLY_LATIN);
  const enLeaves = new Map(leaves(en));
  const identical = leaves(ko).filter(([path, value]) => enLeaves.get(path) === value && !allow.has(path));
  assert.deepEqual(identical, [], "untranslated ko strings");
});

test("KO_INTENTIONALLY_LATIN has no stale entries", () => {
  const enLeaves = new Map(leaves(en));
  const koLeaves = new Map(leaves(ko));
  const stale = KO_INTENTIONALLY_LATIN.filter((path) => enLeaves.get(path) !== koLeaves.get(path));
  assert.deepEqual(stale, []);
});

test("no leaf is empty or has stray whitespace", () => {
  for (const dictionary of [en, ko]) {
    for (const [path, value] of leaves(dictionary)) {
      assert.ok(value.trim().length > 0, `${path} is empty`);
      assert.equal(value, value.trim(), `${path} has stray whitespace`);
    }
  }
});

test("getDictionary returns the requested locale", () => {
  assert.equal(getDictionary("en").hero.headline, en.hero.headline);
  assert.equal(getDictionary("ko").hero.headline, ko.hero.headline);
});
