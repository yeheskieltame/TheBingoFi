"use client";

import GiltButton from "@/components/ornament/GiltButton";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

import { PRIMARY_BUTTON_CLASS } from "./choices";

/** With Friends > Join: a room code typed or pasted in. */
export default function JoinByCodeForm({
  joinCode,
  setJoinCode,
  hasNickname,
  handleJoinByCode,
}: {
  readonly joinCode: string;
  readonly setJoinCode: (code: string) => void;
  readonly hasNickname: boolean;
  readonly handleJoinByCode: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const t = strings[useLocale()].landing;
  return (
    <form onSubmit={handleJoinByCode} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="joinCode" className="block text-xs uppercase tracking-wide text-cream-muted">
          {t.joinCodeLabel}
        </label>
        <input
          id="joinCode"
          name="joinCode"
          value={joinCode}
          onChange={(event) => setJoinCode(event.target.value)}
          // Room codes are 8 characters (server ROOM_CODE_LENGTH), never 0/1/I/O.
          placeholder="ABCD2345"
          /* A WELL like NicknameField's input: hall-deep ground, gold focus ring, no hairline (spec 2026-09-04 §1). */
          className="w-full rounded-full bg-hall-deep px-4 py-2.5 font-mono text-sm uppercase tracking-widest text-cream placeholder:tracking-normal placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        />
      </div>

      <GiltButton type="submit" disabled={!hasNickname || !joinCode.trim()} className={PRIMARY_BUTTON_CLASS}>
        {t.joinRoom}
      </GiltButton>
    </form>
  );
}
