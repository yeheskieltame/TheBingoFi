import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AdminMetricsDay, AdminMetricsResponse } from "@thebingofi/protocol";

import { METRICS_COLUMNS, metricsTsv, retentionText } from "./metricsTable.ts";

const zeros = {
  newPlayers: 0,
  newWalletLinked: 0,
  activePlayers: 0,
  matchesVsBot: 0,
  matchesHuman: 0,
  dailyPlays: 0,
  activeClubs: 0,
  plazaPosts: 0,
  plazaReplies: 0,
  referralsJoined: 0,
  referralsQualified: 0,
};

const row = (day: string, extra: Partial<AdminMetricsDay> = {}): AdminMetricsDay => ({
  day,
  ...zeros,
  d1: null,
  d7: null,
  ...extra,
});

const data: AdminMetricsResponse = {
  days: 7,
  from: "2026-10-15",
  to: "2026-10-16",
  rows: [row("2026-10-16", { newPlayers: 1234 }), row("2026-10-15", { d1: { cohort: 4, retained: 1 } })],
  totals: { ...zeros, newPlayers: 1234 },
  retention: {
    d1: { fromDay: "2026-10-08", toDay: "2026-10-14", cohort: 0, retained: 0 },
    d7: { fromDay: "2026-10-02", toDay: "2026-10-08", cohort: 0, retained: 0 },
  },
  overall: { accounts: 0, walletLinked: 0, referralsJoined: 0, referralsQualified: 0 },
  excluded: { accounts: 0, entries: 0 },
};

describe("retentionText", () => {
  it("shows the share with its counts, 'not yet' while unknown, a dash for no sign-ups", () => {
    assert.equal(retentionText({ cohort: 4, retained: 1 }), "25.0% (1/4)");
    assert.equal(retentionText(null), "not yet");
    assert.equal(retentionText({ cohort: 0, retained: 0 }), "—");
  });
});

describe("metricsTsv", () => {
  it("is a header, one line per day and the window total, tab-separated with plain numbers", () => {
    const lines = metricsTsv(data).split("\n");
    assert.equal(lines.length, 4);
    assert.deepEqual(lines[0]!.split("\t"), ["Day (UTC)", ...METRICS_COLUMNS.map((c) => c.label)]);
    const today = lines[1]!.split("\t");
    assert.equal(today[0], "2026-10-16");
    assert.equal(today[1], "1234", "no thousands separator");
    assert.equal(today[4], "", "unknown retention is an empty cell");
    assert.equal(lines[2]!.split("\t")[4], "25.0% (1/4)");
    const total = lines[3]!.split("\t");
    assert.equal(total[0], "Total 2026-10-15 to 2026-10-16");
    assert.equal(total[1], "1234");
    assert.equal(total[4], "", "no pooled retention in the total line");
    assert.equal(total.length, METRICS_COLUMNS.length + 1);
  });
});
