"use client";

import type { AdminSkillMetaRow, AdminSkillMetaSaveRequest } from "@thebingofi/protocol";
import { useId, useState } from "react";

import { ErrorNotice, Field } from "@/components/ui";

interface SkillMetaFormProps {
  readonly skillId: number;
  readonly effectType: string;
  readonly current: AdminSkillMetaRow | undefined;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onSave: (body: AdminSkillMetaSaveRequest) => Promise<unknown>;
  readonly onClose: () => void;
}

/** A token id's name, story, art and featured number as players and wallets see them (GET /metadata/:id.json). */
export function SkillMetaForm({ skillId, effectType, current, pending, error, onSave, onClose }: SkillMetaFormProps) {
  const id = useId();
  const [name, setName] = useState(current?.name ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [image, setImage] = useState(current?.image ?? "");
  const [featured, setFeatured] = useState(current?.featuredNumber ? String(current.featuredNumber) : "");
  const [invalid, setInvalid] = useState<string | null>(null);

  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const n = featured.trim() === "" ? null : Number(featured);
        if (n !== null && (!Number.isInteger(n) || n < 1 || n > 25)) return setInvalid("Featured number: 1-25");
        if (image.trim() !== "" && !image.trim().startsWith("https://")) return setInvalid("Art must be an https URL");
        setInvalid(null);
        onSave({
          name: name.trim() || null,
          description: description.trim() || null,
          image: image.trim() || null,
          featuredNumber: n,
        })
          .then(onClose)
          .catch(() => undefined);
      }}
    >
      <h3 className="text-base font-semibold">
        Skill #{skillId} presentation <span className="font-normal text-neutral-500">({effectType})</span>
      </h3>
      <p className="text-neutral-600">
        Empty fields keep the {effectType} defaults. Wallets and the market update within a minute.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Name" htmlFor={`${id}-name`}>
          <input id={`${id}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Featured board number" htmlFor={`${id}-featured`} hint="The big numeral on the art (1-25)">
          <input
            id={`${id}-featured`}
            className="input"
            inputMode="numeric"
            value={featured}
            onChange={(e) => setFeatured(e.target.value)}
          />
        </Field>
        <Field label="Card art URL" htmlFor={`${id}-image`} hint="https, square 1:1 PNG/WebP">
          <input id={`${id}-image`} className="input" value={image} onChange={(e) => setImage(e.target.value)} />
        </Field>
        <Field label="Description" htmlFor={`${id}-desc`}>
          <input
            id={`${id}-desc`}
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
      {image.trim().startsWith("https://") ? (
        // eslint-disable-next-line @next/next/no-img-element -- an operator-supplied preview from any host
        <img src={image.trim()} alt="" className="size-40 border border-black object-cover" />
      ) : null}
      {invalid ? <p className="text-red-700">{invalid}</p> : null}
      <ErrorNotice error={error} />
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save presentation"}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
