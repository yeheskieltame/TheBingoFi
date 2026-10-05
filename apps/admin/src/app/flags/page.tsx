"use client";

import type { AdminFlagResolveRequest, AdminFlagStatus } from "@thebingofi/protocol";
import { useState } from "react";

import { FlagsTable } from "@/components/FlagsTable";
import { Empty, ErrorNotice, LoadMore, Loading, PageHeader } from "@/components/ui";
import { useAdminMutation, useFlags } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";

const STATUSES: readonly AdminFlagStatus[] = ["open", "dismissed", "actioned"];

export default function FlagsPage() {
  const [status, setStatus] = useState<AdminFlagStatus>("open");
  const list = useFlags(status);
  const allowed = useCan();
  const resolve = useAdminMutation((v: { id: string; status: AdminFlagResolveRequest["status"] }) =>
    adminApi.resolveFlag(v.id, v.status),
  );
  const flags = list.data?.pages.flatMap((page) => page.flags) ?? [];

  return (
    <>
      <PageHeader title="Flags" />
      <div role="group" aria-label="Status" className="mb-3 flex">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === status}
            className={`btn -ml-px capitalize ${s === status ? "btn-primary" : ""}`}
            onClick={() => {
              resolve.reset();
              setStatus(s);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <ErrorNotice error={list.error ?? resolve.error} />
      {list.isPending ? <Loading /> : null}
      {list.isSuccess && flags.length === 0 ? <Empty>No {status} flags.</Empty> : null}
      {flags.length > 0 ? (
        <FlagsTable
          flags={flags}
          pendingId={resolve.isPending ? (resolve.variables?.id ?? null) : null}
          onResolve={allowed("flag.resolve") ? (id, next) => resolve.mutate({ id, status: next }) : undefined}
        />
      ) : null}
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
    </>
  );
}
