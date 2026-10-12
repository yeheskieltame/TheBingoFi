"use client";

import type { AdminAdminAddRequest, AdminAdminRow, AdminAnnouncementRequest, PointsConfig } from "@thebingofi/protocol";
import { useState } from "react";

import { AdminsTable } from "@/components/AdminsTable";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PointsForm } from "@/components/PointsForm";
import { AddAdminForm, AnnouncementForm } from "@/components/SettingsForms";
import { ErrorNotice, Loading, Mono, PageHeader, Section } from "@/components/ui";
import { useAdminMutation, useAdmins, useAnnouncement, useSettings } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";

export default function SettingsPage() {
  const allowed = useCan();
  const admins = useAdmins();
  const announcement = useAnnouncement();
  const settings = useSettings();
  const setPoints = useAdminMutation((body: PointsConfig) => adminApi.setPointsSettings(body));

  const add = useAdminMutation((body: AdminAdminAddRequest) => adminApi.addAdmin(body));
  const remove = useAdminMutation((wallet: string) => adminApi.removeAdmin(wallet));
  const setAnn = useAdminMutation((body: AdminAnnouncementRequest) => adminApi.setAnnouncement(body));
  const clearAnn = useAdminMutation(() => adminApi.clearAnnouncement());
  const [removing, setRemoving] = useState<AdminAdminRow | null>(null);

  const canManage = allowed("admins.manage");
  const current = announcement.data?.announcement ?? null;

  return (
    <>
      <PageHeader title="Settings" />

      <Section title="Bingo Points & daily challenge">
        <ErrorNotice error={settings.error} />
        {settings.isPending ? <Loading /> : null}
        {settings.data ? (
          <PointsForm
            settings={settings.data}
            canEdit={allowed("settings.points")}
            pending={setPoints.isPending}
            error={setPoints.error}
            onSave={(body) => setPoints.mutateAsync(body)}
          />
        ) : null}
      </Section>

      <Section title="Admins">
        <ErrorNotice error={admins.error} />
        {admins.isPending ? <Loading /> : null}
        {admins.data ? (
          <AdminsTable admins={admins.data.admins} onRemove={canManage ? setRemoving : undefined} />
        ) : null}
        {canManage ? (
          <div className="mt-3">
            <AddAdminForm pending={add.isPending} error={add.error} onAdd={(body) => add.mutateAsync(body)} />
          </div>
        ) : (
          <p className="mt-2 text-neutral-600">Only owners manage admins.</p>
        )}
      </Section>

      <Section title="Game announcement">
        <ErrorNotice error={announcement.error} />
        {announcement.isPending ? (
          <Loading />
        ) : (
          <AnnouncementForm
            key={current?.id ?? "none"}
            current={current}
            canEdit={allowed("announcement.edit")}
            pending={setAnn.isPending || clearAnn.isPending}
            error={setAnn.error ?? clearAnn.error}
            onSet={(body) => setAnn.mutateAsync(body)}
            onClear={() => clearAnn.mutateAsync(undefined)}
            onReset={() => {
              setAnn.reset();
              clearAnn.reset();
            }}
          />
        )}
      </Section>

      <ConfirmDialog
        open={removing !== null}
        title="Remove this admin?"
        confirmLabel="Remove admin"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => {
          setRemoving(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (removing) remove.mutate(removing.wallet, { onSuccess: () => setRemoving(null) });
        }}
      >
        {removing ? (
          <p>
            <Mono>{removing.wallet}</Mono> ({removing.role}) loses back office access.
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
