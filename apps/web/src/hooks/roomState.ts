/** useRoom's state: its shape and the pure reducer every socket event and ack folds into. */
import type {
  ErrorCode,
  LobbyView,
  MatchEndedPayload,
  MatchView,
  QuestCompletedPayload,
  SkillResolvedPayload,
} from "@thebingofi/protocol";

import type { UiError } from "@/i18n/errors";

/**
 * Client-only staging state for a skill whose args need extra board clicks
 * before skill:use can actually be sent - CELL_SWAP (1 own cell ->
 * `cellIndex`, where the card's number moves). The other skills act on
 * their card's number and need no staging (see castSkill - they're sent
 * immediately with no args). `cellsNeeded` is supplied by the caller
 * (armSkillSelection) rather than hardcoded here, so this hook doesn't need
 * to know which effectType needs how many cells.
 */
export interface SkillSelectionState {
  readonly effectType: string;
  readonly cellsNeeded: number;
  readonly cells: readonly number[];
}

/**
 * How the current room was entered - client-side only. What KIND of room it
 * is comes from the server (LobbyView.autoStart for Quick Match, the bot
 * seat for VS Bot): a Room Browser joiner or a resumed seat can be in a
 * Quick Match room too. This is the fallback for a server that predates
 * LobbyView.autoStart.
 */
export type RoomEntryKind = "create" | "join" | "quick" | "bot" | "resume";

export interface RoomState {
  readonly code: string | null;
  readonly playerId: string | null;
  readonly lobby: LobbyView | null;
  readonly match: MatchView | null;
  readonly matchEnded: MatchEndedPayload | null;
  readonly questNotifications: readonly QuestCompletedPayload[];
  /** Short history of skill:resolved events received this session - see server/API.md's "Skill in-match". */
  readonly skillResolutions: readonly SkillResolvedPayload[];
  /** In-progress CELL_SWAP cell selection, if any - see SkillSelectionState. */
  readonly skillSelection: SkillSelectionState | null;
  /** How this room was entered - see RoomEntryKind. Null until a room:create/join/quick/createBot ack lands. */
  readonly entryKind: RoomEntryKind | null;
  /**
   * The last failure, kept as `{ message, code }` rather than a rendered
   * sentence: the reducer has no locale, and the banner has to re-render in
   * the new language when the player flips the switch. i18n/errors.ts's
   * `errorMessage` turns it into copy at render time.
   */
  readonly error: UiError | null;
  readonly pending: boolean;
}

export type Action =
  | {
      readonly type: "joined";
      readonly code: string;
      readonly playerId: string;
      readonly view: LobbyView;
      readonly entryKind: RoomEntryKind;
    }
  | { readonly type: "lobby"; readonly view: LobbyView }
  | { readonly type: "match"; readonly view: MatchView }
  | { readonly type: "ended"; readonly payload: MatchEndedPayload }
  | { readonly type: "quest"; readonly payload: QuestCompletedPayload }
  | { readonly type: "skillResolved"; readonly payload: SkillResolvedPayload }
  | { readonly type: "armSkillSelection"; readonly effectType: string; readonly cellsNeeded: number }
  | { readonly type: "cancelSkillSelection" }
  | { readonly type: "selectSkillCell"; readonly index: number }
  | { readonly type: "error"; readonly message: string; readonly code?: ErrorCode }
  | { readonly type: "clearError" }
  | { readonly type: "pending"; readonly value: boolean }
  | { readonly type: "reset" };

export const initialState: RoomState = {
  code: null,
  playerId: null,
  lobby: null,
  match: null,
  matchEnded: null,
  questNotifications: [],
  skillResolutions: [],
  skillSelection: null,
  entryKind: null,
  error: null,
  pending: false,
};

export function reducer(state: RoomState, action: Action): RoomState {
  switch (action.type) {
    case "joined":
      return {
        ...state,
        code: action.code,
        playerId: action.playerId,
        lobby: action.view,
        entryKind: action.entryKind,
        error: null,
        pending: false,
      };
    case "lobby":
      // A finished room going back to "lobby" is a rematch (room:rematch, from
      // this player or another): drop the last match so every seat lands in the lobby.
      // The code follows the view: a waiting Quick Match player can be moved into another room.
      return action.view.phase === "lobby" && state.matchEnded
        ? {
            ...state,
            code: action.view.code,
            lobby: action.view,
            match: null,
            matchEnded: null,
            skillResolutions: [],
            skillSelection: null,
            pending: false,
          }
        : { ...state, code: action.view.code, lobby: action.view, pending: false };
    case "match":
      return { ...state, match: action.view, pending: false };
    case "ended":
      return { ...state, matchEnded: action.payload };
    case "quest":
      return { ...state, questNotifications: [...state.questNotifications, action.payload] };
    case "skillResolved":
      return { ...state, skillResolutions: [...state.skillResolutions, action.payload] };
    case "armSkillSelection":
      return {
        ...state,
        skillSelection: { effectType: action.effectType, cellsNeeded: action.cellsNeeded, cells: [] },
      };
    case "cancelSkillSelection":
      return { ...state, skillSelection: null };
    case "selectSkillCell":
      return state.skillSelection
        ? {
            ...state,
            skillSelection: { ...state.skillSelection, cells: [...state.skillSelection.cells, action.index] },
          }
        : state;
    case "error":
      return { ...state, error: { message: action.message, code: action.code }, pending: false };
    case "clearError":
      return { ...state, error: null };
    case "pending":
      return { ...state, pending: action.value };
    case "reset":
      return initialState;
    default:
      return state;
  }
}
