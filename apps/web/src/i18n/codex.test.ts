/**
 * Completeness tests for `market.codex` (CLAUDE.md's Skill Codex, phase 16
 * task 1). Task 2's codex page trusts this dictionary blindly - every engine
 * skill must have a real entry, the fallback must stand in for anything not
 * yet cataloged, and no Korean string may be a leftover English paste.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { CELL_SWAP, DOUBLE_CALL, GHOST_CALL, NULLIFY, WILD_DAUB } from "@thebingofi/engine";
import { LOCALES } from "@thebingofi/i18n";

import { en } from "./en.ts";
import { dictionaries } from "./index.ts";
import { ko } from "./ko.ts";

const SKILL_IDS = [WILD_DAUB, DOUBLE_CALL, GHOST_CALL, CELL_SWAP, NULLIFY] as const;

/** The codex's shared (non-per-skill) copy - everything in `market.codex` besides `fallback`/`entries`. */
const SHARED_KEYS = [
  "openPage",
  "backToMarket",
  "storyTitle",
  "howToTitle",
  "strengthsTitle",
  "counterTitle",
  "modesNote",
  "notFoundTitle",
  "notFoundBody",
] as const;

type CodexEntry = { story: string; howTo: readonly string[]; strengths: readonly string[]; counter: string };

function assertEntryShape(entry: CodexEntry, label: string) {
  assert.ok(entry.story.trim().length > 0, `${label}: story is empty`);
  assert.ok(entry.counter.trim().length > 0, `${label}: counter is empty`);
  assert.ok(entry.howTo.length >= 3, `${label}: howTo has fewer than 3 steps (${entry.howTo.length})`);
  assert.ok(entry.strengths.length >= 3, `${label}: strengths has fewer than 3 items (${entry.strengths.length})`);
}

/**
 * leafPaths/leafAt below only ever walk EN-side paths, so a ko array
 * shortened to fewer steps than en's would never be visited and the
 * per-path diff below would pass silently. This pins the array lengths
 * themselves as an explicit, independent check.
 */
function assertArrayLengthsMatch(enEntry: CodexEntry, koEntry: CodexEntry, label: string) {
  assert.equal(
    koEntry.howTo.length,
    enEntry.howTo.length,
    `${label}.howTo: ko has ${koEntry.howTo.length} steps, en has ${enEntry.howTo.length}`,
  );
  assert.equal(
    koEntry.strengths.length,
    enEntry.strengths.length,
    `${label}.strengths: ko has ${koEntry.strengths.length} items, en has ${enEntry.strengths.length}`,
  );
}

/** Every dotted path under a codex entry whose leaf is a string, in declaration order (mirrors dictionary.test.ts's leafPaths). */
function leafPaths(value: unknown, path = ""): string[] {
  if (typeof value === "string") return [path];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, path ? `${path}.${key}` : key));
}

function leafAt(root: unknown, path: string): string {
  let cursor: unknown = root;
  for (const key of path.split(".")) cursor = (cursor as Record<string, unknown>)[key];
  return cursor as string;
}

test("every engine skill has a codex entry with a complete shape, in every locale", () => {
  for (const locale of LOCALES) {
    const { entries } = dictionaries[locale].market.codex;
    for (const skillId of SKILL_IDS) {
      const entry = entries[skillId];
      assert.ok(entry, `${locale} codex is missing an entry for ${skillId}`);
      assertEntryShape(entry, `${locale}.market.codex.entries.${skillId}`);
    }
  }
});

test("the fallback codex entry has a complete shape in every locale", () => {
  for (const locale of LOCALES) {
    assertEntryShape(dictionaries[locale].market.codex.fallback, `${locale}.market.codex.fallback`);
  }
});

test("every codex entry's en and ko copy differ, string by string", () => {
  for (const skillId of SKILL_IDS) {
    const enEntry = en.market.codex.entries[skillId];
    const koEntry = ko.market.codex.entries[skillId];
    assert.ok(enEntry, `en codex is missing an entry for ${skillId}`);
    assert.ok(koEntry, `ko codex is missing an entry for ${skillId}`);
    assertArrayLengthsMatch(enEntry, koEntry, `market.codex.entries.${skillId}`);
    for (const path of leafPaths(enEntry)) {
      assert.notEqual(
        leafAt(koEntry, path),
        leafAt(enEntry, path),
        `ko.market.codex.entries.${skillId}.${path} is untranslated`,
      );
    }
  }
});

test("the fallback entry's en and ko copy differ, string by string", () => {
  assertArrayLengthsMatch(en.market.codex.fallback, ko.market.codex.fallback, "market.codex.fallback");
  for (const path of leafPaths(en.market.codex.fallback)) {
    assert.notEqual(
      leafAt(ko.market.codex.fallback, path),
      leafAt(en.market.codex.fallback, path),
      `ko.market.codex.fallback.${path} is untranslated`,
    );
  }
});

test("shared codex keys are non-empty and translated in both locales", () => {
  for (const key of SHARED_KEYS) {
    const enValue = en.market.codex[key];
    const koValue = ko.market.codex[key];
    assert.ok(enValue.trim().length > 0, `en.market.codex.${key} is empty`);
    assert.ok(koValue.trim().length > 0, `ko.market.codex.${key} is empty`);
    assert.notEqual(koValue, enValue, `ko.market.codex.${key} is untranslated`);
  }
});
