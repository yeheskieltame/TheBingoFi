"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type {
  ErrorCode,
  LobbyView,
  MatchEndedPayload,
  MatchView,
  QuestCompletedPayload,
  RoomMode,
  RoomSummary,
  SkillResolvedPayload,
} from "@thebingofi/protocol";
import type { SkillArgs } from "@thebingofi/engine";

import type { UiError } from "@/i18n/errors";
import { adoptLinkedWallet, ensureIdentity, helloAs, type IdentityResult } from "@/lib/identity";
import { deriveRoomPhase, REMATCH_RETRY, retriesRematch, type RoomUiPhase } from "@/lib/roomPhase";
import { getSessionSnapshot } from "@/lib/sessionStore";
import { getSocket } from "@/lib/socket";
import { setStoredPlayerId } from "@/lib/storage";
import { proveWallet } from "@/lib/walletAuth";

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

type Action =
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

const initialState: RoomState = {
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

function reducer(state: RoomState, action: Action): RoomState {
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

/**
 * Client-side state machine for the whole /play/match flow (CLAUDE.md: room ->
 * draft -> playing -> finished), backed by the socket.io-client singleton
 * from lib/socket.ts. Every room:state / match:state / match:ended /
 * quest:completed event server/API.md documents folds into one reducer
 * here - components never touch the socket directly, they just render
 * `state` and call the actions this hook returns.
 */
export function useRoom() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const socketRef = useRef(getSocket());
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  /**
   * The account this socket took its seat as. A seat belongs to that account
   * (the server refuses an account switch while seated), so a reconnect says
   * hello as it even when the UI has since switched session - a wallet
   * connected or disconnected mid-match must not forfeit the match.
   */
  const seatIdentityRef = useRef<IdentityResult | null>(null);

  /** Best-effort handshake as the active session; remembers the account a seat taken next will belong to. */
  const handshake = useCallback(
    () =>
      ensureIdentity(socketRef.current).then(
        (identity) => {
          seatIdentityRef.current = identity;
        },
        () => {
          seatIdentityRef.current = null;
        },
      ),
    [],
  );

  /**
   * Re-attaches to the seat this account still holds (server keeps it through a
   * reconnect grace). `code` names the room this client was in, so a match that
   * finished meanwhile still shows its result.
   */
  const resumeRoom = useCallback(
    (code?: string | null) =>
      new Promise<boolean>((resolve) => {
        const seat = seatIdentityRef.current;
        const rejoin =
          code && seat && seat.accountId !== getSessionSnapshot().accountId
            ? helloAs(socketRef.current, seat.token).catch(() => undefined)
            : handshake();
        void rejoin.then(() => {
          socketRef.current.emit("room:resume", code ? { code } : {}, (res) => {
            if (!res.ok) {
              resolve(false);
              return;
            }
            setStoredPlayerId(res.playerId);
            dispatch({ type: "joined", code: res.code, playerId: res.playerId, view: res.view, entryKind: "resume" });
            resolve(true);
          });
        });
      }),
    [handshake],
  );

  /**
   * Best-effort identity handshake (lib/identity.ts's `ensureIdentity`) run
   * before an action that wants a stable accountId attached to this socket
   * - room:create/join/quick/createBot (server/API.md's "Identity" section).
   * Never blocks or fails `run`: if the handshake errors for any reason
   * (network hiccup, server down, ...) the server still lets this socket
   * play under a fresh anonymous per-connection identity, so the error is
   * swallowed and `run` proceeds regardless. `ensureIdentity` itself
   * memoizes per socket connection, so calling this repeatedly (once per
   * room action) only ever emits `identity:hello` once per connection.
   */
  const withIdentity = useCallback(
    (run: () => void) => {
      // A failed handshake is intentionally ignored - see doc comment above.
      void handshake().then(run);
    },
    [handshake],
  );

  /** Options mirror RoomCreatePayload's maxPlayers/isPublic (server/API.md's "Create Room" - 2-5 players, public/private). */
  const createRoom = useCallback(
    (nickname: string, mode?: "casual" | "standard", options?: { maxPlayers?: number; isPublic?: boolean }) => {
      dispatch({ type: "pending", value: true });
      withIdentity(() => {
        socketRef.current.emit(
          "room:create",
          { nickname, mode, maxPlayers: options?.maxPlayers, isPublic: options?.isPublic },
          (res) => {
            if (!res.ok) {
              dispatch({ type: "error", message: res.error, code: res.code });
              return;
            }
            setStoredPlayerId(res.playerId);
            dispatch({ type: "joined", code: res.code, playerId: res.playerId, view: res.view, entryKind: "create" });
          },
        );
      });
    },
    [withIdentity],
  );

  const joinRoom = useCallback(
    (code: string, nickname: string) => {
      dispatch({ type: "pending", value: true });
      withIdentity(() => {
        socketRef.current.emit("room:join", { code, nickname }, (res) => {
          if (!res.ok) {
            dispatch({ type: "error", message: res.error, code: res.code });
            return;
          }
          setStoredPlayerId(res.playerId);
          dispatch({ type: "joined", code: res.code, playerId: res.playerId, view: res.view, entryKind: "join" });
        });
      });
    },
    [withIdentity],
  );

  /** Quick Match (docs/gameplay.mdx): join a matching public casual room or create one - see server/API.md's "Quick Match & Room Browser". */
  const quickMatch = useCallback(
    (nickname: string, size: number, mode: RoomMode = "casual") => {
      dispatch({ type: "pending", value: true });
      withIdentity(() => {
        socketRef.current.emit("room:quick", { nickname, size, mode }, (res) => {
          if (!res.ok) {
            dispatch({ type: "error", message: res.error, code: res.code });
            return;
          }
          setStoredPlayerId(res.playerId);
          dispatch({ type: "joined", code: res.code, playerId: res.playerId, view: res.view, entryKind: "quick" });
        });
      });
    },
    [withIdentity],
  );

  useEffect(() => {
    const socket = socketRef.current;
    // A dropped connection reconnects on its own; take the seat back when it does.
    const onReconnect = () => {
      const lost = stateRef.current;
      if (!lost.code) return;
      void resumeRoom(lost.code).then((resumed) => {
        // A result on screen stays there; Play Again starts from it.
        if (resumed || lost.matchEnded || stateRef.current.code !== lost.code) return;
        // Away past the server's grace: the seat is gone. Never keep showing it.
        const lobby = lost.lobby;
        const me = lobby?.players.find((player) => player.playerId === lost.playerId);
        dispatch({ type: "reset" });
        // A Quick Match draft drops a seat whose connection drops, like its lobby does.
        const waiting = lobby?.phase === "lobby" || (lobby?.autoStart === true && lobby.phase === "draft");
        if (lobby && waiting && me) {
          // Still waiting to play: take a place again the same way.
          if (lobby.autoStart) quickMatch(me.nickname, lobby.maxPlayers, lobby.mode);
          else joinRoom(lobby.code, me.nickname);
          return;
        }
        dispatch({ type: "error", message: "No match to resume", code: "NOT_IN_ROOM" });
      });
    };
    socket.on("connect", onReconnect);
    socket.connect();

    socket.on("room:state", (view) => dispatch({ type: "lobby", view }));
    socket.on("match:state", (view) => dispatch({ type: "match", view }));
    socket.on("match:ended", (payload) => dispatch({ type: "ended", payload }));
    socket.on("quest:completed", (payload) => dispatch({ type: "quest", payload }));
    socket.on("skill:resolved", (payload) => dispatch({ type: "skillResolved", payload }));
    // The seat (or the whole session) is gone: say why instead of showing a room that no longer answers.
    socket.on("session:notice", ({ code }) => {
      dispatch({ type: "reset" });
      dispatch({ type: "error", message: code, code });
    });

    return () => {
      socket.off("room:state");
      socket.off("match:state");
      socket.off("match:ended");
      socket.off("quest:completed");
      socket.off("skill:resolved");
      socket.off("session:notice");
      socket.off("connect", onReconnect);
      // Leaving the page from a lobby gives the seat up; only a dropped connection keeps it for a reconnect.
      if (stateRef.current.lobby?.phase === "lobby") socket.emit("room:leave", {}, () => undefined);
      socket.disconnect();
    };
  }, [resumeRoom, quickMatch, joinRoom]);

  /** VS Bot (docs/gameplay.mdx): private casual room against a bot, jumps straight to draft - see server/API.md's "VS Bot". */
  const createBotRoom = useCallback(
    (nickname: string, level: number, mode: RoomMode = "casual", tutorial = false) => {
      dispatch({ type: "pending", value: true });
      withIdentity(() => {
        socketRef.current.emit("room:createBot", { nickname, level, mode, tutorial }, (res) => {
          if (!res.ok) {
            dispatch({ type: "error", message: res.error, code: res.code });
            return;
          }
          setStoredPlayerId(res.playerId);
          dispatch({ type: "joined", code: res.code, playerId: res.playerId, view: res.view, entryKind: "bot" });
        });
      });
    },
    [withIdentity],
  );

  /**
   * Room Browser (docs/gameplay.mdx): one-shot room:list fetch. Returns a
   * Promise instead of folding into this hook's reducer - callers outside a
   * room session (the landing page browsing for a room to join) want their
   * own loading/error/poll state, not this hook's room-session state.
   */
  const listRooms = useCallback((): Promise<readonly RoomSummary[]> => {
    return new Promise((resolve, reject) => {
      socketRef.current.emit("room:list", {}, (res) => {
        if (!res.ok) {
          reject(new Error(res.error));
          return;
        }
        resolve(res.rooms);
      });
    });
  }, []);

  const leaveRoom = useCallback(() => {
    socketRef.current.emit("room:leave", {}, () => {
      dispatch({ type: "reset" });
    });
  }, []);

  /** Same room, same friends: back to the lobby after a match (code rooms only). Asked again while the result is still being saved. */
  const rematch = useCallback(() => {
    dispatch({ type: "pending", value: true });
    const ask = (attempt: number) => {
      socketRef.current.emit("room:rematch", {}, (res) => {
        if (res.ok) {
          dispatch({ type: "lobby", view: res.view });
        } else if (retriesRematch(res.code, attempt)) {
          setTimeout(() => ask(attempt + 1), REMATCH_RETRY.delayMs);
        } else {
          dispatch({ type: "error", message: res.error, code: res.code });
        }
      });
    };
    ask(0);
  }, []);

  const startDraft = useCallback(() => {
    dispatch({ type: "pending", value: true });
    socketRef.current.emit("draft:start", {}, (res) => {
      if (!res.ok) {
        dispatch({ type: "error", message: res.error, code: res.code });
        return;
      }
      dispatch({ type: "lobby", view: res.view });
    });
  }, []);

  const submitDraft = useCallback((numbers: readonly number[]) => {
    dispatch({ type: "pending", value: true });
    socketRef.current.emit("draft:submit", { numbers }, (res) => {
      if (!res.ok) {
        dispatch({ type: "error", message: res.error, code: res.code });
        return;
      }
      dispatch({ type: "lobby", view: res.view });
    });
  }, []);

  const callNumber = useCallback((number: number) => {
    dispatch({ type: "pending", value: true });
    socketRef.current.emit("match:call", { number }, (res) => {
      if (!res.ok) {
        dispatch({ type: "error", message: res.error, code: res.code });
        return;
      }
      dispatch({ type: "match", view: res.view });
    });
  }, []);

  /** Sends skill:use for `effectType` (no staging needed - DOUBLE_CALL/GHOST_CALL, or already-gathered args for CELL_SWAP). Not named `useSkill` on purpose - a function named `useXxx` reads as a React hook to eslint-plugin-react-hooks, and this is called from plain click handlers, not render. */
  const castSkill = useCallback((effectType: string, args?: SkillArgs) => {
    dispatch({ type: "pending", value: true });
    socketRef.current.emit("skill:use", { effectType, args }, (res) => {
      if (!res.ok) {
        dispatch({ type: "error", message: res.error, code: res.code });
        return;
      }
      dispatch({ type: "match", view: res.view });
    });
  }, []);

  /** Answers an open Nullify window - true to Nullify (cancel the pending skill), false to pass ("Biarkan"). */
  const respondSkill = useCallback((nullify: boolean) => {
    dispatch({ type: "pending", value: true });
    socketRef.current.emit("skill:respond", { nullify }, (res) => {
      if (!res.ok) {
        dispatch({ type: "error", message: res.error, code: res.code });
        return;
      }
      dispatch({ type: "match", view: res.view });
    });
  }, []);

  /**
   * Wallet link (server/API.md's "Wallet link"): a SIWE "link" challenge
   * signed verbatim (lib/walletAuth.ts) -> wallet:link, over the SAME room
   * socket (so a successful link, if already in a room, triggers the
   * server's room:state re-broadcast with `players[].wallet` filled in -
   * handled by the existing "room:state" listener above). `signMessage` is
   * injected (rather than importing wagmi into this hook) so useRoom stays
   * wallet-library-agnostic - see hooks/useWallet.ts's `signMessage`.
   */
  const linkWallet = useCallback((address: string, signMessage: (message: string) => Promise<string>) => {
    dispatch({ type: "pending", value: true });
    void proveWallet(socketRef.current, address, "link", signMessage).then((proof) => {
      if (!proof.ok) {
        dispatch({ type: "error", message: proof.error, code: proof.stage === "challenge" ? proof.code : undefined });
        return;
      }
      socketRef.current.emit("wallet:link", { message: proof.message, signature: proof.signature }, (linkRes) => {
        if (!linkRes.ok) {
          dispatch({ type: "error", message: linkRes.error, code: linkRes.code });
          return;
        }
        // Phase 17 (user ruling 2026-09-05): the account is wallet-bound
        // from THIS moment, so its presentation becomes wallet-gated now
        // - the guest slot moves under the linked address immediately
        // rather than waiting for the next connection's hello migration.
        adoptLinkedWallet(linkRes.address);
        dispatch({ type: "pending", value: false });
      });
    });
  }, []);

  /** Sets (or clears) the caller's on-chain-verified loadout - "standard" mode rooms only, see server/API.md's "Room mode & Loadout". */
  const setLoadout = useCallback((skillIds: readonly number[]) => {
    dispatch({ type: "pending", value: true });
    socketRef.current.emit("loadout:set", { skillIds }, (res) => {
      if (!res.ok) {
        dispatch({ type: "error", message: res.error, code: res.code });
        return;
      }
      dispatch({ type: "lobby", view: res.view });
    });
  }, []);

  /** Starts client-side cell-picking for a skill that needs board clicks before it can be cast (CELL_SWAP: 1 cell) - see SkillSelectionState. */
  const armSkillSelection = useCallback((effectType: string, cellsNeeded: number) => {
    dispatch({ type: "armSkillSelection", effectType, cellsNeeded });
  }, []);

  const cancelSkillSelection = useCallback(() => dispatch({ type: "cancelSkillSelection" }), []);

  /** Registers one board-cell click while a CELL_SWAP selection is armed. Once enough cells are picked, casts the skill with the first picked cell as `cellIndex` and clears the selection - no-op if nothing is armed or `index` was already picked. */
  const selectSkillCell = useCallback(
    (index: number) => {
      const selection = state.skillSelection;
      if (!selection || selection.cells.includes(index)) return;

      const cells = [...selection.cells, index];
      if (cells.length < selection.cellsNeeded) {
        dispatch({ type: "selectSkillCell", index });
        return;
      }

      dispatch({ type: "cancelSkillSelection" });
      const args: SkillArgs = { cellIndex: cells[0] };
      castSkill(selection.effectType, args);
    },
    [state.skillSelection, castSkill],
  );

  const clearError = useCallback(() => dispatch({ type: "clearError" }), []);

  const phase: RoomUiPhase | null = useMemo(
    () => deriveRoomPhase(state.lobby, state.matchEnded),
    [state.lobby, state.matchEnded],
  );

  return {
    state,
    phase,
    resumeRoom,
    createRoom,
    joinRoom,
    quickMatch,
    createBotRoom,
    listRooms,
    leaveRoom,
    rematch,
    startDraft,
    submitDraft,
    callNumber,
    castSkill,
    respondSkill,
    linkWallet,
    setLoadout,
    armSkillSelection,
    cancelSkillSelection,
    selectSkillCell,
    clearError,
  };
}
