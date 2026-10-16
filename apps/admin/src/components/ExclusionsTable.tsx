import type { AdminExclusionRow } from "@thebingofi/protocol";
import Link from "next/link";

import { Badge, Mono, TableWrap, Time, Wallet } from "@/components/ui";
import { shortId } from "@/lib/format";
import { playerHref } from "@/lib/routes";

interface ExclusionsTableProps {
  readonly exclusions: readonly AdminExclusionRow[];
  /** Omit to hide the remove column. */
  readonly onRemove?: (exclusion: AdminExclusionRow) => void;
}

export function ExclusionsTable({ exclusions, onRemove }: ExclusionsTableProps) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Key</th>
            <th scope="col">Label</th>
            <th scope="col">Matches</th>
            <th scope="col">Added by</th>
            <th scope="col">Added</th>
            {onRemove ? <th scope="col">Actions</th> : null}
          </tr>
        </thead>
        <tbody>
          {exclusions.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap">
                <Badge>{e.wallet ? "wallet" : "account"}</Badge> <Mono>{e.wallet ?? e.accountId}</Mono>
              </td>
              <td className="min-w-48">{e.label}</td>
              <td>
                {e.account ? (
                  <Link href={playerHref(e.account.id)}>{e.account.nickname ?? shortId(e.account.id)}</Link>
                ) : (
                  <span className="text-ink-2">No account yet</span>
                )}
              </td>
              <td>
                <Wallet wallet={e.addedBy} />
              </td>
              <td>
                <Time at={e.createdAt} />
              </td>
              {onRemove ? (
                <td>
                  <button type="button" className="btn btn-sm" onClick={() => onRemove(e)}>
                    Remove
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
