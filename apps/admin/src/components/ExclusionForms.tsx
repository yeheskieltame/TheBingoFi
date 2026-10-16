"use client";

/** Metrics exclusion list forms: local input state only; the page owns the writes. */

import type { AdminExclusionAddRequest, AdminExclusionAddResponse } from "@thebingofi/protocol";
import { useId, useMemo, useState } from "react";

import { ErrorNotice, Field } from "@/components/ui";
import { exclusionLabel, parseRoster } from "@/lib/roster";
import { MAX_EXCLUSION_LABEL_LENGTH, parseExclusionKey, requiredText } from "@/lib/validate";

interface AddExclusionFormProps {
  readonly pending: boolean;
  readonly error: unknown;
  readonly onAdd: (body: AdminExclusionAddRequest) => Promise<unknown>;
}

export function AddExclusionForm({ pending, error, onAdd }: AddExclusionFormProps) {
  const id = useId();
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const parsedKey = parseExclusionKey(key);
        if (!parsedKey.ok) return setInvalid(parsedKey.error);
        const parsedLabel = requiredText(label, "Label", MAX_EXCLUSION_LABEL_LENGTH);
        if (!parsedLabel.ok) return setInvalid(parsedLabel.error);
        setInvalid(null);
        try {
          await onAdd({ entries: [{ ...parsedKey.value, label: parsedLabel.value }] });
          setKey("");
          setLabel("");
        } catch {
          // Shown through `error`.
        }
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Wallet or account id" htmlFor={`${id}-key`}>
          <input
            id={`${id}-key`}
            className="input w-[26rem] max-w-full font-mono"
            value={key}
            placeholder="0x… or a player id"
            onChange={(e) => setKey(e.target.value)}
          />
        </Field>
        <Field label="Label" htmlFor={`${id}-label`}>
          <input
            id={`${id}-label`}
            className="input w-64 max-w-full"
            value={label}
            maxLength={MAX_EXCLUSION_LABEL_LENGTH}
            placeholder="Team · test wallet"
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Adding…" : "Exclude"}
        </button>
      </div>
      {invalid ? <p className="text-red-800">{invalid}</p> : null}
      <ErrorNotice error={error} />
    </form>
  );
}

interface ImportRosterFormProps {
  readonly pending: boolean;
  readonly error: unknown;
  readonly onImport: (body: AdminExclusionAddRequest) => Promise<AdminExclusionAddResponse>;
}

/** Paste or open the seeded roster JSON; it is parsed here and only the keys and labels are sent. */
export function ImportRosterForm({ pending, error, onImport }: ImportRosterFormProps) {
  const id = useId();
  const [prefix, setPrefix] = useState("BIN-10 seed roster");
  const [text, setText] = useState("");
  const [done, setDone] = useState<AdminExclusionAddResponse | null>(null);
  const parsed = useMemo(() => (text.trim() === "" ? null : parseRoster(text, prefix)), [text, prefix]);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!parsed?.ok) return;
        try {
          setDone(await onImport({ entries: [...parsed.value.entries] }));
          setText("");
        } catch {
          // Shown through `error`.
        }
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label="Label prefix"
          htmlFor={`${id}-prefix`}
          hint={`Each key is labelled "${exclusionLabel(prefix, "name")}".`}
        >
          <input
            id={`${id}-prefix`}
            className="input w-64 max-w-full"
            value={prefix}
            maxLength={MAX_EXCLUSION_LABEL_LENGTH}
            onChange={(e) => setPrefix(e.target.value)}
          />
        </Field>
        <Field label="Roster file" htmlFor={`${id}-file`}>
          <input
            id={`${id}-file`}
            type="file"
            accept=".json,application/json"
            className="input"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) setText(await file.text());
              setDone(null);
            }}
          />
        </Field>
      </div>
      <Field
        label="Roster JSON"
        htmlFor={`${id}-json`}
        hint="An array of members with an address (or wallet), a pk and/or an accountId, and a name. A pk is only used here to work out its address; private keys and tokens never leave this browser."
      >
        <textarea
          id={`${id}-json`}
          className="input font-mono text-[12px]"
          rows={5}
          value={text}
          placeholder='[{ "name": "Hannah", "address": "0x…", "accountId": "…" }]'
          onChange={(e) => {
            setText(e.target.value);
            setDone(null);
          }}
        />
      </Field>
      {parsed ? (
        parsed.ok ? (
          <p>
            {parsed.value.members} members: {parsed.value.wallets} wallets and {parsed.value.accountIds} account ids
            {parsed.value.skipped > 0 ? `; ${parsed.value.skipped} skipped (no key)` : ""}.
          </p>
        ) : (
          <p className="text-red-800">{parsed.error}</p>
        )
      ) : null}
      {done ? (
        <p role="status">
          Added {done.added} keys{done.skipped > 0 ? `; ${done.skipped} were already on the list` : ""}.
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary" disabled={pending || !parsed?.ok}>
        {pending ? "Importing…" : parsed?.ok ? `Import ${parsed.value.entries.length} members` : "Import"}
      </button>
      <ErrorNotice error={error} />
    </form>
  );
}
