import type { AdminAdminRow } from "@thebingofi/protocol";

import { Badge, Mono, TableWrap, Time, Wallet } from "@/components/ui";

interface AdminsTableProps {
  readonly admins: readonly AdminAdminRow[];
  /** Omit to hide the remove column. Env owners never get a remove button. */
  readonly onRemove?: (admin: AdminAdminRow) => void;
}

export function AdminsTable({ admins, onRemove }: AdminsTableProps) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Wallet</th>
            <th scope="col">Role</th>
            <th scope="col">Source</th>
            <th scope="col">Added by</th>
            <th scope="col">Added</th>
            {onRemove ? <th scope="col">Actions</th> : null}
          </tr>
        </thead>
        <tbody>
          {admins.map((a) => (
            <tr key={a.wallet}>
              <td>
                <Mono>{a.wallet}</Mono>
              </td>
              <td>
                <Badge strong={a.role === "owner"}>{a.role}</Badge>
              </td>
              <td>{a.fromEnv ? "ADMIN_WALLETS (fixed)" : "Back office"}</td>
              <td>
                <Wallet wallet={a.addedBy} />
              </td>
              <td>
                <Time at={a.createdAt} />
              </td>
              {onRemove ? (
                <td>
                  {a.fromEnv ? null : (
                    <button type="button" className="btn btn-sm" onClick={() => onRemove(a)}>
                      Remove
                    </button>
                  )}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
