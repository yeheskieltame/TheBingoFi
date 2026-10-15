"use client";

import type { AdminSeasonCreateRequest, AdminSeasonRow } from "@thebingofi/protocol";
import { useId, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Field } from "@/components/ui";
import { formatNumber } from "@/lib/format";
import { MAX_SEASON_NAME_LENGTH, parseSeasonId, requiredText, suggestNextSeasonId } from "@/lib/validate";

interface SeasonFormProps {
  readonly seasons: readonly AdminSeasonRow[];
  readonly pending: boolean;
  readonly error: unknown;
  readonly onCreate: (body: AdminSeasonCreateRequest) => Promise<unknown>;
  readonly onReset: () => void;
}

export function SeasonForm({ seasons, pending, error, onCreate, onReset }: SeasonFormProps) {
  const formId = useId();
  const ids = seasons.map((s) => s.id);
  const suggested = suggestNextSeasonId(ids);
  const [id, setId] = useState(suggested);
  const [name, setName] = useState(`Season ${suggested.replace(/^S/i, "")}`);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [review, setReview] = useState<AdminSeasonCreateRequest | null>(null);
  const running = seasons.find((s) => s.endsAt === null) ?? null;

  return (
    <>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const parsedId = parseSeasonId(id, ids);
          const parsedName = requiredText(name, "Name", MAX_SEASON_NAME_LENGTH);
          if (!parsedId.ok) return setInvalid(parsedId.error);
          if (!parsedName.ok) return setInvalid(parsedName.error);
          setInvalid(null);
          setReview({ id: parsedId.value, name: parsedName.value });
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Season id" htmlFor={`${formId}-id`}>
            <input
              id={`${formId}-id`}
              className="input w-28"
              maxLength={16}
              value={id}
              onChange={(e) => setId(e.target.value)}
            />
          </Field>
          <Field label="Name" htmlFor={`${formId}-name`}>
            <input
              id={`${formId}-name`}
              className="input w-64"
              maxLength={MAX_SEASON_NAME_LENGTH}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <button type="submit" className="btn btn-danger">
            Start next season…
          </button>
        </div>
        {invalid ? <p className="text-red-800">{invalid}</p> : null}
      </form>

      <ConfirmDialog
        open={review !== null}
        title={review ? `Start ${review.id} "${review.name}"?` : "Start season?"}
        confirmLabel="Close current and start"
        destructive
        pending={pending}
        error={error}
        onCancel={() => {
          setReview(null);
          onReset();
        }}
        onConfirm={async () => {
          if (!review) return;
          try {
            await onCreate(review);
            setReview(null);
          } catch {
            // Shown through `error`.
          }
        }}
      >
        {running ? (
          <p>
            This closes <span className="font-semibold">{running.id}</span> ({running.name}) and snapshots its balances
            ({formatNumber(running.bpIssued)} BP issued). No BP can be added to it afterwards.
          </p>
        ) : (
          <p>No season is running; this opens the first one.</p>
        )}
        <p className="font-semibold">This cannot be undone.</p>
      </ConfirmDialog>
    </>
  );
}
