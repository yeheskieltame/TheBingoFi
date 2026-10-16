"use client";

import type { AdminExclusionAddRequest, AdminExclusionRow, AdminMetricsDays } from "@thebingofi/protocol";
import { useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { AddExclusionForm, ImportRosterForm } from "@/components/ExclusionForms";
import { ExclusionsTable } from "@/components/ExclusionsTable";
import { KpiCard } from "@/components/KpiCard";
import { MetricsTable } from "@/components/MetricsTable";
import { OnchainSection } from "@/components/OnchainSection";
import { Empty, ErrorNotice, Loading, Mono, PageHeader, Section, Time } from "@/components/ui";
import { useAdminMutation, useExclusions, useMetrics } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";
import { formatNumber, formatPercent, ratio } from "@/lib/format";
import { metricsTsv } from "@/lib/metricsTable";

const WINDOWS: readonly AdminMetricsDays[] = [1, 7, 30];

const DEFINITIONS: readonly (readonly [string, string])[] = [
  ["Days", "UTC calendar days; the window ends today, so today's numbers are still growing."],
  [
    "Exclusions",
    "Every number leaves out the accounts on the exclusion list below, matched by account id or by the wallet linked to the account: the seeded roster and the team's own accounts.",
  ],
  ["New players", "Accounts created that day. Every new browser that reaches the game gets one, guest or wallet."],
  [
    "Active players",
    "Accounts that finished a match (any mode, VS Bot included) or played the Daily that day. The window figure counts each account once. (Overview's DAU counts anyone who connected.)",
  ],
  [
    "D1 / D7 retention",
    'Of the accounts created on a day, the share active (as above) 1 / 7 days later; "not yet" until that day has ended. The cards pool the latest complete sign-up days and name them.',
  ],
  [
    "Matches",
    "Finished matches with at least one counted player, by end time. VS Bot, or between players (Quick Match and private rooms together).",
  ],
  ["Daily plays", "Daily Challenge plays (one per account per day)."],
  [
    "Wallet linked",
    "Accounts with a wallet linked now: of the window's new accounts (guest to wallet conversion) and of all accounts.",
  ],
  ["Active clubs", "Clubs with a current member who was active (as above) that day, on or after the day they joined."],
  ["Clubhouse posts", "Plaza messages, replies and report-hidden ones included; guests' posts count too."],
  [
    "Referrals",
    "Sign-ups through a referral link, on the day they joined; counted on the day the friend linked a wallet and finished a match. The new account decides exclusion.",
  ],
  [
    "On-chain transactions",
    "Distinct GIWA Sepolia transactions, by block time (UTC), with at least one user event on the live contracts: a Marketplace purchase (Purchased) or voucher redemption (VoucherRedeemed), a SkillCollection transfer or burn between holders (TransferSingle / TransferBatch; mints are the purchase itself), or an approval (ApprovalForAll). Admin calls (sales setup, skill creation, roles, withdrawals) never count; SkillFactory and SkillRegistry have no user functions. Reverted transactions emit no events and don't count.",
  ],
  [
    "On-chain wallets",
    "Distinct wallets behind those events: the buyer of a purchase, the player a voucher mints to (anyone may submit it), the caller of a transfer or burn, the holder who set an approval. The window and all-time figures count each wallet once.",
  ],
  [
    "Purchase volume",
    "What buyers paid (Purchased.total), in testnet ETH. A wallet may send more than the price; the excess is refunded in the same transaction and not counted, so this is lower than the explorer's transaction values. Vouchers mint for off-chain credits and add nothing.",
  ],
  [
    "On-chain exclusions",
    "Every on-chain number leaves out the deployer, the treasury and each contract's owner() (read from the contracts at every scan), and the wallets on the exclusion list: wallet keys, and the wallet linked to each excluded account.",
  ],
];

export default function MetricsPage() {
  const [days, setDays] = useState<AdminMetricsDays>(7);
  const metrics = useMetrics(days);
  const exclusions = useExclusions();
  const allowed = useCan();
  const add = useAdminMutation((body: AdminExclusionAddRequest) => adminApi.addExclusions(body));
  const importRoster = useAdminMutation((body: AdminExclusionAddRequest) => adminApi.addExclusions(body));
  const remove = useAdminMutation((id: string) => adminApi.removeExclusion(id));
  const [removing, setRemoving] = useState<AdminExclusionRow | null>(null);
  const [copied, setCopied] = useState(false);

  const data = metrics.data;
  const canEdit = allowed("metrics.exclude");

  return (
    <>
      <PageHeader title="Metrics">
        <div role="group" aria-label="Window" className="flex">
          {WINDOWS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === days}
              className={`btn -ml-px ${d === days ? "btn-primary" : ""}`}
              onClick={() => setDays(d)}
            >
              {d === 1 ? "Today" : `${d} days`}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          disabled={!data}
          onClick={async () => {
            if (!data) return;
            try {
              await navigator.clipboard.writeText(metricsTsv(data));
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              // Clipboard blocked: nothing to undo.
            }
          }}
        >
          {copied ? "Copied" : "Copy table"}
        </button>
        <button type="button" className="btn" onClick={() => void metrics.refetch()} disabled={metrics.isFetching}>
          {metrics.isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </PageHeader>
      <ErrorNotice error={metrics.error} />
      {metrics.isPending ? <Loading /> : null}
      {data ? (
        <>
          <p className="mb-4 text-ink-2">
            <Mono>{data.from}</Mono> to <Mono>{data.to}</Mono> (UTC), updated <Time at={metrics.dataUpdatedAt} />.{" "}
            {formatNumber(data.excluded.accounts)} excluded accounts are left out of every number (
            <a href="#exclusions">exclusion list</a>).
          </p>

          <div className="mb-8 grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2">
            <KpiCard
              label="New players"
              value={formatNumber(data.totals.newPlayers)}
              hint={`${formatNumber(data.totals.newWalletLinked)} linked a wallet`}
            />
            <KpiCard
              label="Active players"
              value={formatNumber(data.totals.activePlayers)}
              hint="Played a match or the Daily"
            />
            <KpiCard
              label="D1 retention"
              value={formatPercent(ratio(data.retention.d1.retained, data.retention.d1.cohort))}
              hint={`${data.retention.d1.retained} of ${data.retention.d1.cohort} · sign-ups ${data.retention.d1.fromDay} to ${data.retention.d1.toDay}`}
            />
            <KpiCard
              label="D7 retention"
              value={formatPercent(ratio(data.retention.d7.retained, data.retention.d7.cohort))}
              hint={`${data.retention.d7.retained} of ${data.retention.d7.cohort} · sign-ups ${data.retention.d7.fromDay} to ${data.retention.d7.toDay}`}
            />
            <KpiCard
              label="Matches"
              value={formatNumber(data.totals.matchesVsBot + data.totals.matchesHuman)}
              hint={`VS Bot ${formatNumber(data.totals.matchesVsBot)} · Quick + private ${formatNumber(data.totals.matchesHuman)}`}
            />
            <KpiCard label="Daily plays" value={formatNumber(data.totals.dailyPlays)} />
            <KpiCard
              label="Wallet linked, new"
              value={formatPercent(ratio(data.totals.newWalletLinked, data.totals.newPlayers))}
              hint={`${formatNumber(data.totals.newWalletLinked)} of ${formatNumber(data.totals.newPlayers)} new accounts`}
            />
            <KpiCard
              label="Wallet linked, all time"
              value={formatPercent(ratio(data.overall.walletLinked, data.overall.accounts))}
              hint={`${formatNumber(data.overall.walletLinked)} of ${formatNumber(data.overall.accounts)} accounts`}
            />
            <KpiCard
              label="Active clubs"
              value={formatNumber(data.totals.activeClubs)}
              hint="A member played in the window"
            />
            <KpiCard
              label="Clubhouse posts"
              value={formatNumber(data.totals.plazaPosts)}
              hint={`${formatNumber(data.totals.plazaReplies)} of them replies`}
            />
            <KpiCard
              label="Referral sign-ups"
              value={formatNumber(data.totals.referralsJoined)}
              hint={`${formatNumber(data.totals.referralsQualified)} counted · all time ${formatNumber(data.overall.referralsJoined)} / ${formatNumber(data.overall.referralsQualified)}`}
            />
            <KpiCard
              label="Excluded accounts"
              value={formatNumber(data.excluded.accounts)}
              hint={`${formatNumber(data.excluded.entries)} keys on the list`}
              href="#exclusions"
            />
          </div>

          <Section title="By day">
            <MetricsTable data={data} />
          </Section>

          {data.onchain ? (
            <Section title="On-chain · GIWA Sepolia">
              <OnchainSection onchain={data.onchain} />
            </Section>
          ) : null}
        </>
      ) : null}

      <Section title="Not tracked yet">
        <ul className="list-disc space-y-1 pl-5 text-ink-2">
          <li>
            <span className="font-semibold text-ink">Quick Match vs private rooms.</span> Match records don&apos;t store
            which kind of room a match was played in, so both are in &quot;Quick + private&quot;.
          </li>
          <li>
            <span className="font-semibold text-ink">Daily challenge link visits</span> (
            <span className="font-mono">?vs=</span> links). The web app reads the link in the browser; nothing reaches
            the server, so visits aren&apos;t counted anywhere yet.
          </li>
          <li>
            <span className="font-semibold text-ink">Earlier contract deployments.</span> The on-chain numbers cover the
            live contracts (v2, deployed 2026-10-05). Purchases on the test deployments before that are not counted.
          </li>
        </ul>
      </Section>

      <Section title="Definitions">
        <dl className="grid max-w-4xl gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          {DEFINITIONS.map(([term, definition]) => (
            <div key={term} className="contents">
              <dt className="font-semibold">{term}</dt>
              <dd className="text-ink-2">{definition}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <div id="exclusions" className="scroll-mt-20">
        <Section title="Exclusion list">
          <p className="mb-3 max-w-3xl text-ink-2">
            Accounts left out of every number above: the seeded roster (BIN-10) and the team&apos;s own wallets. A
            wallet key matches the account that wallet is linked to; an account id matches that account even as a guest.
            On-chain, a wallet key leaves out that wallet, and an account id the wallet linked to that account.
          </p>
          <ErrorNotice error={exclusions.error} />
          {exclusions.isPending ? <Loading /> : null}
          {exclusions.data && exclusions.data.exclusions.length === 0 ? <Empty>Nothing is excluded yet.</Empty> : null}
          {exclusions.data && exclusions.data.exclusions.length > 0 ? (
            <ExclusionsTable exclusions={exclusions.data.exclusions} onRemove={canEdit ? setRemoving : undefined} />
          ) : null}
          {canEdit ? (
            <div className="mt-4 space-y-6">
              <AddExclusionForm pending={add.isPending} error={add.error} onAdd={(body) => add.mutateAsync(body)} />
              <div>
                <h3 className="mb-2 font-semibold">Import a seeded roster</h3>
                <ImportRosterForm
                  pending={importRoster.isPending}
                  error={importRoster.error}
                  onImport={(body) => importRoster.mutateAsync(body)}
                />
              </div>
            </div>
          ) : (
            <p className="mt-2 text-ink-2">Only admins and owners edit the exclusion list.</p>
          )}
        </Section>
      </div>

      <ConfirmDialog
        open={removing !== null}
        title="Count this account again?"
        confirmLabel="Remove from the list"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => {
          setRemoving(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (removing) remove.mutate(removing.id, { onSuccess: () => setRemoving(null) });
        }}
      >
        {removing ? (
          <p>
            <Mono>{removing.wallet ?? removing.accountId}</Mono> ({removing.label}) goes back into every metric.
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
