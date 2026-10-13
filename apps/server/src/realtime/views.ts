/**
 * Redaction layer: turns internal Room state into what's safe to send over
 * the wire. This is the ONE place that decides what a client is allowed to
 * see - opponents' boards must NEVER appear in any payload, so every view
 * builder here is deliberately narrow rather than "send the room minus a
 * few fields".
 */

import { countCompletedLinesForPlayer } from "@thebingofi/engine";
import type { LobbyView, MatchView, PendingSkillView, MyTurnArmedView, RoomSummary } from "@thebingofi/protocol";
import type { Room } from "./rooms.ts";

export type {
  LobbyPlayerView,
  LobbyView,
  MatchPlayerPublicView,
  MatchView,
  MyTurnArmedView,
  PendingSkillView,
  RoomSummary,
} from "@thebingofi/protocol";

/** Public lobby state - no boards, safe to broadcast to everyone in the room. */
export function lobbyView(room: Room): LobbyView {
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    mode: room.mode,
    maxPlayers: room.maxPlayers,
    visibility: room.visibility,
    players: room.players.map((player) => ({
      playerId: player.playerId,
      nickname: player.nickname,
      connected: player.connected,
      hasSubmittedBoard: player.board !== undefined,
      wallet: player.wallet,
      loadout: player.loadout,
      isBot: room.bot?.playerId === player.playerId,
      botLevel: room.bot?.playerId === player.playerId ? room.bot.level : undefined,
      botSkills: room.bot?.playerId === player.playerId ? room.bot.loadout?.map((s) => s.effectType) : undefined,
    })),
    draftDeadline: room.draftDeadline,
  };
}

/**
 * Room Browser entry (docs/gameplay.mdx, `room:list`) - deliberately minimal:
 * no player list, no board/match state, nothing that would help anyone
 * infer what's inside before joining. Only ever called on rooms
 * rooms.ts's listJoinableRooms already filtered to "public" - this
 * function has no visibility check of its own, so it must never be called
 * on a private room.
 */
export function roomSummaryView(room: Room): RoomSummary {
  const host = room.players.find((player) => player.playerId === room.hostId);
  return {
    code: room.code,
    hostNickname: host?.nickname ?? "",
    playerCount: room.players.length,
    maxPlayers: room.maxPlayers,
    mode: room.mode,
  };
}

/**
 * Per-viewer match state: public info (called numbers, whose turn, line
 * counts, status/winner, pending skill) plus the viewer's own board and
 * skill state (loadout, daubed cells, ghost numbers) - nobody else's. Line
 * counts use countCompletedLinesForPlayer (each player's own ghost/daub
 * marks count toward their own lines - see engine/lines.ts) rather than the
 * plain calledNumbers-only countCompletedLines, so a skill-completed line
 * shows up in the public lineCount same as an ordinary call would. Returns
 * undefined if the room has no match yet (still in lobby/draft).
 */
export function matchViewFor(room: Room, viewerId: string): MatchView | undefined {
  const match = room.match;
  if (!match) return undefined;

  const calledSet = new Set(match.calledNumbers);
  const viewerMatchPlayer = match.players.find((player) => player.id === viewerId);

  const players = match.players.map((matchPlayer) => {
    const roomPlayer = room.players.find((p) => p.playerId === matchPlayer.id);
    const ghostSet = new Set(matchPlayer.ghostNumbers ?? []);
    const isBot = room.bot?.playerId === matchPlayer.id;
    return {
      playerId: matchPlayer.id,
      nickname: roomPlayer?.nickname ?? "",
      connected: roomPlayer?.connected ?? false,
      lineCount: countCompletedLinesForPlayer(matchPlayer.board, calledSet, ghostSet, matchPlayer.daubedCells ?? []),
      isBot,
      botLevel: isBot ? room.bot!.level : undefined,
      forfeited: matchPlayer.forfeited,
    };
  });

  const pendingSkill: PendingSkillView | undefined = match.pendingSkill
    ? {
        playerId: match.pendingSkill.playerId,
        effectType: match.pendingSkill.effectType,
        awaiting: match.pendingSkill.awaiting,
      }
    : undefined;

  const myTurnArmed: MyTurnArmedView | undefined =
    match.armed?.playerId === viewerId ? { double: match.armed.double, ghost: match.armed.ghost } : undefined;

  return {
    code: room.code,
    status: match.status,
    calledNumbers: match.calledNumbers,
    currentTurnPlayerId: match.status === "in_progress" ? match.players[match.currentTurnIndex]?.id : undefined,
    winnerId: match.winnerId,
    board: viewerMatchPlayer?.board,
    players,
    loadout: viewerMatchPlayer?.loadout,
    daubedCells: viewerMatchPlayer?.daubedCells,
    ghostNumbers: viewerMatchPlayer?.ghostNumbers,
    pendingSkill,
    myTurnArmed,
    turnDeadline: room.turnDeadline,
  };
}
