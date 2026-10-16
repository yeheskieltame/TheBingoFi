/**
 * The on-chain section's aggregation (./onchainMetrics.ts): scanned events ->
 * per-day wallets / transactions / purchases / volume, with exclusions. No
 * database, no chain; readOnchainMetrics is covered with Postgres in
 * metrics.db.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import type { ActivityEvent, ActivityKind } from "../chain/activity.ts";
import { metricsWindow } from "./metrics.ts";
import { aggregateOnchain } from "./onchainMetrics.ts";

const wallet = (c: string): string => `0x${c.repeat(40)}`;
const NOW = new Date("2026-10-16T12:00:00.000Z");
const WEEK = metricsWindow(NOW, 7); // 2026-10-10 .. 2026-10-16

/** Blocks named by their UTC time: one block per event time. */
function fixture(rows: readonly [at: string, kind: ActivityKind, who: string, tx: string, wei?: bigint][]) {
  const blockTimes = new Map<number, number>();
  const events: ActivityEvent[] = rows.map(([at, kind, who, tx, wei], i) => {
    const block = 1_000 + i;
    blockTimes.set(block, Date.parse(at) / 1000);
    return { kind, block, txHash: `0x${tx}`, wallet: wallet(who), wei: wei ?? 0n };
  });
  return { events, blockTimes };
}

const scan = fixture([
  ["2026-10-01T10:00:00Z", "purchase", "a", "01", 100n], // before the 7-day window
  ["2026-10-10T00:00:00Z", "purchase", "a", "02", 250n], // first second of the window
  ["2026-10-12T13:52:16Z", "purchase", "b", "03", 1_000n],
  ["2026-10-12T17:56:24Z", "purchase", "b", "04", 2_000n],
  ["2026-10-12T18:00:00Z", "approval", "c", "05"],
  // One transaction, two events by two wallets (a contract batching a transfer and an approval).
  ["2026-10-14T03:08:14Z", "transfer", "d", "06"],
  ["2026-10-14T03:08:14Z", "approval", "e", "06"],
  ["2026-10-15T23:59:59Z", "voucher", "f", "07"],
  // The deployer's test purchase and a seeded roster wallet.
  ["2026-10-16T01:00:00Z", "purchase", "9", "08", 5_000n],
  ["2026-10-16T02:00:00Z", "purchase", "8", "09", 7_000n],
  ["2026-10-16T11:59:59Z", "purchase", "a", "10", 3n],
]);

test("per UTC day: distinct wallets and transactions, purchases and volume in wei", () => {
  const { rows } = aggregateOnchain(scan, WEEK, new Set());
  assert.deepEqual(
    rows.map((r) => r.day),
    ["2026-10-16", "2026-10-15", "2026-10-14", "2026-10-13", "2026-10-12", "2026-10-11", "2026-10-10"],
    "every day of the window, newest first",
  );
  const byDay = new Map(rows.map((r) => [r.day, r]));
  assert.deepEqual(byDay.get("2026-10-12"), {
    day: "2026-10-12",
    wallets: 2,
    transactions: 3,
    purchases: 2,
    volumeWei: "3000",
  });
  assert.deepEqual(byDay.get("2026-10-14"), {
    day: "2026-10-14",
    wallets: 2,
    transactions: 1,
    purchases: 0,
    volumeWei: "0",
  });
  assert.deepEqual(byDay.get("2026-10-15"), {
    day: "2026-10-15",
    wallets: 1,
    transactions: 1,
    purchases: 0,
    volumeWei: "0",
  });
  assert.deepEqual(byDay.get("2026-10-16"), {
    day: "2026-10-16",
    wallets: 3,
    transactions: 3,
    purchases: 3,
    volumeWei: "12003",
  });
  assert.deepEqual(byDay.get("2026-10-13"), {
    day: "2026-10-13",
    wallets: 0,
    transactions: 0,
    purchases: 0,
    volumeWei: "0",
  });
  assert.equal(byDay.get("2026-10-10")?.purchases, 1, "midnight UTC belongs to the new day");
});

test("window totals count wallets and transactions once; all time reaches back to the deploy", () => {
  const { totals, overall } = aggregateOnchain(scan, WEEK, new Set());
  // a, b, c, d, e, f, 9, 8 (a also bought on the 10th and the 16th).
  assert.deepEqual(totals, { wallets: 8, transactions: 9, purchases: 6, volumeWei: "15253" });
  assert.deepEqual(overall, { wallets: 8, transactions: 10, purchases: 7, volumeWei: "15353" });
});

test("excluded wallets leave every number; a transaction stays while one of its wallets counts", () => {
  const excluded = new Set([wallet("9"), wallet("8"), wallet("e")]);
  const { rows, totals, overall } = aggregateOnchain(scan, WEEK, excluded);
  const byDay = new Map(rows.map((r) => [r.day, r]));
  assert.deepEqual(byDay.get("2026-10-16"), {
    day: "2026-10-16",
    wallets: 1,
    transactions: 1,
    purchases: 1,
    volumeWei: "3",
  });
  assert.deepEqual(byDay.get("2026-10-14"), {
    day: "2026-10-14",
    wallets: 1,
    transactions: 1,
    purchases: 0,
    volumeWei: "0",
  });
  assert.deepEqual(totals, { wallets: 5, transactions: 7, purchases: 4, volumeWei: "3253" });
  assert.deepEqual(overall, { wallets: 5, transactions: 8, purchases: 5, volumeWei: "3353" });

  const onlyTx06 = aggregateOnchain(scan, WEEK, new Set([wallet("d"), wallet("e")]));
  assert.equal(onlyTx06.rows.find((r) => r.day === "2026-10-14")?.transactions, 0, "no counted wallet left in it");
});

test("1 day is today only; 30 days reach back over the month end", () => {
  const today = aggregateOnchain(scan, metricsWindow(NOW, 1), new Set());
  assert.deepEqual(today.rows, [{ day: "2026-10-16", wallets: 3, transactions: 3, purchases: 3, volumeWei: "12003" }]);
  assert.deepEqual(today.totals, { wallets: 3, transactions: 3, purchases: 3, volumeWei: "12003" });

  const month = aggregateOnchain(scan, metricsWindow(NOW, 30), new Set());
  assert.equal(month.rows.length, 30);
  assert.equal(month.rows.at(-1)?.day, "2026-09-17");
  assert.deepEqual(month.totals, month.overall, "everything since the deploy is inside 30 days here");
});

test("volume stays exact past Number.MAX_SAFE_INTEGER", () => {
  const big = fixture([
    ["2026-10-16T01:00:00Z", "purchase", "a", "01", 10n ** 18n],
    ["2026-10-16T02:00:00Z", "purchase", "b", "02", 10n ** 18n + 1n],
  ]);
  assert.equal(aggregateOnchain(big, WEEK, new Set()).totals.volumeWei, "2000000000000000001");
});

test("an event without a block timestamp is a bug, not a silent zero", () => {
  const broken = { events: scan.events, blockTimes: new Map<number, number>() };
  assert.throws(() => aggregateOnchain(broken, WEEK, new Set()), /No timestamp for block 1000/);
});
