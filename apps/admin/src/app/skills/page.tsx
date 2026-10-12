"use client";

import type { AdminSkillMetaSaveRequest } from "@thebingofi/protocol";
import { useState } from "react";
import { formatEther } from "viem";

import { ReleaseSkillForm } from "@/components/ReleaseSkillForm";
import { SkillMetaForm } from "@/components/SkillMetaForm";
import { Badge, ErrorNotice, Loading, PageHeader, Section, TableWrap } from "@/components/ui";
import { useChainCatalog } from "@/hooks/useChainCatalog";
import { useAdminMutation, useSkillMeta } from "@/hooks/queries";
import { useCan } from "@/hooks/useAdminSession";
import { adminApi } from "@/lib/adminClient";

function tier(maxSupply: bigint): string {
  if (maxSupply <= 10n) return "Super Rare";
  if (maxSupply <= 100n) return "Rare";
  if (maxSupply <= 500n) return "Uncommon";
  return "Common";
}

export default function SkillsPage() {
  const allowed = useCan();
  const catalog = useChainCatalog();
  const metas = useSkillMeta();
  const save = useAdminMutation(({ id, body }: { id: number; body: AdminSkillMetaSaveRequest }) =>
    adminApi.saveSkillMeta(id, body),
  );
  const [editing, setEditing] = useState<number | null>(null);
  const [releasing, setReleasing] = useState(false);
  const canEdit = allowed("skills.edit");
  const metaById = new Map((metas.data?.metas ?? []).map((m) => [m.skillId, m]));
  const editingSkill = catalog.data?.find((s) => s.id === editing);

  return (
    <>
      <PageHeader title="Skills">
        {canEdit && !releasing ? (
          <button type="button" className="btn btn-primary" onClick={() => setReleasing(true)}>
            Release new skill
          </button>
        ) : null}
      </PageHeader>
      <p className="mb-4 max-w-3xl text-neutral-600">
        The on-chain catalog (GIWA Sepolia), read live. A release is one SkillFactory transaction from your wallet; give
        it a name, art and story here afterwards so it doesn&apos;t look like the existing skill with the same effect.
      </p>

      {releasing ? (
        <Section
          title="Release new skill"
          actions={
            <button type="button" className="btn" onClick={() => setReleasing(false)}>
              Close
            </button>
          }
        >
          <ReleaseSkillForm
            onReleased={(id) => {
              setReleasing(false);
              setEditing(id);
            }}
          />
        </Section>
      ) : null}

      {editingSkill ? (
        <div className="mb-6">
          <SkillMetaForm
            key={editingSkill.id}
            skillId={editingSkill.id}
            effectType={editingSkill.effectType}
            current={metaById.get(editingSkill.id)}
            pending={save.isPending}
            error={save.error}
            onSave={(body) => save.mutateAsync({ id: editingSkill.id, body })}
            onClose={() => {
              setEditing(null);
              save.reset();
            }}
          />
        </div>
      ) : null}

      <Section title={`Catalog (${catalog.data?.length ?? "…"})`}>
        <ErrorNotice error={catalog.error ?? metas.error} />
        {catalog.isPending ? <Loading label="Reading the chain…" /> : null}
        <TableWrap>
          <table className="tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>Shown as</th>
                <th>Effect</th>
                <th>Tier</th>
                <th className="num">Minted</th>
                <th className="num">Price (ETH)</th>
                <th>Status</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {(catalog.data ?? []).map((skill) => {
                const meta = metaById.get(skill.id);
                return (
                  <tr key={skill.id}>
                    <td className="font-mono">{skill.id}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        {meta?.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- operator-supplied art from any host
                          <img src={meta.image} alt="" className="size-9 border border-black object-cover" />
                        ) : null}
                        <span className="font-medium">
                          {meta?.name ?? <span className="text-neutral-500">default</span>}
                        </span>
                      </div>
                    </td>
                    <td>
                      {skill.effectType} {skill.kind === 1 ? <Badge>Skin</Badge> : null}{" "}
                      {skill.soulbound ? <Badge>Soulbound</Badge> : null}
                    </td>
                    <td>{tier(skill.maxSupply)}</td>
                    <td className="num">
                      {skill.minted.toString()} / {skill.maxSupply.toString()}
                    </td>
                    <td className="num">{skill.price === null ? "—" : formatEther(skill.price)}</td>
                    <td>{skill.active ? <Badge strong>Active</Badge> : <Badge>Inactive</Badge>}</td>
                    {canEdit ? (
                      <td>
                        <button type="button" className="btn" onClick={() => setEditing(skill.id)}>
                          Name &amp; art
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Section>
    </>
  );
}
