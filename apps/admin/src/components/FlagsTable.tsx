import type { AdminFlagResolveRequest, AdminFlagRow } from "@thebingofi/protocol";
import Link from "next/link";

import { Badge, Mono, TableWrap, Time, Wallet } from "@/components/ui";
import { formatDetail, shortId } from "@/lib/format";
import { playerHref } from "@/lib/routes";

interface FlagsTableProps {
  readonly flags: readonly AdminFlagRow[];
  /** Omit to render the table read only. */
  readonly onResolve?: (id: string, status: AdminFlagResolveRequest["status"]) => void;
  /** The flag whose resolution is in flight. */
  readonly pendingId?: string | null;
}

export function FlagsTable({ flags, onResolve, pendingId = null }: FlagsTableProps) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Raised</th>
            <th scope="col">Player</th>
            <th scope="col">Kind</th>
            <th scope="col">Detail</th>
            <th scope="col">Status</th>
            <th scope="col">Resolved</th>
            {onResolve ? <th scope="col">Actions</th> : null}
          </tr>
        </thead>
        <tbody>
          {flags.map((f) => (
            <tr key={f.id}>
              <td>
                <Time at={f.createdAt} />
              </td>
              <td>
                <Link href={playerHref(f.accountId)}>{f.nickname ?? shortId(f.accountId)}</Link>
              </td>
              <td>
                <Mono>{f.kind}</Mono>
              </td>
              <td className="max-w-[28rem] break-all">
                <Mono>{formatDetail(f.detail)}</Mono>
              </td>
              <td>{f.status === "open" ? <Badge strong>open</Badge> : <Badge>{f.status}</Badge>}</td>
              <td>
                {f.resolvedAt ? (
                  <span className="flex flex-wrap gap-1">
                    <Time at={f.resolvedAt} /> <Wallet wallet={f.resolvedBy} />
                  </span>
                ) : (
                  "—"
                )}
              </td>
              {onResolve ? (
                <td>
                  {f.status === "open" ? (
                    <span className="flex gap-1">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={pendingId !== null}
                        onClick={() => onResolve(f.id, "dismissed")}
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={pendingId !== null}
                        onClick={() => onResolve(f.id, "actioned")}
                      >
                        Mark actioned
                      </button>
                    </span>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
