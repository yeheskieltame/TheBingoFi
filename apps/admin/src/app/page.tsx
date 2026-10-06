"use client";

import { KpiCard } from "@/components/KpiCard";
import { ErrorNotice, Loading, PageHeader, Time } from "@/components/ui";
import { useOverview } from "@/hooks/queries";
import { formatNumber, formatPercent, ratio } from "@/lib/format";

export default function OverviewPage() {
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useOverview();

  return (
    <>
      <PageHeader title="Overview">
        {dataUpdatedAt ? (
          <span className="text-neutral-600">
            Updated <Time at={dataUpdatedAt} />
          </span>
        ) : null}
        <button type="button" className="btn" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </PageHeader>
      <ErrorNotice error={error} />
      {isPending ? <Loading /> : null}
      {data ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
          <KpiCard label="DAU" value={formatNumber(data.dau)} />
          <KpiCard label="WAU" value={formatNumber(data.wau)} />
          <KpiCard label="MAU" value={formatNumber(data.mau)} />
          <KpiCard label="New accounts 24h" value={formatNumber(data.newAccounts24h)} />
          <KpiCard
            label="Wallet linked"
            value={formatPercent(ratio(data.walletLinkedAccounts, data.totalAccounts))}
            hint={`${formatNumber(data.walletLinkedAccounts)} of ${formatNumber(data.totalAccounts)} accounts`}
          />
          <KpiCard
            label="Matches 24h"
            value={formatNumber(data.matches24h)}
            hint={`vs bot ${formatNumber(data.botMatches24h)} (${formatPercent(ratio(data.botMatches24h, data.matches24h))})`}
          />
          <KpiCard
            label="Live rooms"
            value={formatNumber(data.liveRooms)}
            hint={`${formatNumber(data.livePlayers)} players`}
          />
          <KpiCard label={`BP issued ${data.seasonId}`} value={formatNumber(data.bpIssuedSeason)} />
          <KpiCard label="D1 retention" value={formatPercent(data.d1Retention)} />
          <KpiCard label="D7 retention" value={formatPercent(data.d7Retention)} />
          <KpiCard label="Open flags" value={formatNumber(data.openFlags)} hint="Review queue" href="/flags" />
        </div>
      ) : null}
    </>
  );
}
