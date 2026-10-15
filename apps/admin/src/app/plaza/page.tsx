"use client";

import type { AdminPlazaRow } from "@thebingofi/protocol";
import { useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PlazaTable } from "@/components/PlazaTable";
import { Empty, ErrorNotice, LoadMore, Loading, PageHeader } from "@/components/ui";
import { useAdminMutation, usePlaza } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";

export default function PlazaPage() {
  const list = usePlaza();
  const allowed = useCan();
  const [target, setTarget] = useState<AdminPlazaRow | null>(null);
  const [unhideTarget, setUnhideTarget] = useState<AdminPlazaRow | null>(null);
  const remove = useAdminMutation((id: string) => adminApi.deletePlazaMessage(id));
  const unhide = useAdminMutation((id: string) => adminApi.unhidePlazaMessage(id));
  const messages = list.data?.pages.flatMap((page) => page.messages) ?? [];
  const canModerate = allowed("plaza.delete");

  return (
    <>
      <PageHeader title="Plaza">
        <span className="text-ink-2">Newest first, hidden posts included</span>
      </PageHeader>
      <p className="mb-4 max-w-3xl text-ink-2">
        &quot;Posted as&quot; is the name typed with the message; &quot;Account&quot; is the player who sent it. Act on
        the account.
      </p>
      <ErrorNotice error={list.error} />
      {list.isPending ? <Loading /> : null}
      {list.isSuccess && messages.length === 0 ? <Empty>No messages.</Empty> : null}
      {messages.length > 0 ? (
        <PlazaTable
          messages={messages}
          onDelete={canModerate ? setTarget : undefined}
          onUnhide={canModerate ? setUnhideTarget : undefined}
        />
      ) : null}
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />

      <ConfirmDialog
        open={target !== null}
        title="Delete this message?"
        confirmLabel="Delete message"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => {
          setTarget(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (target) remove.mutate(target.id, { onSuccess: () => setTarget(null) });
        }}
      >
        {target ? (
          <>
            <p>
              <span className="font-semibold">{target.nickname}</span>: {target.text || "(no text)"}
            </p>
            <p className="text-ink-2">
              It disappears from the Clubhouse for everyone, open screens included. This cannot be undone.
            </p>
          </>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={unhideTarget !== null}
        title="Show this message again?"
        confirmLabel="Unhide message"
        pending={unhide.isPending}
        error={unhide.error}
        onCancel={() => {
          setUnhideTarget(null);
          unhide.reset();
        }}
        onConfirm={() => {
          if (unhideTarget) unhide.mutate(unhideTarget.id, { onSuccess: () => setUnhideTarget(null) });
        }}
      >
        {unhideTarget ? (
          <>
            <p>
              <span className="font-semibold">{unhideTarget.nickname}</span>: {unhideTarget.text || "(no text)"}
            </p>
            <p className="text-ink-2">
              Its reports are cleared and it is back in the Clubhouse for players who load it again.
            </p>
          </>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
