/**
 * The Metrics page's per-day columns, off-chain and on-chain, shared by the
 * tables and their tab-separated copy (pasted into the weekly report). Pure.
 */

import type {
  AdminMetricsDay,
  AdminMetricsResponse,
  AdminOnchainTotals,
  AdminRetentionCell,
} from "@thebingofi/protocol";

import { EMPTY, formatEth, formatNumber, formatPercent } from "./format.ts";

type Totals = AdminMetricsResponse["totals"];

export interface MetricsColumn {
  readonly label: string;
  /** The definition, shown on hover. */
  readonly title: string;
  readonly cell: (row: AdminMetricsDay) => string;
  /** null: no meaningful window total (retention: see the summary cards). */
  readonly total: ((totals: Totals) => string) | null;
}

/** "50.0% (1/2)"; "not yet" while the return day is still running; a dash for a day with no sign-ups. */
export function retentionText(cell: AdminRetentionCell | null): string {
  if (cell === null) return "not yet";
  if (cell.cohort === 0) return EMPTY;
  return `${formatPercent(cell.retained / cell.cohort)} (${cell.retained}/${cell.cohort})`;
}

const count = (key: keyof Totals): Pick<MetricsColumn, "cell" | "total"> => ({
  cell: (row) => formatNumber(row[key]),
  total: (totals) => formatNumber(totals[key]),
});

export const METRICS_COLUMNS: readonly MetricsColumn[] = [
  { label: "New players", title: "Accounts created that day (guest or wallet)", ...count("newPlayers") },
  {
    label: "Wallet linked",
    title: "Of that day's new accounts, those with a wallet linked now",
    ...count("newWalletLinked"),
  },
  {
    label: "Active",
    title: "Accounts that finished a match or played the Daily that day; the total is distinct accounts",
    ...count("activePlayers"),
  },
  {
    label: "D1",
    title: "Of that day's sign-ups, the share active the next day",
    cell: (row) => retentionText(row.d1),
    total: null,
  },
  {
    label: "D7",
    title: "Of that day's sign-ups, the share active 7 days later",
    cell: (row) => retentionText(row.d7),
    total: null,
  },
  { label: "VS Bot", title: "Finished VS Bot matches", ...count("matchesVsBot") },
  {
    label: "Quick + private",
    title: "Finished matches between players (Quick Match and private rooms)",
    ...count("matchesHuman"),
  },
  { label: "Daily plays", title: "Daily Challenge plays", ...count("dailyPlays") },
  {
    label: "Active clubs",
    title: "Clubs with a current member active that day; the total is distinct clubs",
    ...count("activeClubs"),
  },
  { label: "Posts", title: "Clubhouse (Plaza) messages, replies included", ...count("plazaPosts") },
  { label: "Replies", title: "Of the posts, the replies", ...count("plazaReplies") },
  { label: "Referral sign-ups", title: "Accounts that joined through a referral link", ...count("referralsJoined") },
  {
    label: "Referrals counted",
    title: "Referrals that counted that day (wallet linked and a finished match)",
    ...count("referralsQualified"),
  },
];

export interface OnchainColumn {
  readonly label: string;
  /** The column's name in the copied report, next to the off-chain columns. */
  readonly reportLabel: string;
  readonly title: string;
  /** A day row, the window totals and the all-time totals share one shape. */
  readonly cell: (row: AdminOnchainTotals) => string;
}

export const ONCHAIN_COLUMNS: readonly OnchainColumn[] = [
  {
    label: "Wallets",
    reportLabel: "On-chain wallets",
    title: "Distinct wallets behind the counted events; the window and all-time figures count each wallet once",
    cell: (row) => formatNumber(row.wallets),
  },
  {
    label: "Transactions",
    reportLabel: "On-chain transactions",
    title: "Distinct transactions with at least one counted event",
    cell: (row) => formatNumber(row.transactions),
  },
  {
    label: "Purchases",
    reportLabel: "On-chain purchases",
    title: "Marketplace purchases (one Purchased event per buy)",
    cell: (row) => formatNumber(row.purchases),
  },
  {
    label: "Volume (ETH)",
    reportLabel: "Purchase volume (ETH)",
    title: "What buyers paid (Purchased.total), refunds deducted",
    cell: (row) => formatEth(row.volumeWei),
  },
];

/**
 * The tables as tab-separated text: a header, one line per day (newest
 * first), then the window total. On-chain columns follow when the server has
 * a chain configured; they are empty while no scan has completed.
 */
export function metricsTsv(data: AdminMetricsResponse): string {
  const plain = (value: string) => (value === EMPTY || value === "not yet" ? "" : value.replaceAll(",", ""));
  const chain = data.onchain;
  const chainDay = new Map((chain?.scan?.rows ?? []).map((row) => [row.day, row]));
  const chainCells = (row: AdminOnchainTotals | undefined): string[] =>
    chain ? ONCHAIN_COLUMNS.map((c) => (row ? plain(c.cell(row)) : "")) : [];
  const lines = [
    ["Day (UTC)", ...METRICS_COLUMNS.map((c) => c.label), ...(chain ? ONCHAIN_COLUMNS.map((c) => c.reportLabel) : [])],
    ...data.rows.map((row) => [
      row.day,
      ...METRICS_COLUMNS.map((c) => plain(c.cell(row))),
      ...chainCells(chainDay.get(row.day)),
    ]),
    [
      `Total ${data.from} to ${data.to}`,
      ...METRICS_COLUMNS.map((c) => (c.total ? plain(c.total(data.totals)) : "")),
      ...chainCells(chain?.scan?.totals),
    ],
  ];
  return lines.map((line) => line.join("\t")).join("\n");
}
