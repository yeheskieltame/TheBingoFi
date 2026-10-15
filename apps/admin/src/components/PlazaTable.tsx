import type { AdminPlazaRow } from "@thebingofi/protocol";
import Link from "next/link";

import { Badge, Mono, TableWrap, Time, Wallet } from "@/components/ui";
import { playerHref } from "@/lib/routes";

interface PlazaTableProps {
  readonly messages: readonly AdminPlazaRow[];
  /** Omit to hide the delete column. */
  readonly onDelete?: (message: AdminPlazaRow) => void;
  /** Shown on report-hidden rows when set. */
  readonly onUnhide?: (message: AdminPlazaRow) => void;
}

/** Who really wrote it: the account behind the post, which the free-text name may not match. */
function Author({ message }: { readonly message: AdminPlazaRow }) {
  if (message.accountId === null) return <span className="text-ink-2">No account</span>;
  return (
    <Link href={playerHref(message.accountId)} className="underline-offset-2 hover:underline">
      {message.accountNickname ?? <Mono>{message.accountId.slice(0, 8)}</Mono>}{" "}
      <Wallet wallet={message.accountWallet} />
    </Link>
  );
}

export function PlazaTable({ messages, onDelete, onUnhide }: PlazaTableProps) {
  const actions = onDelete !== undefined || onUnhide !== undefined;
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Posted</th>
            <th scope="col">Posted as</th>
            <th scope="col">Account</th>
            <th scope="col">Message</th>
            <th scope="col">Extra</th>
            {actions ? <th scope="col">Actions</th> : null}
          </tr>
        </thead>
        <tbody>
          {messages.map((m) => {
            const attachment = m.attachment?.kind ?? (m.skillId !== undefined ? "skill" : null);
            return (
              <tr key={m.id}>
                <td>
                  <Time at={m.at} />
                </td>
                <td>{m.nickname}</td>
                <td>
                  <Author message={m} />
                </td>
                <td className="max-w-[40rem] break-words whitespace-pre-wrap">{m.text || "—"}</td>
                <td>
                  <span className="flex flex-wrap gap-1">
                    {m.hidden ? <Badge strong>Hidden by reports</Badge> : null}
                    {m.reports > 0 ? <Badge>{`${m.reports} report${m.reports === 1 ? "" : "s"}`}</Badge> : null}
                    {m.replyTo ? <Badge>Reply</Badge> : null}
                    {attachment ? <Badge>{attachment}</Badge> : null}
                    <Mono title="Message id">{m.id}</Mono>
                  </span>
                </td>
                {actions ? (
                  <td>
                    <span className="flex flex-wrap gap-1">
                      {onUnhide && m.hidden ? (
                        <button type="button" className="btn btn-sm" onClick={() => onUnhide(m)}>
                          Unhide
                        </button>
                      ) : null}
                      {onDelete ? (
                        <button type="button" className="btn btn-sm" onClick={() => onDelete(m)}>
                          Delete
                        </button>
                      ) : null}
                    </span>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}
