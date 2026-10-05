"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { PlayersTable } from "@/components/PlayersTable";
import { SearchForm } from "@/components/SearchForm";
import { Empty, ErrorNotice, LoadMore, Loading, PageHeader } from "@/components/ui";
import { usePlayers } from "@/hooks/queries";

export default function PlayersPage() {
  return (
    <>
      <PageHeader title="Players" />
      <Suspense fallback={<Loading />}>
        <Players />
      </Suspense>
    </>
  );
}

function Players() {
  const router = useRouter();
  const q = useSearchParams().get("q") ?? "";
  const list = usePlayers(q);
  const players = list.data?.pages.flatMap((page) => page.players) ?? [];

  return (
    <>
      <SearchForm
        key={q}
        label="Search by nickname, wallet or account id"
        placeholder="alice / 0x… / 550e8400-…"
        initial={q}
        onSubmit={(value) => router.replace(value ? `/players?q=${encodeURIComponent(value)}` : "/players")}
      />
      <ErrorNotice error={list.error} />
      {list.isPending ? <Loading /> : null}
      {list.isSuccess && players.length === 0 ? <Empty>No players match.</Empty> : null}
      {players.length > 0 ? <PlayersTable players={players} /> : null}
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
    </>
  );
}
