"use client";

import Link from "next/link";

import { KpiCard } from "@/components/KpiCard";
import { Badge, Empty, ErrorNotice, Loading, PageHeader, Section, TableWrap, Wallet } from "@/components/ui";
import { usePointsOverview } from "@/hooks/queries";
import { playerHref } from "@/lib/routes";

const KIND_LABELS: Readonly<Record<string, string>> = {
  match_played: "Matches finished",
  match_won: "Matches won",
  quest: "Quests",
  daily: "Daily challenge",
  admin_adjust: "Admin adjustments",
};

export default function PointsPage() {
  const overview = usePointsOverview();
  const data = overview.data;

  return (
    <>
      <PageHeader title="Bingo Points" />
      <ErrorNotice error={overview.error} />
      {overview.isPending ? <Loading /> : null}
      {data ? (
        <>
          <div className="mb-6 grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-3">
            <KpiCard label="Season" value={data.seasonName} />
            <KpiCard label="BP issued this season" value={data.seasonIssued.toLocaleString("en-US")} />
            <KpiCard label="Accounts with BP" value={data.holders.toLocaleString("en-US")} />
          </div>

          <Section title="Today (UTC) by source">
            {data.today.length === 0 ? (
              <Empty>No BP granted today yet.</Empty>
            ) : (
              <TableWrap>
                <table className="tbl max-w-xl">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th className="num">BP</th>
                      <th className="num">Accounts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.today.map((row) => (
                      <tr key={row.kind}>
                        <td>{KIND_LABELS[row.kind] ?? row.kind}</td>
                        <td className="num">{row.total.toLocaleString("en-US")}</td>
                        <td className="num">{row.accounts}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Section>

          <Section title="Top 100 balances">
            {data.top.length === 0 ? (
              <Empty>No balances yet.</Empty>
            ) : (
              <TableWrap>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th className="num">#</th>
                      <th>Player</th>
                      <th>Wallet</th>
                      <th className="num">BP</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.top.map((row, index) => (
                      <tr key={row.id}>
                        <td className="num">{index + 1}</td>
                        <td>
                          <Link href={playerHref(row.id)} className="underline-offset-2 hover:underline">
                            {row.nickname ?? <span className="font-mono text-neutral-500">{row.id.slice(0, 8)}</span>}
                          </Link>
                        </td>
                        <td>
                          <Wallet wallet={row.wallet} />
                        </td>
                        <td className="num font-semibold">{row.balance.toLocaleString("en-US")}</td>
                        <td>{row.banned ? <Badge>Banned</Badge> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Section>
        </>
      ) : null}
    </>
  );
}
