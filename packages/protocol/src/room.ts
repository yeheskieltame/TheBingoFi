/**
 * Room lifecycle enums as seen on the wire. The server's room module owns the
 * transitions; clients only ever read them, `phase` from LobbyView (RoomSummary
 * carries `mode` but no phase).
 */
export type RoomPhase = "lobby" | "draft" | "playing" | "finished";

/** "casual" (the default) has no skill loadout; "standard" enables loadout:set. Chosen at room:create and fixed for the room's lifetime. */
export type RoomMode = "casual" | "standard";

/** "public" rooms are listed by room:list and matched by room:quick; "private" (the default) rooms are code-only. Chosen at room:create and fixed for the room's lifetime. */
export type RoomVisibility = "public" | "private";
