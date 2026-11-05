"use client";

import type { AdminQuestRow, AdminQuestSaveRequest } from "@thebingofi/protocol";
import { useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EVENT_LABELS, QuestEditor } from "@/components/QuestEditor";
import { Badge, ErrorNotice, Loading, PageHeader, Section, TableWrap } from "@/components/ui";
import { useAdminMutation, useQuests } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";

export default function QuestsPage() {
  const allowed = useCan();
  const quests = useQuests();
  const save = useAdminMutation((body: AdminQuestSaveRequest) => adminApi.saveQuest(body));
  /** undefined: no editor open; null: a new quest. */
  const [editing, setEditing] = useState<AdminQuestRow | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<AdminQuestRow | null>(null);
  const remove = useAdminMutation((id: string) => adminApi.deleteQuest(id));
  const canEdit = allowed("quest.edit");
  const rows = quests.data?.quests ?? [];
  const nextSort = rows.reduce((max, row) => Math.max(max, row.sort + 1), 0);

  const close = () => {
    setEditing(undefined);
    save.reset();
  };

  return (
    <>
      <PageHeader title="Quests">
        {canEdit && editing === undefined ? (
          <button type="button" className="btn btn-primary" onClick={() => setEditing(null)}>
            New quest
          </button>
        ) : null}
      </PageHeader>
      <p className="mb-4 max-w-3xl text-ink-2">
        Daily, weekly and season tasks players see on the Quests page. Changes go live on save; progress already earned
        this period is kept. BP rewards still respect the daily BP cap in Settings.
      </p>

      {editing !== undefined ? (
        <div className="mb-6">
          <QuestEditor
            key={editing?.quest.id ?? "new"}
            row={editing}
            nextSort={nextSort}
            pending={save.isPending}
            error={save.error}
            onSave={(body) => save.mutateAsync(body).then(close)}
            onCancel={close}
          />
        </div>
      ) : null}

      <Section title={`Catalog (${rows.filter((r) => r.active).length} live / ${rows.length})`}>
        <ErrorNotice error={quests.error} />
        {quests.isPending ? <Loading /> : null}
        <TableWrap>
          <table className="tbl">
            <thead>
              <tr>
                <th>Quest</th>
                <th>Counts</th>
                <th>Resets</th>
                <th className="num">Target</th>
                <th className="num">XP</th>
                <th className="num">BP</th>
                <th>Status</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.quest.id} className={row.active ? "" : "opacity-50"}>
                  <td>
                    <div className="font-medium">{row.quest.title.en}</div>
                    <div className="text-ink-2" lang="ko">
                      {row.quest.title.ko}
                    </div>
                    <div className="font-mono text-[11px] text-neutral-400">{row.quest.id}</div>
                  </td>
                  <td>
                    {EVENT_LABELS[row.quest.eventType]}
                    {row.quest.filter?.effectType ? ` · ${row.quest.filter.effectType}` : ""}
                    {row.quest.filter?.minBotLevel ? ` · bot Lv${row.quest.filter.minBotLevel}+` : ""}
                    {row.quest.filter?.anyLineIndexIn ? ` · lines ${row.quest.filter.anyLineIndexIn.join(",")}` : ""}
                  </td>
                  <td>
                    <Badge>{row.quest.window}</Badge>
                  </td>
                  <td className="num">{row.quest.target}</td>
                  <td className="num">{row.quest.reward.xp}</td>
                  <td className="num">{row.quest.reward.seasonPoints}</td>
                  <td>{row.active ? <Badge strong>Live</Badge> : <Badge>Off</Badge>}</td>
                  {canEdit ? (
                    <td className="whitespace-nowrap">
                      <button type="button" className="btn" onClick={() => setEditing(row)}>
                        Edit
                      </button>{" "}
                      <button
                        type="button"
                        className="btn"
                        disabled={save.isPending}
                        onClick={() => save.mutate({ quest: row.quest, active: !row.active, sort: row.sort })}
                      >
                        {row.active ? "Turn off" : "Turn on"}
                      </button>{" "}
                      <button type="button" className="btn" onClick={() => setDeleting(row)}>
                        Delete
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Section>

      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? `Delete ${deleting.quest.id}?` : "Delete quest"}
        confirmLabel="Delete quest"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.quest.id, { onSuccess: () => setDeleting(null) });
        }}
      >
        <p className="text-ink-2">
          It leaves the game and this catalog. Progress players already made stays on record, so a quest re-created with
          the same ID can&apos;t pay out twice this period. To hide it for now, turn it off instead.
        </p>
      </ConfirmDialog>
    </>
  );
}
