import type { AdminSeasonRow } from "@thebingofi/protocol";

import { Badge, Mono, TableWrap } from "@/components/ui";
import { formatDateTime, formatNumber } from "@/lib/format";

export function SeasonsTable({ seasons }: { readonly seasons: readonly AdminSeasonRow[] }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">Name</th>
            <th scope="col">Starts</th>
            <th scope="col">Ends</th>
            <th scope="col">Snapshot</th>
            <th scope="col" className="num">
              BP issued
            </th>
          </tr>
        </thead>
        <tbody>
          {seasons.map((s) => (
            <tr key={s.id}>
              <td>
                <Mono>{s.id}</Mono>
              </td>
              <td>{s.name}</td>
              <td>{formatDateTime(s.startsAt)}</td>
              <td>{s.endsAt ? formatDateTime(s.endsAt) : <Badge strong>Running</Badge>}</td>
              <td>{formatDateTime(s.snapshotAt)}</td>
              <td className="num">{formatNumber(s.bpIssued)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
