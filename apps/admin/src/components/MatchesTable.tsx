import type { AdminMatchRow } from "@thebingofi/protocol";
import Link from "next/link";

import { Badge, Mono, TableWrap, Time } from "@/components/ui";
import { formatDuration, shortId } from "@/lib/format";
import { playerHref } from "@/lib/routes";

export function MatchesTable({ matches }: { readonly matches: readonly AdminMatchRow[] }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Ended</th>
            <th scope="col">Room</th>
            <th scope="col">Mode</th>
            <th scope="col">Opponent</th>
            <th scope="col" className="num">
              Calls
            </th>
            <th scope="col">End</th>
            <th scope="col" className="num">
              Duration
            </th>
            <th scope="col">Participants</th>
          </tr>
        </thead>
        <tbody>
          {matches.map((m) => (
            <tr key={m.id}>
              <td>
                <Time at={m.endedAt} />
              </td>
              <td>
                <Mono title={`Match ${m.id}`}>{m.roomCode}</Mono>
              </td>
              <td>{m.mode}</td>
              <td>{m.botLevel === null ? "Humans" : `Bot L${m.botLevel}`}</td>
              <td className="num">{m.calls}</td>
              <td>{m.endReason}</td>
              <td className="num">{formatDuration(m.durationMs)}</td>
              <td>
                <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
                  {m.participants.map((p) => (
                    <li key={p.accountId} className="flex items-center gap-1">
                      <Link href={playerHref(p.accountId)}>{p.nickname ?? shortId(p.accountId)}</Link>
                      {p.won ? <Badge strong>Won</Badge> : null}
                      {p.forfeited ? <Badge>Forfeit</Badge> : null}
                    </li>
                  ))}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
