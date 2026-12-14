"use client";

import type { RoomSummary } from "@thebingofi/protocol";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

/** With Friends > Browse: the open-room list (polled by the hub) with a manual refresh. */
export default function RoomBrowser({
  rooms,
  roomsError,
  roomsLoading,
  hasNickname,
  handleRefreshRooms,
  handleJoinRoom,
}: {
  readonly rooms: readonly RoomSummary[] | null;
  readonly roomsError: string | null;
  readonly roomsLoading: boolean;
  readonly hasNickname: boolean;
  readonly handleRefreshRooms: () => void;
  readonly handleJoinRoom: (code: string) => void;
}) {
  const t = strings[useLocale()].landing;
  return (
    <div className="space-y-3">
      <div className="flex justify-center">
        <button
          type="button"
          onClick={handleRefreshRooms}
          disabled={roomsLoading}
          className="rounded-full bg-card-raised px-4 py-1 font-display text-xs font-semibold text-cream transition-colors hover:bg-arctic-deep disabled:opacity-40"
        >
          {t.roomBrowser.refresh}
        </button>
      </div>

      {/* Calm, not alarming (spec 2026-09-04 §2): a list that could
          not load is a muted note, not a red line. */}
      {roomsError && <p className="text-center text-xs text-cream-muted">{t.roomBrowser.error}</p>}
      {!roomsError && rooms === null && <p className="text-center text-xs text-cream-muted">{t.roomBrowser.loading}</p>}
      {!roomsError && rooms !== null && rooms.length === 0 && (
        <p className="text-center text-xs text-cream-muted">{t.roomBrowser.empty}</p>
      )}

      {rooms && rooms.length > 0 && (
        <ul className="max-h-72 space-y-1.5 overflow-y-auto">
          {rooms.map((r) => (
            <li
              key={r.code}
              className="flex items-center justify-between gap-2 rounded-xl bg-hall-deep px-3 py-2 text-sm"
            >
              <div>
                <p className="font-display font-bold text-cream">{r.hostNickname}</p>
                <p className="text-xs text-cream-muted">
                  {r.playerCount}/{r.maxPlayers} ·{" "}
                  {r.mode === "standard" ? t.roomBrowser.modeStandard : t.roomBrowser.modeCasual}
                </p>
              </div>
              <button
                type="button"
                disabled={!hasNickname}
                onClick={() => handleJoinRoom(r.code)}
                className="shrink-0 rounded-full bg-arctic px-4 py-1.5 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep disabled:cursor-not-allowed disabled:opacity-30"
              >
                {t.roomBrowser.join}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
