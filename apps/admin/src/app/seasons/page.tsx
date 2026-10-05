"use client";

import type { AdminSeasonCreateRequest } from "@thebingofi/protocol";

import { SeasonForm } from "@/components/SeasonForm";
import { SeasonsTable } from "@/components/SeasonsTable";
import { Empty, ErrorNotice, Loading, PageHeader, Section } from "@/components/ui";
import { useAdminMutation, useSeasons } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";

export default function SeasonsPage() {
  const seasons = useSeasons();
  const allowed = useCan();
  const create = useAdminMutation((body: AdminSeasonCreateRequest) => adminApi.createSeason(body));
  const rows = seasons.data?.seasons ?? [];

  return (
    <>
      <PageHeader title="Seasons" />
      <ErrorNotice error={seasons.error} />
      {seasons.isPending ? <Loading /> : null}
      {seasons.isSuccess && rows.length === 0 ? <Empty>No seasons.</Empty> : null}
      {rows.length > 0 ? (
        <div className="mb-6">
          <SeasonsTable seasons={rows} />
        </div>
      ) : null}
      {allowed("season.create") && seasons.isSuccess ? (
        <Section title="Start the next season">
          <SeasonForm
            key={rows.map((s) => s.id).join(",")}
            seasons={rows}
            pending={create.isPending}
            error={create.error}
            onCreate={(body) => create.mutateAsync(body)}
            onReset={() => create.reset()}
          />
        </Section>
      ) : null}
    </>
  );
}
