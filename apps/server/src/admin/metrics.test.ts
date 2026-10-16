/** Metrics day arithmetic (./metrics.ts): no database. The SQL is in metrics.db.test.ts. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { addDays, metricsWindow, retentionCohorts, retentionKnown } from "./metrics.ts";

test("addDays crosses month and year ends in UTC", () => {
  assert.equal(addDays("2026-10-16", -6), "2026-10-10");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("the window ends today (UTC) and reaches back far enough for the D7 summary", () => {
  // Late in the UTC day: still the 16th, whatever the server's local zone says.
  const now = new Date("2026-10-16T23:30:00.000Z");
  assert.deepEqual(metricsWindow(now, 7), {
    days: 7,
    today: "2026-10-16",
    from: "2026-10-10",
    rangeStart: "2026-10-02",
  });
  assert.deepEqual(metricsWindow(now, 1), {
    days: 1,
    today: "2026-10-16",
    from: "2026-10-16",
    rangeStart: "2026-10-08",
  });
  assert.equal(metricsWindow(now, 30).from, "2026-09-17");
});

test("retention is known only once its return day has ended", () => {
  assert.equal(retentionKnown("2026-10-14", 1, "2026-10-16"), true);
  assert.equal(retentionKnown("2026-10-15", 1, "2026-10-16"), false, "the 16th is still running");
  assert.equal(retentionKnown("2026-10-08", 7, "2026-10-16"), true);
  assert.equal(retentionKnown("2026-10-09", 7, "2026-10-16"), false);
});

test("the summaries pool the latest `days` sign-up days whose return day has ended", () => {
  const window = metricsWindow(new Date("2026-10-16T12:00:00.000Z"), 7);
  assert.deepEqual(retentionCohorts(window, 1), { fromDay: "2026-10-08", toDay: "2026-10-14" });
  assert.deepEqual(retentionCohorts(window, 7), { fromDay: "2026-10-02", toDay: "2026-10-08" });
  assert.ok(retentionCohorts(window, 7).fromDay >= window.rangeStart, "the cohort query reads that far back");
});
