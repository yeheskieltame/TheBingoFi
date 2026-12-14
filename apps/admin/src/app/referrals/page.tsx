"use client";

import type { AdminReferralAccount } from "@thebingofi/protocol";
import Link from "next/link";

import { KpiCard } from "@/components/KpiCard";
import { Badge, Empty, ErrorNotice, Loading, PageHeader, Section, TableWrap, Time, Wallet } from "@/components/ui";
import { useReferrals } from "@/hooks/queries";
import { playerHref } from "@/lib/routes";

function Account({ account }: { readonly account: AdminReferralAccount }) {
  return (
    <Link href={playerHref(account.id)} className="underline-offset-2 hover:underline">
      {account.nickname ?? <span className="font-mono text-ink-2">{account.id.slice(0, 8)}</span>}{" "}
      <Wallet wallet={account.wallet} />
    </Link>
  );
}

export default function ReferralsPage() {
  const referrals = useReferrals();
  const data = referrals.data;

  return (
    <>
      <PageHeader title="Referrals" />
      <p className="mb-4 max-w-3xl text-ink-2">
        Players share <span className="font-mono">app.thebingofi.xyz/?ref=CODE</span>. A referral counts once the friend
        is established (a day old, 3 matches against established players or Bot Lv5+) and finishes a match; that fires
        the <span className="font-mono">friend_referred</span> quest event, so the reward is whatever the Quests page
        sets.
      </p>
      <ErrorNotice error={referrals.error} />
      {referrals.isPending ? <Loading /> : null}
      {data ? (
        <>
          <div className="mb-6 grid max-w-xl grid-cols-2 gap-3">
            <KpiCard label="Joined via a link" value={String(data.totals.joined)} />
            <KpiCard label="Counted" value={String(data.totals.qualified)} />
          </div>

          <Section title="Top referrers">
            {data.top.length === 0 ? (
              <Empty>No referrals yet.</Empty>
            ) : (
              <TableWrap>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Code</th>
                      <th className="num">Joined</th>
                      <th className="num">Counted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.top.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Account account={row} />
                        </td>
                        <td className="font-mono">{row.code}</td>
                        <td className="num">{row.joined}</td>
                        <td className="num">{row.qualified}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Section>

          <Section title="Latest referrals">
            {data.recent.length === 0 ? (
              <Empty>No referrals yet.</Empty>
            ) : (
              <TableWrap>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Friend</th>
                      <th>Brought by</th>
                      <th>Joined</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((row) => (
                      <tr key={row.referred.id}>
                        <td>
                          <Account account={row.referred} />
                        </td>
                        <td>
                          <Account account={row.referrer} />
                        </td>
                        <td>
                          <Time at={row.createdAt} />
                        </td>
                        <td>{row.qualifiedAt ? <Badge strong>Counted</Badge> : <Badge>Waiting</Badge>}</td>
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
