import type { PointsLedgerEntryView } from "@thebingofi/protocol";

import { Mono, TableWrap, Time } from "@/components/ui";
import { formatSigned } from "@/lib/format";

export function LedgerTable({ entries }: { readonly entries: readonly PointsLedgerEntryView[] }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col" className="num">
              Delta
            </th>
            <th scope="col">Kind</th>
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>
                <Time at={e.createdAt} />
              </td>
              <td className="num font-semibold">{formatSigned(e.delta)}</td>
              <td>
                <Mono>{e.kind}</Mono>
              </td>
              <td>{e.reason ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
