import type { PlazaMessage } from "@thebingofi/protocol";

import { Badge, Mono, TableWrap, Time } from "@/components/ui";

interface PlazaTableProps {
  readonly messages: readonly PlazaMessage[];
  /** Omit to hide the delete column. */
  readonly onDelete?: (message: PlazaMessage) => void;
}

export function PlazaTable({ messages, onDelete }: PlazaTableProps) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Posted</th>
            <th scope="col">Nickname</th>
            <th scope="col">Message</th>
            <th scope="col">Extra</th>
            {onDelete ? <th scope="col">Actions</th> : null}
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
                <td className="max-w-[40rem] break-words whitespace-pre-wrap">{m.text || "—"}</td>
                <td>
                  <span className="flex flex-wrap gap-1">
                    {m.replyTo ? <Badge>Reply</Badge> : null}
                    {attachment ? <Badge>{attachment}</Badge> : null}
                    <Mono title="Message id">{m.id}</Mono>
                  </span>
                </td>
                {onDelete ? (
                  <td>
                    <button type="button" className="btn btn-sm" onClick={() => onDelete(m)}>
                      Delete
                    </button>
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
