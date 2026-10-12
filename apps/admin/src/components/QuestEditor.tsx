"use client";

import {
  GAME_EVENT_TYPES,
  QUEST_WINDOWS,
  type AdminQuestRow,
  type AdminQuestSaveRequest,
  type QuestDef,
  type QuestFilter,
} from "@thebingofi/protocol";
import { useId, useState } from "react";

import { ErrorNotice, Field } from "@/components/ui";

/** What each event counts, in operator terms. */
export const EVENT_LABELS: Readonly<Record<QuestDef["eventType"], string>> = {
  match_played: "Finish a match",
  match_won: "Win a match",
  line_completed: "Complete a line",
  skill_used: "Use a skill",
  friend_invited: "Friend played in your private room",
  result_shared: "Share a result/board to the Plaza",
  friend_referred: "A referred friend counted (wallet + match)",
};

const SKILL_EFFECTS = ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"] as const;
const LINE_SETS: readonly { readonly label: string; readonly lines: readonly number[] | null }[] = [
  { label: "Any line", lines: null },
  { label: "Diagonal", lines: [10, 11] },
  { label: "Row", lines: [0, 1, 2, 3, 4] },
  { label: "Column", lines: [5, 6, 7, 8, 9] },
];

interface Draft {
  id: string;
  titleEn: string;
  titleKo: string;
  descEn: string;
  descKo: string;
  eventType: QuestDef["eventType"];
  window: QuestDef["window"];
  target: string;
  xp: string;
  bp: string;
  cosmeticId: string;
  effectType: string;
  lineSet: string;
  minBotLevel: string;
  active: boolean;
  sort: string;
}

function draftFrom(row: AdminQuestRow | null, nextSort: number): Draft {
  const q = row?.quest;
  const lines = q?.filter?.anyLineIndexIn;
  return {
    id: q?.id ?? "",
    titleEn: q?.title.en ?? "",
    titleKo: q?.title.ko ?? "",
    descEn: q?.description?.en ?? "",
    descKo: q?.description?.ko ?? "",
    eventType: q?.eventType ?? "match_played",
    window: q?.window ?? "daily",
    target: String(q?.target ?? 1),
    xp: String(q?.reward.xp ?? 0),
    bp: String(q?.reward.seasonPoints ?? 0),
    cosmeticId: q?.reward.cosmeticId ?? "",
    effectType: q?.filter?.effectType ?? "",
    lineSet: lines ? (LINE_SETS.find((s) => s.lines?.join() === lines.join())?.label ?? "Any line") : "Any line",
    minBotLevel: String(q?.filter?.minBotLevel ?? 0),
    active: row?.active ?? true,
    sort: String(row?.sort ?? nextSort),
  };
}

function toRequest(d: Draft): AdminQuestSaveRequest | string {
  const int = (value: string, name: string): number | string => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 ? n : `${name} must be a whole number`;
  };
  const target = int(d.target, "Target");
  const xp = int(d.xp, "XP");
  const bp = int(d.bp, "BP");
  const sort = int(d.sort, "Order");
  const bot = int(d.minBotLevel, "Bot level");
  for (const v of [target, xp, bp, sort, bot]) if (typeof v === "string") return v;
  if (!/^[a-z0-9_]{3,64}$/.test(d.id)) return "ID: 3-64 characters of a-z, 0-9 and _";
  if (!d.titleEn.trim() || !d.titleKo.trim()) return "Title needs English and Korean";
  if (!d.descEn.trim() !== !d.descKo.trim()) return "Description needs both languages, or neither";

  const filter: { effectType?: string; anyLineIndexIn?: number[]; minBotLevel?: number } = {};
  if (d.eventType === "skill_used" && d.effectType) filter.effectType = d.effectType;
  const lines = LINE_SETS.find((s) => s.label === d.lineSet)?.lines;
  if (d.eventType === "line_completed" && lines) filter.anyLineIndexIn = [...lines];
  if (d.eventType === "match_won" && (bot as number) > 0) filter.minBotLevel = bot as number;

  const quest: QuestDef = {
    id: d.id,
    title: { en: d.titleEn.trim(), ko: d.titleKo.trim() },
    ...(d.descEn.trim() ? { description: { en: d.descEn.trim(), ko: d.descKo.trim() } } : {}),
    eventType: d.eventType,
    target: target as number,
    window: d.window,
    reward: {
      xp: xp as number,
      seasonPoints: bp as number,
      ...(d.cosmeticId.trim() ? { cosmeticId: d.cosmeticId.trim() } : {}),
    },
    ...(Object.keys(filter).length > 0 ? { filter: filter as QuestFilter } : {}),
  };
  return { quest, active: d.active, sort: sort as number };
}

