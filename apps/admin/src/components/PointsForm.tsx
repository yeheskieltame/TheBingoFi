"use client";

import type { AdminSettingsResponse, PointsConfig } from "@thebingofi/protocol";
import { useId, useState } from "react";

import { ErrorNotice, Field } from "@/components/ui";

type ScalarKey = Exclude<keyof PointsConfig, "winVsBot">;

const GROUPS: readonly {
  readonly title: string;
  readonly fields: readonly { readonly key: ScalarKey; readonly label: string; readonly hint: string }[];
}[] = [
  {
    title: "Match rewards",
    fields: [
      { key: "matchPlayed", label: "Finish a match", hint: "BP for every eligible finished match" },
      { key: "winVsHuman", label: "Win vs players", hint: "BP for beating humans" },
      { key: "minCalls", label: "Min calls", hint: "Shorter matches earn no match BP" },
    ],
  },
  {
    title: "Daily challenge",
    fields: [
      { key: "dailyChallengeDivisor", label: "Score divisor", hint: "BP = score ÷ this (best score is 1000)" },
      { key: "dailyChallengeMax", label: "Max BP", hint: "Upper limit per daily challenge" },
    ],
  },
  {
    title: "Caps",
    fields: [
      { key: "dailyCap", label: "Daily BP cap", hint: "Per player per UTC day, all sources" },
      { key: "botDailyCap", label: "Bot BP cap", hint: "Per day from bot matches" },
      { key: "repeatPairLimit", label: "Same-pair limit", hint: "Human matches per pair per 24h that still pay" },
    ],
  },
  {
    title: "Review flags (per 24h)",
    fields: [
      { key: "flagBotWins", label: "Bot wins", hint: "Flag an account above this" },
      { key: "flagForfeits", label: "Forfeits", hint: "Flag an account above this" },
      { key: "flagPairMatches", label: "Same-pair matches", hint: "Flag a pair above this" },
    ],
  },
];

interface PointsFormProps {
  readonly settings: AdminSettingsResponse;
  readonly canEdit: boolean;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onSave: (config: PointsConfig) => Promise<unknown>;
}

export function PointsForm({ settings, canEdit, pending, error, onSave }: PointsFormProps) {
  const id = useId();
  const [values, setValues] = useState(
    () =>
      Object.fromEntries(
        Object.entries(settings.points).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]),
      ) as Record<keyof PointsConfig, string>,
  );
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const overridden = new Set<string>(settings.pointsOverridden);

  const field = (key: keyof PointsConfig, label: string, hint: string) => (
    <Field
      key={key}
      label={`${label}${overridden.has(key) ? " •" : ""}`}
      htmlFor={`${id}-${key}`}
      hint={`${hint} · default ${String(settings.pointsDefaults[key])}`}
    >
      <input
        id={`${id}-${key}`}
        className="input"
        inputMode="numeric"
        disabled={!canEdit}
        value={values[key]}
        onChange={(e) => {
          setSaved(false);
          setValues((prev) => ({ ...prev, [key]: e.target.value }));
        }}
      />
    </Field>
  );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const config: Record<string, unknown> = {};
        for (const [key, raw] of Object.entries(values)) {
          const parts = key === "winVsBot" ? raw.split(",").map((p) => p.trim()) : [raw.trim()];
          const nums = parts.map(Number);
          if (nums.some((n) => !Number.isInteger(n) || n < 0)) return setInvalid(`${key}: whole numbers only`);
          config[key] = key === "winVsBot" ? nums : nums[0];
        }
        if ((config.winVsBot as number[]).length !== 10) return setInvalid("Win vs bot needs 10 values (Lv1-Lv10)");
        setInvalid(null);
        onSave(config as unknown as PointsConfig)
          .then(() => setSaved(true))
          .catch(() => undefined);
      }}
    >
      {GROUPS.map((group) => (
        <fieldset key={group.title}>
          <legend className="label mb-2">{group.title}</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {group.fields.map((f) => field(f.key, f.label, f.hint))}
            {group.title === "Match rewards"
              ? field("winVsBot", "Win vs bot (Lv1 … Lv10)", "Comma separated, 10 values")
              : null}
          </div>
        </fieldset>
      ))}
      <p className="text-[11px] text-neutral-500">• changed from the default. Changes apply to the next award.</p>
      {invalid ? <p className="text-red-700">{invalid}</p> : null}
      <ErrorNotice error={error} />
      {canEdit ? (
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : saved ? "Saved" : "Save BP values"}
        </button>
      ) : (
        <p className="text-neutral-600">Only owners change BP values.</p>
      )}
    </form>
  );
}
