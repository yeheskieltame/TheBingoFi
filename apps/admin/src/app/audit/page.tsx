"use client";

import { AuditTable } from "@/components/AuditTable";
import { Empty, ErrorNotice, LoadMore, Loading, PageHeader } from "@/components/ui";
import { useAudit } from "@/hooks/queries";

export default function AuditPage() {
  const list = useAudit();
  const entries = list.data?.pages.flatMap((page) => page.entries) ?? [];

  return (
    <>
      <PageHeader title="Audit log">
        <span className="text-neutral-600">Every back office write, newest first</span>
      </PageHeader>
      <ErrorNotice error={list.error} />
      {list.isPending ? <Loading /> : null}
      {list.isSuccess && entries.length === 0 ? <Empty>No entries yet.</Empty> : null}
      {entries.length > 0 ? <AuditTable entries={entries} /> : null}
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
    </>
  );
}
