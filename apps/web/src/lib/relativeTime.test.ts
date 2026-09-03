import assert from "node:assert/strict";
import { test } from "node:test";

import { dictionaries } from "../i18n/index.ts";
import { relativeTime, type RelativeTimeStrings } from "./relativeTime.ts";

/** Same mapping components/PlazaPost.tsx and PlazaReply.tsx use to go from the dictionary's `clubhouse` block to RelativeTimeStrings. */
function stringsFor(dict: (typeof dictionaries)[keyof typeof dictionaries]): RelativeTimeStrings {
  return {
    justNow: dict.clubhouse.timeJustNow,
    minuteSuffix: dict.clubhouse.timeMinuteSuffix,
    hourSuffix: dict.clubhouse.timeHourSuffix,
    yesterday: dict.clubhouse.timeYesterday,
    daySuffix: dict.clubhouse.timeDaySuffix,
  };
}

const NOW = 1_700_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

for (const [locale, dict] of Object.entries(dictionaries)) {
  const strings = stringsFor(dict);

  test(`relativeTime (${locale}): under 1 minute is "just now"`, () => {
    assert.equal(relativeTime(NOW, strings, NOW), strings.justNow);
    assert.equal(relativeTime(NOW - (MINUTE - 1), strings, NOW), strings.justNow);
  });

  test(`relativeTime (${locale}): 1-59 minutes renders as a minute count`, () => {
    assert.equal(relativeTime(NOW - MINUTE, strings, NOW), `1${strings.minuteSuffix}`);
    assert.equal(relativeTime(NOW - 59 * MINUTE, strings, NOW), `59${strings.minuteSuffix}`);
  });

  test(`relativeTime (${locale}): 1-23 hours renders as an hour count`, () => {
    assert.equal(relativeTime(NOW - HOUR, strings, NOW), `1${strings.hourSuffix}`);
    assert.equal(relativeTime(NOW - 23 * HOUR, strings, NOW), `23${strings.hourSuffix}`);
  });

  test(`relativeTime (${locale}): 24-47 hours renders as "yesterday"`, () => {
    assert.equal(relativeTime(NOW - 24 * HOUR, strings, NOW), strings.yesterday);
    assert.equal(relativeTime(NOW - 47 * HOUR, strings, NOW), strings.yesterday);
  });

  test(`relativeTime (${locale}): 48+ hours renders as a day count`, () => {
    assert.equal(relativeTime(NOW - 48 * HOUR, strings, NOW), `2${strings.daySuffix}`);
    assert.equal(relativeTime(NOW - 3 * DAY, strings, NOW), `3${strings.daySuffix}`);
  });
}
