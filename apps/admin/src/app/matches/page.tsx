"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { MatchesTable } from "@/components/MatchesTable";
import { SearchForm } from "@/components/SearchForm";
import { Empty, ErrorNotice, LoadMore, Loading, PageHeader } from "@/components/ui";
import { useMatches } from "@/hooks/queries";
import { matchesHref, playerHref } from "@/lib/routes";

export default function MatchesPage() {
  return (
    <>
      <PageHeader title="Matches" />
      <Suspense fallback={<Loading />}>
        <Matches />
      </Suspense>
    </>
  );
}

function Matches() {
  const router = useRouter();
  const account = useSearchParams().get("account") ?? "";
  const list = useMatches(account);
  const matches = list.data?.pages.flatMap((page) => page.matches) ?? [];

  return (
    <>
      <SearchForm
        key={account}
        label="Filter by account id"
        placeholder="550e8400-…"
        initial={account}
        onSubmit={(value) => router.replace(matchesHref(value))}
      />
      {account ? (
        <p className="mb-2">
          Showing matches of <Link href={playerHref(account)}>{account}</Link>
        </p>
      ) : null}
      <ErrorNotice error={list.error} />
      {list.isPending ? <Loading /> : null}
      {list.isSuccess && matches.length === 0 ? <Empty>No matches.</Empty> : null}
      {matches.length > 0 ? <MatchesTable matches={matches} /> : null}
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      />
    </>
  );
}
