import type { AppDictionary } from "../i18n/index.ts";

/**
 * Localized display name for a player, threaded from LobbyPlayerView /
 * MatchPlayerPublicView's `isBot`/`botLevel` (@thebingofi/protocol's
 * views.ts, filled server-side by apps/server/src/realtime/views.ts).
 *
 * Every render site that shows a player's name (components/PlayerList.tsx,
 * MatchBoard.tsx, MatchResult.tsx) uses this instead of the raw server
 * `nickname` for a bot seat, so the label follows the viewer's active
 * locale ("Bot Lv3" / "봇 Lv3" - `play.botLabel`'s `{level}` template) rather
 * than the server's fixed English nickname ("Bot Lv3" only).
 *
 * Falls back to the raw `nickname` for a human player, and for a bot seat
 * that has no `botLevel` (shouldn't happen given the server's builders,
 * but the field is optional) - a template with a missing level would be
 * worse than the raw nickname.
 */
export function displayName(
  player: { readonly nickname: string; readonly isBot?: boolean; readonly botLevel?: number },
  dict: AppDictionary,
): string {
  if (player.isBot && player.botLevel !== undefined) {
    return dict.play.botLabel.replace("{level}", String(player.botLevel));
  }
  return player.nickname;
}
