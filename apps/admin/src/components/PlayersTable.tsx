import type { AdminPlayerRow } from "@thebingofi/protocol";
import Link from "next/link";

import { Badge, Mono, TableWrap, Time, Wallet } from "@/components/ui";
import { formatNumber, shortId } from "@/lib/format";
import { playerHref } from "@/lib/routes";

export function PlayersTable({ players }: { readonly players: readonly AdminPlayerRow[] }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Nickname</th>
            <th scope="col">ID</th>
            <th scope="col">Wallet</th>
            <th scope="col">Created</th>
            <th scope="col">Last seen</th>
            <th scope="col" className="num">
              Matches
            </th>
            <th scope="col" className="num">
              Wins
            </th>
            <th scope="col" className="num">
              Season BP
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p.id}>
              <td>
                <Link href={playerHref(p.id)}>{p.nickname ?? "(no nickname)"}</Link>
              </td>
              <td>
                <Mono title={p.id}>{shortId(p.id)}</Mono>
              </td>
              <td>
                <Wallet wallet={p.wallet} />
              </td>
              <td>
                <Time at={p.createdAt} />
              </td>
              <td>
                <Time at={p.lastSeenAt} />
              </td>
              <td className="num">{formatNumber(p.matchesPlayed)}</td>
              <td className="num">{formatNumber(p.wins)}</td>
              <td className="num">{formatNumber(p.seasonBalance)}</td>
              <td>{p.banned ? <Badge strong>Banned</Badge> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
