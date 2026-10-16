/**
 * The Metrics page's on-chain section: the scanned user events
 * (../chain/activity.ts) per UTC day of the window, with the default-excluded
 * addresses and the exclusion list's wallets left out of every number.
 * aggregateOnchain is pure; readOnchainMetrics adds the database read.
 */
import type { Pool } from "pg";
import type { AdminOnchainDay, AdminOnchainMetrics, AdminOnchainScan, AdminOnchainTotals } from "@thebingofi/protocol";

import type { ActivityScan, ActivityScanner } from "../chain/activity.ts";
import { addDays, type MetricsWindow } from "./metrics.ts";

/** The exclusion list's wallets: wallet keys, and the wallet linked to each excluded account id. */
const LIST_WALLETS_SQL = `
  SELECT e.wallet FROM metrics_exclusions e WHERE e.wallet IS NOT NULL
  UNION
  SELECT lower(p.wallet) FROM metrics_exclusions e JOIN players p ON p.id = e.account_id WHERE p.wallet IS NOT NULL`;

export async function listExcludedWallets(pool: Pool): Promise<Set<string>> {
  const { rows } = await pool.query<{ wallet: string }>(LIST_WALLETS_SQL);
  return new Set(rows.map((row) => row.wallet));
}

class Tally {
  readonly wallets = new Set<string>();
  readonly transactions = new Set<string>();
  purchases = 0;
  volume = 0n;

  totals(): AdminOnchainTotals {
    return {
      wallets: this.wallets.size,
      transactions: this.transactions.size,
      purchases: this.purchases,
      volumeWei: this.volume.toString(),
    };
  }
}

/**
 * Per-day rows (newest first, every day of the window), window totals and
 * all-time totals. An event counts unless its wallet is in `excluded`
 * (lowercase); a transaction counts when at least one of its events does.
 */
export function aggregateOnchain(
  scan: Pick<ActivityScan, "events" | "blockTimes">,
  window: MetricsWindow,
  excluded: ReadonlySet<string>,
): Pick<AdminOnchainScan, "rows" | "totals" | "overall"> {
  const byDay = new Map<string, Tally>();
  const inWindow = new Tally();
  const overall = new Tally();
  for (const event of scan.events) {
    if (excluded.has(event.wallet)) continue;
    const time = scan.blockTimes.get(event.block);
    if (time === undefined) throw new Error(`No timestamp for block ${event.block}`);
    const day = new Date(time * 1000).toISOString().slice(0, 10);
    const tallies = [overall];
    if (day >= window.from && day <= window.today) {
      let tally = byDay.get(day);
      if (!tally) byDay.set(day, (tally = new Tally()));
      tallies.push(inWindow, tally);
    }
    for (const tally of tallies) {
      tally.wallets.add(event.wallet);
      tally.transactions.add(event.txHash);
      if (event.kind === "purchase") {
        tally.purchases += 1;
        tally.volume += event.wei;
      }
    }
  }
  const rows: AdminOnchainDay[] = [];
  for (let i = 0; i < window.days; i++) {
    const day = addDays(window.today, -i);
    rows.push({ day, ...(byDay.get(day) ?? new Tally()).totals() });
  }
  return { rows, totals: inWindow.totals(), overall: overall.totals() };
}

/** Never fails on the chain's account: an RPC problem is `error`, next to the last completed scan if any. */
export async function readOnchainMetrics(
  pool: Pool,
  scanner: ActivityScanner,
  window: MetricsWindow,
): Promise<AdminOnchainMetrics> {
  const [{ scan, error }, listed] = await Promise.all([scanner.read(), listExcludedWallets(pool)]);
  const defaultExcluded = scan?.defaultExcluded ?? scanner.listedExcluded;
  const base = {
    chainId: scanner.chainId,
    contracts: scanner.contracts.map((c) => ({ ...c, address: c.address.toLowerCase() })),
    defaultExcluded,
    error,
  };
  if (!scan) return { ...base, scan: null };
  const excluded = new Set([...listed, ...defaultExcluded.map((e) => e.address)]);
  let aggregated: ReturnType<typeof aggregateOnchain>;
  try {
    aggregated = aggregateOnchain(scan, window, excluded);
  } catch (err) {
    // A bug here must not take the off-chain numbers down with it.
    console.error("[admin] on-chain metrics aggregation failed:", err);
    return { ...base, scan: null, error: "On-chain numbers could not be computed; see the server log." };
  }
  return {
    ...base,
    scan: {
      scannedToBlock: scan.scannedToBlock,
      asOf: new Date(scan.scannedToTime * 1000).toISOString(),
      ...aggregated,
      listExcludedWallets: listed.size,
    },
  };
}
