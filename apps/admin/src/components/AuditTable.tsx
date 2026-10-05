import type { AdminAuditRow } from "@thebingofi/protocol";

import { Mono, TableWrap, Time, Wallet } from "@/components/ui";
import { formatDetail } from "@/lib/format";

export function AuditTable({ entries }: { readonly entries: readonly AdminAuditRow[] }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Admin</th>
            <th scope="col">Action</th>
            <th scope="col">Target</th>
            <th scope="col">Detail</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>
                <Time at={e.createdAt} />
              </td>
              <td>
                <Wallet wallet={e.adminWallet} />
              </td>
              <td>
                <Mono>{e.action}</Mono>
              </td>
              <td className="break-all">
                <Mono>{e.target ?? "—"}</Mono>
              </td>
              <td className="max-w-[36rem] break-all">
                <Mono>{formatDetail(e.detail)}</Mono>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
