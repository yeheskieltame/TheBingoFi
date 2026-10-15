"use client";

import type { AdminClubRow } from "@thebingofi/protocol";
import Link from "next/link";
import { useId, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Empty, ErrorNotice, Field, Loading, Mono, PageHeader, TableWrap, Time } from "@/components/ui";
import { useAdminMutation, useClubs } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";
import { playerHref } from "@/lib/routes";
import { MAX_CLUB_NAME_LENGTH, MAX_CLUB_TAG_LENGTH, requiredText } from "@/lib/validate";

export default function ClubsPage() {
  const formId = useId();
  const clubs = useClubs();
  const allowed = useCan();
  const canModerate = allowed("club.moderate");
  const [renaming, setRenaming] = useState<AdminClubRow | null>(null);
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [closing, setClosing] = useState<AdminClubRow | null>(null);
  const rename = useAdminMutation((vars: { id: string; name: string; tag: string }) =>
    adminApi.renameClub(vars.id, { name: vars.name, tag: vars.tag }),
  );
  const remove = useAdminMutation((id: string) => adminApi.deleteClub(id));
  const list = clubs.data?.clubs ?? [];

  const startRename = (club: AdminClubRow) => {
    setRenaming(club);
    setName(club.name);
    setTag(club.tag);
    setInvalid(null);
  };

  return (
    <>
      <PageHeader title="Clubs">
        <span className="text-ink-2">Newest first</span>
      </PageHeader>
      <p className="mb-4 max-w-3xl text-ink-2">
        Club names and tags are public on the club list and on feed cards. Rename an offensive club, or close it:
        closing removes every member and the club&apos;s feed cards.
      </p>
      <ErrorNotice error={clubs.error} />
      {clubs.isPending ? <Loading /> : null}
      {clubs.isSuccess && list.length === 0 ? <Empty>No clubs.</Empty> : null}
      {list.length > 0 ? (
        <TableWrap>
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Tag</th>
                <th scope="col">Name</th>
                <th scope="col" className="num">
                  Members
                </th>
                <th scope="col">Owner</th>
                <th scope="col">Founded</th>
                {canModerate ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((club) => (
                <tr key={club.id}>
                  <td>
                    <Mono>{club.tag}</Mono>
                  </td>
                  <td>{club.name}</td>
                  <td className="num">{club.members}</td>
                  <td>
                    <Link href={playerHref(club.ownerId)} className="underline-offset-2 hover:underline">
                      {club.ownerNickname ?? <Mono>{club.ownerId.slice(0, 8)}</Mono>}
                    </Link>
                  </td>
                  <td>
                    <Time at={club.createdAt} />
                  </td>
                  {canModerate ? (
                    <td>
                      <span className="flex flex-wrap gap-1">
                        <button type="button" className="btn btn-sm" onClick={() => startRename(club)}>
                          Rename
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => setClosing(club)}>
                          Close
                        </button>
                      </span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : null}

      <ConfirmDialog
        open={renaming !== null}
        title={renaming ? `Rename [${renaming.tag}] ${renaming.name}?` : "Rename club"}
        confirmLabel="Rename club"
        pending={rename.isPending}
        error={rename.error}
        onCancel={() => {
          setRenaming(null);
          rename.reset();
        }}
        onConfirm={() => {
          const parsedName = requiredText(name, "Name", MAX_CLUB_NAME_LENGTH);
          const parsedTag = requiredText(tag, "Tag", MAX_CLUB_TAG_LENGTH);
          if (!parsedName.ok) return setInvalid(parsedName.error);
          if (!parsedTag.ok) return setInvalid(parsedTag.error);
          setInvalid(null);
          if (renaming) {
            rename.mutate(
              { id: renaming.id, name: parsedName.value, tag: parsedTag.value },
              { onSuccess: () => setRenaming(null) },
            );
          }
        }}
      >
        <div className="space-y-2">
          <Field label="Name" htmlFor={`${formId}-name`} hint="3-24 letters, digits, spaces, _ or -.">
            <input
              id={`${formId}-name`}
              className="input"
              maxLength={MAX_CLUB_NAME_LENGTH}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Tag" htmlFor={`${formId}-tag`} hint="2-4 letters or digits.">
            <input
              id={`${formId}-tag`}
              className="input w-28"
              maxLength={MAX_CLUB_TAG_LENGTH}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            />
          </Field>
          {invalid ? <p className="text-red-800">{invalid}</p> : null}
          <p className="text-ink-2">The club&apos;s feed cards take the new name too.</p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={closing !== null}
        title={closing ? `Close [${closing.tag}] ${closing.name}?` : "Close club"}
        confirmLabel="Close club"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => {
          setClosing(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (closing) remove.mutate(closing.id, { onSuccess: () => setClosing(null) });
        }}
      >
        {closing ? (
          <p className="text-ink-2">
            Its {closing.members} member{closing.members === 1 ? "" : "s"} lose the club, this week&apos;s wins and its
            feed cards. This cannot be undone.
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
