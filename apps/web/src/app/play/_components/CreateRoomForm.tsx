"use client";

import GiltButton from "@/components/ornament/GiltButton";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

import {
  CHOICE_ACTIVE_CLASS,
  CHOICE_IDLE_CLASS,
  COUNT_BUTTON_CLASS,
  PLAYER_COUNTS,
  PRIMARY_BUTTON_CLASS,
} from "./choices";

/** With Friends > Create: player count, mode and visibility for a new room. */
export default function CreateRoomForm({
  createSize,
  setCreateSize,
  createMode,
  setCreateMode,
  createPublic,
  setCreatePublic,
  hasNickname,
  handleCreateRoom,
}: {
  readonly createSize: number;
  readonly setCreateSize: (size: number) => void;
  readonly createMode: "casual" | "standard";
  readonly setCreateMode: (mode: "casual" | "standard") => void;
  readonly createPublic: boolean;
  readonly setCreatePublic: (isPublic: boolean) => void;
  readonly hasNickname: boolean;
  readonly handleCreateRoom: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const t = strings[useLocale()].landing;
  return (
    <form onSubmit={handleCreateRoom} className="space-y-5">
      <fieldset>
        <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
          {t.createRoom.targetPlayersLabel}
        </legend>
        <div className="flex justify-center gap-2">
          {PLAYER_COUNTS.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={createSize === size}
              onClick={() => setCreateSize(size)}
              className={`${COUNT_BUTTON_CLASS} ${createSize === size ? CHOICE_ACTIVE_CLASS : CHOICE_IDLE_CLASS}`}
            >
              {size}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="space-y-1">
          <legend className="text-xs uppercase tracking-wide text-cream-muted">{t.createRoom.modeLabel}</legend>
          <label className="flex items-center gap-2 text-sm text-cream">
            <input
              type="radio"
              name="createMode"
              checked={createMode === "casual"}
              onChange={() => setCreateMode("casual")}
              className="accent-arctic"
            />
            {t.createRoom.modeCasual}
          </label>
          <label className="flex items-center gap-2 text-sm text-cream">
            <input
              type="radio"
              name="createMode"
              checked={createMode === "standard"}
              onChange={() => setCreateMode("standard")}
              className="accent-arctic"
            />
            {t.createRoom.modeStandard}
          </label>
          {createMode === "standard" && <p className="text-xs text-gold">{t.createRoom.modeStandardHint}</p>}
        </fieldset>

        <fieldset className="space-y-1">
          <legend className="text-xs uppercase tracking-wide text-cream-muted">{t.createRoom.visibilityLabel}</legend>
          <label className="flex items-center gap-2 text-sm text-cream">
            <input
              type="radio"
              name="createVisibility"
              checked={!createPublic}
              onChange={() => setCreatePublic(false)}
              className="accent-arctic"
            />
            {t.createRoom.visibilityPrivate}
          </label>
          <label className="flex items-center gap-2 text-sm text-cream">
            <input
              type="radio"
              name="createVisibility"
              checked={createPublic}
              onChange={() => setCreatePublic(true)}
              className="accent-arctic"
            />
            {t.createRoom.visibilityPublic}
          </label>
        </fieldset>
      </div>

      <GiltButton type="submit" disabled={!hasNickname} className={PRIMARY_BUTTON_CLASS}>
        {t.createRoom.submit}
      </GiltButton>
    </form>
  );
}
