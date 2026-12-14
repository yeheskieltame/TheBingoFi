/**
 * A server's room lifecycle: the turn, draft and reconnect-grace clocks (see
 * matchFlow.ts's Clocks) and what happens when they expire, plus seat exits,
 * bans and Quick Match merging. createRealtimeServer builds one per server;
 * handlers reach it through RealtimeContext.lifecycle.
 */

import type { ErrorCode, MatchEndReason } from "@thebingofi/protocol";
import { lockedNumbers, reservedNumbersFor, skillNumber, type MatchState } from "@thebingofi/engine";
import { serverError } from "../errors.ts";
import type { IdentityStore } from "../identity/identity.ts";
import { finishMatch } from "./matchEnd.ts";
import {
  announceSkillPlayed,
  broadcastLobby,
  broadcastMatchState,
  clearBotTimer,
  clearNullifyTimer,
  clocksByServer,
  logTimerError,
  maybeScheduleBotTurn,
} from "./matchFlow.ts";
import { establishedAtStart, processQuestEvents } from "./progress.ts";
import {
  autoArrangeMissingBoards,
  callNumberInRoom,
  deleteRoom,
  dropAwaySeat,
  type ExitKind,
  type ExitResult,
  exitRoom,
  forfeitSeat,
  getRoom,
  hasConnectedHuman,
  isBotSeat,
  maybeStartMatch,
  mergeQuickLobby,
  type Room,
  type SubmitBoardOptions,
} from "./rooms.ts";
import { clearSocketRoom, playerChannel, roomChannel } from "./sockets.ts";
import type { RealtimeServer, RealtimeSocket } from "./types.ts";

/** Consecutive auto-called turns before an idle player forfeits. */
const MAX_IDLE_TURNS = 3;

export interface RoomLifecycleOptions {
  readonly identity: IdentityStore;
  readonly startOpts: SubmitBoardOptions;
  /** Who calls first and auto-arranged boards. */
  readonly rng: () => number;
  readonly botDelayMs: number;
  readonly turnTimeoutMs: number;
  readonly draftTimeoutMs: number;
  readonly reconnectGraceMs: number;
}

export type RoomLifecycle = ReturnType<typeof createRoomLifecycle>;

