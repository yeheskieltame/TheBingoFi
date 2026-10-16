import { explorerAddressUrl } from "@thebingofi/chain";
import type { AdminOnchainMetrics, AdminOnchainScan } from "@thebingofi/protocol";
import type { ReactNode } from "react";

import { KpiCard } from "@/components/KpiCard";
import { Mono, TableWrap } from "@/components/ui";
import { formatDateTime, formatEth, formatNumber } from "@/lib/format";
import { ONCHAIN_COLUMNS } from "@/lib/metricsTable";

/** "1 wallet", "3 wallets"; "2 default addresses". */
const count = (n: number, noun: string, plural = "s"): string => `${formatNumber(n)} ${noun}${n === 1 ? "" : plural}`;

function Notice({ tone, children }: { readonly tone: "error" | "warn"; readonly children: ReactNode }) {
  const colors =
    tone === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <p role="alert" className={`my-2 rounded-lg border px-3 py-2 ${colors}`}>
      {children}
    </p>
  );
}

function AddressLink({ address }: { readonly address: string }) {
  return (
    <a href={explorerAddressUrl(address)} target="_blank" rel="noreferrer" className="break-all">
      <Mono>{address}</Mono>
    </a>
  );
}

/** One row per UTC day (newest first), the window total and all time. */
function OnchainTable({ scan }: { readonly scan: AdminOnchainScan }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Day (UTC)</th>
            {ONCHAIN_COLUMNS.map((column) => (
              <th key={column.label} scope="col" className="num" title={column.title}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {scan.rows.map((row) => (
            <tr key={row.day}>
              <td className="font-mono whitespace-nowrap">{row.day}</td>
              {ONCHAIN_COLUMNS.map((column) => (
                <td key={column.label} className="num whitespace-nowrap">
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          {(
            [
              ["Window", scan.totals],
              ["All time", scan.overall],
            ] as const
          ).map(([label, totals], i) => (
            <tr key={label} className={`font-semibold ${i === 0 ? "*:border-t-2 *:border-line" : ""}`}>
              <th scope="row">{label}</th>
              {ONCHAIN_COLUMNS.map((column) => (
                <td key={column.label} className="num whitespace-nowrap">
                  {column.cell(totals)}
                </td>
              ))}
            </tr>
          ))}
        </tfoot>
      </table>
    </TableWrap>
  );
}

/** The Metrics page's on-chain numbers: status, cards, the per-day table, and what is counted and excluded. */
export function OnchainSection({ onchain }: { readonly onchain: AdminOnchainMetrics }) {
  const { scan, error } = onchain;
  return (
    <>
      {error ? (
        scan ? (
          <Notice tone="warn">
            The latest refresh failed, so these are the numbers of the last completed scan. {error}
          </Notice>
        ) : (
          <Notice tone="error">
            On-chain numbers are unavailable right now. {error} The numbers above are unaffected.
          </Notice>
        )
      ) : null}

      {scan ? (
        <>
          <p className="mb-4 text-ink-2">
            Complete up to block <Mono>{formatNumber(scan.scannedToBlock)}</Mono>, {formatDateTime(scan.asOf)}: the
            chain&apos;s safe head, a few minutes behind the newest block. The server re-reads it every 2 minutes at
            most. Left out of every number: {count(onchain.defaultExcluded.length, "default address", "es")} (below) and{" "}
            {count(scan.listExcludedWallets, "wallet")} from the <a href="#exclusions">exclusion list</a>.
          </p>
          <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2">
            <KpiCard
              label="Wallets on-chain"
              value={formatNumber(scan.totals.wallets)}
              hint={`All time ${formatNumber(scan.overall.wallets)}`}
            />
            <KpiCard
              label="Transactions"
              value={formatNumber(scan.totals.transactions)}
              hint={`${formatNumber(scan.totals.purchases)} purchases · all time ${formatNumber(scan.overall.transactions)}`}
            />
            <KpiCard
              label="Purchase volume"
              value={`${formatEth(scan.totals.volumeWei)} ETH`}
              hint={`All time ${formatEth(scan.overall.volumeWei)} ETH`}
            />
          </div>
          <OnchainTable scan={scan} />
        </>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 font-semibold">Contracts counted (chain {onchain.chainId})</h3>
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Contract</th>
                  <th scope="col">Address</th>
                  <th scope="col">Counted events</th>
                </tr>
              </thead>
              <tbody>
                {onchain.contracts.map((c) => (
                  <tr key={c.address}>
                    <td>
                      {c.name}
                      <div className="text-[11px] text-ink-2">from block {formatNumber(c.deployBlock)}</div>
                    </td>
                    <td>
                      <AddressLink address={c.address} />
                    </td>
                    <td>
                      {c.userEvents.length > 0 ? (
                        c.userEvents.join(", ")
                      ) : (
                        <span className="text-ink-2">None: every function needs a platform role</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </div>
        <div>
          <h3 className="mb-2 font-semibold">Excluded by default</h3>
          <ul className="space-y-2">
            {onchain.defaultExcluded.map((e) => (
              <li key={e.address}>
                <AddressLink address={e.address} />
                <div className="text-ink-2">{e.sources.join(" · ")}</div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-ink-2">
            {scan
              ? "Owners and the treasury are read from the contracts at every scan; the deployer is listed in the server code."
              : "Listed in the server code; the owners read from the contracts are added once a scan completes."}{" "}
            The <a href="#exclusions">exclusion list</a> adds its wallets on top.
          </p>
        </div>
      </div>
    </>
  );
}
