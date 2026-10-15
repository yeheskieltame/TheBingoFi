/**
 * Redacted per-viewer wire shapes. Built by apps/server/src/realtime/views.ts;
 * an opponent's board never appears in any of these.
 */

import type { Board, SkillInstance } from "@thebingofi/engine";
import type { RoomMode, RoomPhase, RoomVisibility } from "./room.ts";

export interface LobbyPlayerView {
  readonly playerId: string;
  readonly nickname: string;
  readonly connected: boolean;
  readonly hasSubmittedBoard: boolean;
  /** Linked wallet address (lowercased), if any - see wallet:link. */
  readonly wallet?: string;
  /**
   * Verified loadout (skill token ids), if set - see loadout:set. Public on
   * purpose (CLAUDE.md: everyone sees opponents' picks); only board
   * contents stay secret.
   */
  readonly loadout?: readonly number[];
  /** The VS Bot seat's own skills (effectTypes) in a Standard bot room - it holds no NFTs, so it has no `loadout`. */
  readonly botSkills?: readonly string[];
  /** True for the VS Bot seat (docs/gameplay.mdx) - lets FE style/icon the entry. */
  readonly isBot: boolean;
  /** Set ONLY for the bot seat (1-10, see bot/bot.ts) - lets FE render a localized "Bot Lv{level}" label instead of relying on the server's English nickname. Absent for every human seat. */
  readonly botLevel?: number;
}

export interface LobbyView {
  readonly code: string;
  readonly phase: RoomPhase;
  readonly hostId: string;
  readonly mode: RoomMode;
  /** Room capacity, 2-5 - pair with `players.length` to render "2/4" seat counts. */
  readonly maxPlayers: number;
  /** "public" rooms are discoverable via room:list/room:quick; "private" are code-only. */
  readonly visibility: RoomVisibility;
  /** A Quick Match room: it starts on its own once full (no draft:start), and plays again by queueing anew. */
  readonly autoStart: boolean;
  readonly players: readonly LobbyPlayerView[];
  /** Epoch ms when missing boards get auto-arranged; set during "draft". */
  readonly draftDeadline?: number;
}

export interface RoomSummary {
  readonly code: string;
  readonly hostNickname: string;
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly mode: RoomMode;
}

export interface MatchPlayerPublicView {
  readonly playerId: string;
  readonly nickname: string;
  readonly connected: boolean;
  readonly lineCount: number;
  /** True for the VS Bot seat (docs/gameplay.mdx) - see LobbyPlayerView.isBot. */
  readonly isBot: boolean;
  /** Set ONLY for the bot seat (1-10) - see LobbyPlayerView.botLevel. */
  readonly botLevel?: number;
  /** Out of the match (left or timed out); still listed for the result. */
  readonly forfeited?: boolean;
}

/** Public: which skill use is currently awaiting Nullify decisions, and from whom - see skill:pending/skill:respond. Never carries `args` (e.g. CELL_SWAP's cellIndex), only what CLAUDE.md's socket spec lists. */
export interface PendingSkillView {
  readonly playerId: string;
  readonly effectType: string;
  readonly awaiting: readonly string[];
}

export interface MatchView {
  readonly code: string;
  readonly status: "in_progress" | "finished";
  readonly calledNumbers: readonly number[];
  readonly currentTurnPlayerId?: string;
  readonly winnerId?: string;
  /** The viewer's OWN board only. Every other player's board is omitted entirely. */
  readonly board?: Board;
  readonly players: readonly MatchPlayerPublicView[];
  /** The viewer's OWN loadout (effectType + remaining charges) only - never sent for other players. */
  readonly loadout?: readonly SkillInstance[];
  /** The viewer's OWN Wild-Daubed cell indices only - never sent for other players. */
  readonly daubedCells?: readonly number[];
  /** The viewer's OWN Ghost-Called numbers only - never sent for other players. */
  readonly ghostNumbers?: readonly number[];
  /** A skill use awaiting Nullify decisions, if any - public, see PendingSkillView. */
  readonly pendingSkill?: PendingSkillView;
  /** Public: numbers taken by a Ghost Call - nobody can call them any more. */
  readonly lockedNumbers?: readonly number[];
  /** The viewer can't call these: they sit on an opponent's unplayed skill card (engine reservedNumbersFor). */
  readonly reservedNumbers?: readonly number[];
  /** Epoch ms when the current turn auto-calls (absent on a bot's turn or while a Nullify window is open). */
  readonly turnDeadline?: number;
}
