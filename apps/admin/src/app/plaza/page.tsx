"use client";

import type { PlazaMessage } from "@thebingofi/protocol";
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
  const [target, setTarget] = useState<PlazaMessage | null>(null);
  const remove = useAdminMutation((id: string) => adminApi.deletePlazaMessage(id));
  const messages = list.data?.pages.flatMap((page) => page.messages) ?? [];

  return (
    <>
      <PageHeader title="Plaza">
        <span className="text-neutral-600">Newest first</span>
      </PageHeader>
      <ErrorNotice error={list.error} />
      {list.isPending ? <Loading /> : null}
      {list.isSuccess && messages.length === 0 ? <Empty>No messages.</Empty> : null}
      {messages.length > 0 ? (
        <PlazaTable messages={messages} onDelete={allowed("plaza.delete") ? setTarget : undefined} />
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
            <p className="text-neutral-600">It disappears from the Clubhouse for everyone. This cannot be undone.</p>
          </>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
