/**
 * Legacy-link forwarding: before wave 1 the live room lived at /play
 * itself, so shared invite links look like /play?code=XXXX. The hub page
 * forwards any visit carrying a room-entry param to /play/match with the
 * query intact, so every previously shared link keeps working.
 */
const ROOM_ENTRY_PARAMS = ["code", "quick", "bot", "maxPlayers"] as const;

export function legacyMatchQuery(params: URLSearchParams): string | null {
  const isRoomEntry = ROOM_ENTRY_PARAMS.some((key) => params.get(key) !== null);
  if (!isRoomEntry) return null;
  return `/play/match?${params.toString()}`;
}
