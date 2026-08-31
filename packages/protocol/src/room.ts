/**
 * Room lifecycle enums as seen on the wire. The server's room module owns the
 * transitions; clients only ever read these values from LobbyView/RoomSummary.
 */
export type RoomPhase = "lobby" | "draft" | "playing" | "finished";

/** "casual" has no skill loadout; "standard" enables loadout:set. Fixed for a room's lifetime. */
export type RoomMode = "casual" | "standard";

/** "public" rooms are listed by room:list and matched by room:quick; "private" rooms are code-only. */
export type RoomVisibility = "public" | "private";
