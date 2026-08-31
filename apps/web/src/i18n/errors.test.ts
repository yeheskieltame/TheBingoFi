/**
 * The wire contract's `code` is the only stable thing a failing ack/envelope
 * carries (packages/protocol/src/errors.ts) - these tests pin the guarantee
 * the UI depends on: every code the server can possibly send has a player-
 * facing sentence in EVERY locale, and anything unmapped still shows the
 * developer diagnostic rather than an empty banner.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { LOCALES } from "@thebingofi/i18n";
import { ALL_ERROR_CODES } from "@thebingofi/protocol";

import { errorMessage } from "./errors.ts";
import { en } from "./en.ts";
import { dictionaries } from "./index.ts";
import { ko } from "./ko.ts";

test("ALL_ERROR_CODES has no duplicates", () => {
  assert.equal(new Set(ALL_ERROR_CODES).size, ALL_ERROR_CODES.length);
});

test("every ErrorCode has a non-empty message in every locale", () => {
  for (const locale of LOCALES) {
    const messages: Record<string, string> = dictionaries[locale].errors;
    for (const code of ALL_ERROR_CODES) {
      assert.equal(typeof messages[code], "string", `${locale} is missing an error message for ${code}`);
      assert.ok((messages[code] ?? "").trim().length > 0, `${locale}'s message for ${code} is blank`);
    }
  }
});

test("no errors section carries keys that are not real ErrorCodes", () => {
  const known = new Set<string>(ALL_ERROR_CODES);
  for (const locale of LOCALES) {
    const stale = Object.keys(dictionaries[locale].errors).filter((key) => !known.has(key));
    assert.deepEqual(stale, [], `${locale} has error keys that are not ErrorCodes: ${stale}`);
  }
});

// Same leftover guard dictionary.test.ts applies to the whole dictionary,
// narrowed to `errors` - no code is allowlisted in KO_INTENTIONALLY_LATIN,
// so every Korean error sentence must be a real translation.
test("every Korean error message is translated, not a copy of the English one", () => {
  const leftovers = ALL_ERROR_CODES.filter((code) => ko.errors[code] === en.errors[code]);
  assert.deepEqual(leftovers, [], `untranslated Korean error messages: ${leftovers}`);
});

test("errorMessage returns the dictionary sentence for a known code", () => {
  assert.equal(errorMessage(en, "NOT_YOUR_TURN", "raw diagnostic"), en.errors.NOT_YOUR_TURN);
  assert.equal(errorMessage(ko, "NOT_YOUR_TURN", "raw diagnostic"), ko.errors.NOT_YOUR_TURN);
});

test("errorMessage falls back to the raw diagnostic when there is no code", () => {
  assert.equal(errorMessage(en, undefined, "Network error"), "Network error");
  assert.equal(errorMessage(ko, undefined, "Network error"), "Network error");
});

test("errorMessage falls back for a code this build does not know yet", () => {
  // A newer server may send a code this client's dictionary predates - it
  // must degrade to the English diagnostic, never to an empty banner.
  const future = "SOME_FUTURE_CODE" as (typeof ALL_ERROR_CODES)[number];
  assert.equal(errorMessage(en, future, "Server said no"), "Server said no");
});