interface QuestEditorProps {
  /** null: a new quest. */
  readonly row: AdminQuestRow | null;
  readonly nextSort: number;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onSave: (body: AdminQuestSaveRequest) => Promise<unknown>;
  readonly onCancel: () => void;
}

export function QuestEditor({ row, nextSort, pending, error, onSave, onCancel }: QuestEditorProps) {
  const id = useId();
  const [d, setD] = useState(() => draftFrom(row, nextSort));
  const [invalid, setInvalid] = useState<string | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((prev) => ({ ...prev, [key]: value }));
  const text = (key: keyof Draft, label: string, opts: { lang?: string; disabled?: boolean } = {}) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <input
        id={`${id}-${key}`}
        className="input"
        lang={opts.lang}
        disabled={opts.disabled}
        value={String(d[key])}
        onChange={(e) => set(key, e.target.value as never)}
      />
    </Field>
  );

  return (
    <form
      className="card space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const body = toRequest(d);
        if (typeof body === "string") return setInvalid(body);
        setInvalid(null);
        onSave(body).catch(() => undefined);
      }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold">{row ? `Edit ${row.quest.id}` : "New quest"}</h3>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={d.active} onChange={(e) => set("active", e.target.checked)} />
          Live in game
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {text("id", "ID", { disabled: row !== null })}
        <Field label="Counts" htmlFor={`${id}-event`}>
          <select
            id={`${id}-event`}
            className="input"
            value={d.eventType}
            onChange={(e) => set("eventType", e.target.value as Draft["eventType"])}
          >
            {GAME_EVENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {EVENT_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Resets" htmlFor={`${id}-window`}>
          <select
            id={`${id}-window`}
            className="input"
            value={d.window}
            onChange={(e) => set("window", e.target.value as Draft["window"])}
          >
            {QUEST_WINDOWS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {d.eventType === "skill_used" || d.eventType === "line_completed" || d.eventType === "match_won" ? (
        <div className="grid gap-3 md:grid-cols-3">
          {d.eventType === "skill_used" ? (
            <Field label="Only this skill" htmlFor={`${id}-effect`}>
              <select
                id={`${id}-effect`}
                className="input"
                value={d.effectType}
                onChange={(e) => set("effectType", e.target.value)}
              >
                <option value="">Any skill</option>
                {SKILL_EFFECTS.map((effect) => (
                  <option key={effect} value={effect}>
                    {effect}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {d.eventType === "line_completed" ? (
            <Field label="Line kind" htmlFor={`${id}-lines`}>
              <select
                id={`${id}-lines`}
                className="input"
                value={d.lineSet}
                onChange={(e) => set("lineSet", e.target.value)}
              >
                {LINE_SETS.map((s) => (
                  <option key={s.label}>{s.label}</option>
                ))}
              </select>
            </Field>
          ) : null}
          {d.eventType === "match_won" ? (
            <Field label="Vs bot level at least" htmlFor={`${id}-bot`} hint="0 = any win, humans included">
              <input
                id={`${id}-bot`}
                className="input"
                type="number"
                min={0}
                max={10}
                value={d.minBotLevel}
                onChange={(e) => set("minBotLevel", e.target.value)}
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {text("titleEn", "Title (English)")}
        {text("titleKo", "Title (Korean)", { lang: "ko" })}
        {text("descEn", "Description (English, optional)")}
        {text("descKo", "Description (Korean, optional)", { lang: "ko" })}
      </div>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
        {text("target", "Times needed")}
        {text("xp", "Reward XP")}
        {text("bp", "Reward BP")}
        {text("cosmeticId", "Cosmetic ID (optional)")}
        {text("sort", "Order")}
      </div>

      {invalid ? <p className="text-red-700">{invalid}</p> : null}
      <ErrorNotice error={error} />
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save quest"}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
