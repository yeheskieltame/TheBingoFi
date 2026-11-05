"use client";

import type { AdminFlagResolveRequest } from "@thebingofi/protocol";
import Link from "next/link";
import { useParams } from "next/navigation";

import { FlagsTable } from "@/components/FlagsTable";
import { LedgerTable } from "@/components/LedgerTable";
import { MatchesTable } from "@/components/MatchesTable";
import { BanControl, PointsControl, RenameControl } from "@/components/PlayerControls";
import { Badge, Empty, ErrorNotice, Facts, Loading, Mono, PageHeader, Section, Time } from "@/components/ui";
import { useAdminMutation, usePlayer } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";
import { formatDateTime, formatNumber } from "@/lib/format";
import { matchesHref } from "@/lib/routes";

export default function PlayerPage() {
  const { id } = useParams<{ id: string }>();
  const detail = usePlayer(id);
  const allowed = useCan();

  const ban = useAdminMutation((reason: string) => adminApi.banPlayer(id, reason));
  const unban = useAdminMutation(() => adminApi.unbanPlayer(id));
  const points = useAdminMutation((body: { delta: number; reason: string }) => adminApi.adjustPoints(id, body));
  const rename = useAdminMutation((nickname: string | null) => adminApi.renamePlayer(id, nickname));
  const resolve = useAdminMutation((v: { id: string; status: AdminFlagResolveRequest["status"] }) =>
    adminApi.resolveFlag(v.id, v.status),
  );

  const back = (
    <Link href="/players" className="text-neutral-700">
      All players
    </Link>
  );

  if (detail.isPending) {
    return (
      <>
        <PageHeader title="Player">{back}</PageHeader>
        <Loading />
      </>
    );
  }
  if (detail.isError) {
    return (
      <>
        <PageHeader title="Player">{back}</PageHeader>
        <ErrorNotice error={detail.error} />
      </>
    );
  }

  const { player, progression, ledger, matches, flags } = detail.data;
  const name = player.nickname ?? "(no nickname)";
  const canBan = allowed("player.ban");
  const canPoints = allowed("player.points");
  const canRename = allowed("player.rename");

  return (
    <>
      <PageHeader title={name}>
        {player.banned ? <Badge strong>Banned</Badge> : null}
        {back}
      </PageHeader>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Section title="Profile">
          <Facts
            items={[
              ["Account", <Mono key="id">{player.id}</Mono>],
              ["Wallet", <Mono key="w">{player.wallet ?? "Not linked (guest)"}</Mono>],
              ["Created", formatDateTime(player.createdAt)],
              ["Last seen", <Time key="seen" at={player.lastSeenAt} />],
              ["Matches", `${formatNumber(player.matchesPlayed)} played, ${formatNumber(player.wins)} won`],
              ["Season BP", formatNumber(player.seasonBalance)],
              ["Name", player.nicknamePinned ? "Pinned by the back office" : "The player's own"],
              ["Ban", player.banned ? (player.banReason ?? "Banned") : "—"],
            ]}
          />
        </Section>
        <Section title="Progression">
          <Facts
            items={[
              ["Level", formatNumber(progression.level)],
              [
                "XP",
                `${formatNumber(progression.xp)} (${formatNumber(progression.xpIntoLevel)} / ${formatNumber(progression.xpForNextLevel)} into level)`,
              ],
              ["Season points", formatNumber(progression.seasonPoints)],
              ["Wins / played", `${formatNumber(progression.wins)} / ${formatNumber(progression.matchesPlayed)}`],
            ]}
          />
        </Section>
        {canBan || canPoints || canRename ? (
          <Section title="Actions">
            <div className="space-y-5">
              {canBan ? (
                <BanControl
                  name={name}
                  banned={player.banned}
                  banReason={player.banReason}
                  pending={ban.isPending || unban.isPending}
                  error={ban.error ?? unban.error}
                  onBan={(reason) => ban.mutateAsync(reason)}
                  onUnban={() => unban.mutateAsync(undefined)}
                  onReset={() => {
                    ban.reset();
                    unban.reset();
                  }}
                />
              ) : null}
              {canPoints ? (
                <PointsControl
                  name={name}
                  balance={player.seasonBalance}
                  pending={points.isPending}
                  error={points.error}
                  onAdjust={(body) => points.mutateAsync(body)}
                  onReset={() => points.reset()}
                />
              ) : null}
              {canRename ? (
                <RenameControl
                  key={player.nickname ?? ""}
                  current={player.nickname}
                  pinned={player.nicknamePinned}
                  pending={rename.isPending}
                  error={rename.error}
                  onRename={(nickname) => rename.mutateAsync(nickname)}
                  onUnpin={() => rename.mutateAsync(null)}
                />
              ) : null}
            </div>
          </Section>
        ) : null}
      </div>

      <Section title="Season BP ledger">
        {ledger.length === 0 ? <Empty>No ledger rows this season.</Empty> : <LedgerTable entries={ledger} />}
      </Section>

      <Section title="Recent matches" actions={<Link href={matchesHref(player.id)}>All matches</Link>}>
        {matches.length === 0 ? <Empty>No matches yet.</Empty> : <MatchesTable matches={matches} />}
      </Section>

      <Section title="Flags">
        <ErrorNotice error={resolve.error} />
        {flags.length === 0 ? (
          <Empty>No flags.</Empty>
        ) : (
          <FlagsTable
            flags={flags}
            pendingId={resolve.isPending ? (resolve.variables?.id ?? null) : null}
            onResolve={allowed("flag.resolve") ? (flagId, status) => resolve.mutate({ id: flagId, status }) : undefined}
          />
        )}
      </Section>
    </>
  );
}