export function createRoomLifecycle(io: RealtimeServer, opts: RoomLifecycleOptions) {
  const { identity, startOpts, rng, botDelayMs, turnTimeoutMs, draftTimeoutMs, reconnectGraceMs } = opts;

  const turnTimers = new Map<string, { readonly key: string; readonly timer: NodeJS.Timeout }>();
  const draftTimers = new Map<string, NodeJS.Timeout>();
  /** Keyed `${code}:${playerId}`, like idleStrikes. */
  const graceTimers = new Map<string, NodeJS.Timeout>();
  const idleStrikes = new Map<string, number>();

  const later = (ms: number, fn: () => Promise<void>): NodeJS.Timeout => {
    const timer = setTimeout(() => void fn().catch(logTimerError), ms);
    timer.unref?.();
    return timer;
  };

  /** Changes whenever the turn moves on, the current player calls, or anyone spends a skill charge - a played card gets a fresh clock. */
  function turnKey(match: MatchState): string {
    const charges = match.players.reduce((n, p) => n + (p.loadout ?? []).reduce((m, s) => m + s.chargesLeft, 0), 0);
    return `${match.currentTurnIndex}:${match.calledNumbers.length}:${charges}`;
  }

  function clearTurnClock(room: Room): void {
    const entry = turnTimers.get(room.code);
    if (entry) clearTimeout(entry.timer);
    turnTimers.delete(room.code);
    room.turnDeadline = undefined;
  }

  function clearDraftClock(room: Room): void {
    const timer = draftTimers.get(room.code);
    if (timer) clearTimeout(timer);
    draftTimers.delete(room.code);
    room.draftDeadline = undefined;
  }

  function clearGrace(code: string, playerId: string): void {
    const key = `${code}:${playerId}`;
    const timer = graceTimers.get(key);
    if (timer) clearTimeout(timer);
    graceTimers.delete(key);
  }

  /** Every timer a room code may own, on deletion. */
  function clearRoomClocks(code: string): void {
    const turn = turnTimers.get(code);
    if (turn) clearTimeout(turn.timer);
    turnTimers.delete(code);
    const draft = draftTimers.get(code);
    if (draft) clearTimeout(draft);
    draftTimers.delete(code);
    for (const [key, timer] of graceTimers) {
      if (key.startsWith(`${code}:`)) {
        clearTimeout(timer);
        graceTimers.delete(key);
      }
    }
    for (const key of idleStrikes.keys()) if (key.startsWith(`${code}:`)) idleStrikes.delete(key);
    clearNullifyTimer(code);
    clearBotTimer(code);
  }

  clocksByServer.set(io, {
    sync(room) {
      if (room.untimed) {
        clearDraftClock(room);
        clearTurnClock(room);
        return;
      }
      if (room.phase === "draft") {
        if (!draftTimers.has(room.code)) {
          room.draftDeadline = Date.now() + draftTimeoutMs;
          draftTimers.set(
            room.code,
            later(draftTimeoutMs, () => onDraftTimeout(room.code)),
          );
        }
      } else {
        clearDraftClock(room);
      }

      const match = room.match;
      const live = room.phase === "playing" && match?.status === "in_progress" && !match.pendingSkill;
      const current = live ? match.players[match.currentTurnIndex] : undefined;
      if (!match || !current || isBotSeat(room, current.id)) {
        clearTurnClock(room);
        return;
      }
      const key = turnKey(match);
      if (turnTimers.get(room.code)?.key === key) return;
      clearTurnClock(room);
      room.turnDeadline = Date.now() + turnTimeoutMs;
      turnTimers.set(room.code, { key, timer: later(turnTimeoutMs, () => onTurnTimeout(room.code, key)) });
    },
  });

  function onMatchStarted(room: Room): void {
    if (!room.bot) void establishedAtStart(io, room);
    broadcastMatchState(io, room);
    maybeScheduleBotTurn(io, room, botDelayMs);
  }

  /** Broadcast, quest events, and match:ended after any server-driven match change. */
  async function afterTransition(room: Room, prevMatch: MatchState, reason?: MatchEndReason): Promise<void> {
    const nextMatch = room.match; // this change's own result, see "match end"
    broadcastMatchState(io, room);
    // A forfeit by the last awaited responder resolves the open skill (forfeitPlayer passes for them).
    const pending = prevMatch.pendingSkill;
    const caster = nextMatch?.players.find((p) => p.id === pending?.playerId);
    if (pending && !nextMatch?.pendingSkill && caster && !caster.forfeited) {
      clearNullifyTimer(room.code);
      await announceSkillPlayed(io, room, pending);
    }
    if (nextMatch) await processQuestEvents(io, room, prevMatch, nextMatch);
    if (nextMatch?.status === "finished" && prevMatch.status !== "finished") {
      await finishMatch(io, room, nextMatch, reason);
      // A seat still inside its grace may come back to the result (sweepRooms deletes the room later).
      const awaited = room.players.some((p) => graceTimers.has(`${room.code}:${p.playerId}`));
      clearRoomClocks(room.code);
      if (!hasConnectedHuman(room) && !awaited) deleteRoom(room.code);
      return;
    }
    maybeScheduleBotTurn(io, room, botDelayMs);
  }

  async function onDraftTimeout(code: string): Promise<void> {
    draftTimers.delete(code);
    const room = getRoom(code);
    if (!room || room.phase !== "draft") return;
    // Nobody left at the table: no ghost match. Grace expiry drops the seats; a resume re-arms the clock.
    if (!hasConnectedHuman(room)) return;
    // A banned seat is dropped. A seat that is away keeps its reconnect grace:
    // it gets a board like everyone else, and forfeits only if the grace runs out.
    for (const playerId of await bannedSeats(room)) await evictSeat(code, playerId);
    if (getRoom(code) !== room || room.phase !== "draft") return;
    autoArrangeMissingBoards(room, rng);
    const started = await maybeStartMatch(room, startOpts);
    broadcastLobby(io, room);
    if (started) onMatchStarted(room);
  }

  async function onTurnTimeout(code: string, key: string): Promise<void> {
    turnTimers.delete(code);
    const room = getRoom(code);
    const match = room?.match;
    if (!room || !match || room.phase !== "playing" || match.status !== "in_progress" || match.pendingSkill) return;
    if (turnKey(match) !== key) return;
    room.turnDeadline = undefined;

    const current = match.players[match.currentTurnIndex]!;
    const strikeKey = `${code}:${current.id}`;
    const strikes = (idleStrikes.get(strikeKey) ?? 0) + 1;
    idleStrikes.set(strikeKey, strikes);
    if (strikes >= MAX_IDLE_TURNS) {
      const forfeit = forfeitSeat(code, current.id);
      if (forfeit) await afterTransition(forfeit.room, forfeit.prevMatch, "forfeit");
      return;
    }

    const taken = new Set([...match.calledNumbers, ...lockedNumbers(match), ...reservedNumbersFor(match, current.id)]);
    const open = Array.from({ length: 25 }, (_, i) => i + 1).filter((n) => !taken.has(n));
    // Never burn the idle player's own unplayed card numbers when anything else is left.
    const cards = new Set((current.loadout ?? []).filter((s) => s.chargesLeft > 0).map(skillNumber));
    const spare = open.filter((n) => !cards.has(n));
    if (spare.length > 0) open.splice(0, open.length, ...spare);
    const result = callNumberInRoom(code, current.id, open[Math.floor(rng() * open.length)]!);
    if (result.ok && result.room) await afterTransition(result.room, match);
  }

  function armGrace(code: string, playerId: string): void {
    clearGrace(code, playerId);
    graceTimers.set(
      `${code}:${playerId}`,
      later(reconnectGraceMs, () => onGraceExpired(code, playerId)),
    );
  }

  async function onGraceExpired(code: string, playerId: string): Promise<void> {
    graceTimers.delete(`${code}:${playerId}`);
    const room = getRoom(code);
    const seat = room?.players.find((p) => p.playerId === playerId);
    if (!room || !seat || seat.connected) return;
    if (room.phase === "lobby" || room.phase === "draft") {
      await applyExit(code, playerId, dropAwaySeat(code, playerId));
      return;
    }
    const forfeit = forfeitSeat(code, playerId);
    if (forfeit) await afterTransition(forfeit.room, forfeit.prevMatch, "forfeit");
  }

  async function applyExit(code: string, playerId: string, result: ExitResult): Promise<void> {
    const room = result.room;
    if (!room) {
      clearRoomClocks(code);
      return;
    }
    if (result.awaitingReconnect) armGrace(code, playerId);
    if (result.prevMatch) {
      await afterTransition(room, result.prevMatch, "forfeit");
    } else if (room.match) {
      broadcastMatchState(io, room);
    }
    broadcastLobby(io, room);
    if (result.draftChanged && (await maybeStartMatch(room, startOpts))) {
      broadcastLobby(io, room);
      onMatchStarted(room);
    }
    if (room.autoStart && room.phase === "lobby" && getRoom(code) === room) settleQuickLobby(code);
  }

  async function handleExit(code: string, playerId: string, kind: ExitKind): Promise<void> {
    await applyExit(code, playerId, exitRoom(code, playerId, kind));
  }

  /** Whether the socket still owes play to its room: seated in an unfinished room and not forfeited. */
  function holdsLiveSeat(socket: RealtimeSocket): boolean {
    const { roomCode, playerId } = socket.data;
    const room = roomCode ? getRoom(roomCode) : undefined;
    if (!room || room.phase === "finished" || !playerId) return false;
    const forfeited = room.match?.players.find((p) => p.id === playerId)?.forfeited === true;
    return room.players.some((p) => p.playerId === playerId) && !forfeited;
  }

  /**
   * Before taking a new seat (or another account): a socket still seated in an
   * unfinished room must resume or leave it first; a finished room is released
   * automatically.
   */
  async function releaseFinishedRoom(socket: RealtimeSocket): Promise<void> {
    const { roomCode, playerId } = socket.data;
    if (!roomCode || !playerId) return;
    if (holdsLiveSeat(socket)) throw serverError("ALREADY_IN_ROOM", `Already seated in room ${roomCode}`);
    const seated = getRoom(roomCode)?.players.some((p) => p.playerId === playerId);
    clearSocketRoom(socket);
    if (seated) await handleExit(roomCode, playerId, "leave");
  }

  /** Every socket on this seat (but `keep`) stops following its room, told why when `notice` is given. */
  function detachSeat(playerId: string, keep?: RealtimeSocket, notice?: ErrorCode): void {
    for (const id of io.sockets.adapter.rooms.get(playerChannel(playerId)) ?? []) {
      const other = io.sockets.sockets.get(id);
      if (!other || other === keep) continue;
      if (notice) other.emit("session:notice", { code: notice });
      clearSocketRoom(other);
    }
  }

  /** Takes a banned seat out of a room before its match. */
  async function evictSeat(code: string, playerId: string): Promise<void> {
    detachSeat(playerId, undefined, "BANNED");
    clearGrace(code, playerId);
    await handleExit(code, playerId, "leave");
  }

  /** The room's seats whose account is banned: a ban keeps them out of the next match. */
  async function bannedSeats(room: Room): Promise<string[]> {
    const banned = await Promise.all(room.players.map((p) => (p.accountId ? identity.isBanned(p.accountId) : false)));
    return room.players.filter((_, i) => banned[i]).map((p) => p.playerId);
  }

  /** A waiting Quick Match room that re-opened or regained a player joins any other waiting room of its kind. */
  function settleQuickLobby(code: string): void {
    const merged = mergeQuickLobby(code);
    if (!merged) return;
    const into = merged.into.code;
    for (const playerId of merged.moved) {
      for (const id of io.sockets.adapter.rooms.get(playerChannel(playerId)) ?? []) {
        const moving = io.sockets.sockets.get(id);
        if (!moving) continue;
        moving.leave(roomChannel(code));
        moving.join(roomChannel(into));
        moving.data.roomCode = into;
      }
    }
    const left = getRoom(code);
    if (left) broadcastLobby(io, left);
    else clearRoomClocks(code);
    broadcastLobby(io, merged.into);
  }

  return {
    idleStrikes,
    clearGrace,
    clearRoomClocks,
    onMatchStarted,
    handleExit,
    holdsLiveSeat,
    releaseFinishedRoom,
    detachSeat,
    evictSeat,
    bannedSeats,
    settleQuickLobby,
  };
}
