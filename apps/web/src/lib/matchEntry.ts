import type { LobbyView, RoomMode } from "@thebingofi/protocol";

import type { RoomUiPhase } from "./roomPhase.ts";

/** What a /play/match navigation asked for (its query params, read once on mount). */
export interface MatchEntryRequest {
  readonly code: string | null;
  readonly quickSize: number | null;
  readonly botLevel: number | null;
  readonly mode: RoomMode;
}

type RoomShape = Pick<LobbyView, "code" | "mode" | "maxPlayers" | "autoStart" | "players">;

/**
 * A room friends share by its code: not Quick Match, no bot seat. Only such a
 * room puts its code in the URL, so a reload comes back to it (or joins it
 * again) instead of opening a new one.
 */
export function isCodeRoom(room: RoomShape): boolean {
  return !room.autoStart && !room.players.some((player) => player.isBot);
}

/**
 * Whether the seat that was resumed on entry is a different match from the
 * one this navigation asked for - e.g. VS Bot Lv1 picked while a Lv6 match
 * was still running. The player is told, instead of silently landing in it.
 */
export function resumedOtherRoom(request: MatchEntryRequest, room: RoomShape): boolean {
  if (request.code) return room.code.toUpperCase() !== request.code.trim().toUpperCase();
  if (request.botLevel !== null) {
    const bot = room.players.find((player) => player.isBot);
    return bot?.botLevel !== request.botLevel || room.mode !== request.mode;
  }
  if (request.quickSize !== null) {
    return !room.autoStart || room.maxPlayers !== request.quickSize || room.mode !== request.mode;
  }
  // A new friends' room was asked for: any seat still held is somewhere else.
  return true;
}

/** The match screen's flags that belong to one match. */
export interface MatchScreenFlags {
  /** The Leave confirm is open. */
  readonly leaveDialogOpen: boolean;
  /** The mount-time entry resumed a seat the player still held instead of starting what they asked for. */
  readonly resumedOnEntry: boolean;
}

/**
 * The flags once the screen is at `phase` (the same object when nothing
 * changes). The Leave confirm closes once there is nothing to leave, so it
 * can't reopen by itself in the next match; the resume notice is done once the
 * resumed match is over, so Play Again's fresh match never claims to be an old
 * one.
 */
export function matchFlagsAt(phase: RoomUiPhase | null, flags: MatchScreenFlags): MatchScreenFlags {
  const leaveDialogOpen = flags.leaveDialogOpen && (phase === "draft" || phase === "playing");
  const resumedOnEntry = flags.resumedOnEntry && phase !== "finished";
  return leaveDialogOpen === flags.leaveDialogOpen && resumedOnEntry === flags.resumedOnEntry
    ? flags
    : { leaveDialogOpen, resumedOnEntry };
}
