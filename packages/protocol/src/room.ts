/**
 * Room lifecycle enums as seen on the wire. The server's room module owns the
 * transitions; clients only ever read them, `phase` from LobbyView (RoomSummary
 * carries `mode` but no phase).
 */
export type RoomPhase = "lobby" | "draft" | "playing" | "finished";

/**
 * Why a match ended WITHOUT a winner - the only values `match:ended` ever
 * carries in `reason` (a win carries none). Both come from the same server
 * path, the one that aborts a match because a seat emptied: a deliberate
 * `room:leave` ("player_left") or a dropped socket ("player_disconnected").
 * A closed union rather than `string` so a client can render a localized
 * sentence per case and have the compiler catch a case it forgot.
 */
export type MatchEndReason = "player_left" | "player_disconnected";

/** "casual" (the default) has no skill loadout; "standard" enables loadout:set. Chosen at room:create and fixed for the room's lifetime. */
export type RoomMode = "casual" | "standard";

/** "public" rooms are listed by room:list and matched by room:quick; "private" (the default) rooms are code-only. Chosen at room:create and fixed for the room's lifetime. */
export type RoomVisibility = "public" | "private";
