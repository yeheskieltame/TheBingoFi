import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AdminMetricsDay, AdminMetricsResponse, AdminOnchainMetrics } from "@thebingofi/protocol";

import { METRICS_COLUMNS, metricsTsv, ONCHAIN_COLUMNS, retentionText } from "./metricsTable.ts";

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
  onchain: null,
};

const chain = (scan: AdminOnchainMetrics["scan"]): AdminOnchainMetrics => ({
  chainId: 91342,
  contracts: [],
  defaultExcluded: [],
  scan,
  error: scan ? null : "GIWA Sepolia RPC: HTTP request failed.",
});

const scanned = chain({
  scannedToBlock: 38_818_541,
  asOf: "2026-10-16T15:14:17.000Z",
  rows: [
    { day: "2026-10-16", wallets: 1, transactions: 1, purchases: 1, volumeWei: "476425000000000" },
    { day: "2026-10-15", wallets: 1, transactions: 3, purchases: 3, volumeWei: "2142590000000000" },
  ],
  totals: { wallets: 2, transactions: 4, purchases: 4, volumeWei: "2619015000000000" },
  overall: { wallets: 4, transactions: 1_234, purchases: 10, volumeWei: "6666010000000000" },
  listExcludedWallets: 0,
});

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
    assert.equal(total.length, METRICS_COLUMNS.length + 1, "no chain configured: no on-chain columns");
  });

  it("appends the on-chain columns per day and for the window, volume in exact ETH", () => {
    const lines = metricsTsv({ ...data, onchain: scanned }).split("\n");
    const offchain = METRICS_COLUMNS.length + 1;
    assert.deepEqual(lines[0]!.split("\t").slice(offchain), [
      "On-chain wallets",
      "On-chain transactions",
      "On-chain purchases",
      "Purchase volume (ETH)",
    ]);
    assert.deepEqual(lines[1]!.split("\t").slice(offchain), ["1", "1", "1", "0.000476425"]);
    assert.deepEqual(lines[2]!.split("\t").slice(offchain), ["1", "3", "3", "0.00214259"]);
    assert.deepEqual(lines[3]!.split("\t").slice(offchain), ["2", "4", "4", "0.002619015"], "the window, not all time");
  });

  it("leaves the on-chain cells empty while no scan has completed", () => {
    const lines = metricsTsv({ ...data, onchain: chain(null) }).split("\n");
    assert.equal(lines[0]!.split("\t").length, METRICS_COLUMNS.length + 1 + ONCHAIN_COLUMNS.length);
    for (const line of lines.slice(1)) {
      assert.deepEqual(line.split("\t").slice(METRICS_COLUMNS.length + 1), ["", "", "", ""]);
    }
  });
});

describe("ONCHAIN_COLUMNS", () => {
  it("formats day rows and totals alike, with thousands separators for counts", () => {
    assert.deepEqual(
      ONCHAIN_COLUMNS.map((c) => c.cell(scanned.scan!.overall)),
      ["4", "1,234", "10", "0.00666601"],
    );
  });
});
