/** Seats and the pre-match room: create/join/resume/list/quick/bot, loadout, leave, rematch and the draft. */

import type {
  DraftSubmitPayload,
  EmptyAckData,
  LoadoutSetPayload,
  LobbyAckData,
  RoomCreateBotPayload,
  RoomCreatePayload,
  RoomJoinPayload,
  RoomJoinedAckData,
  RoomListAckData,
  RoomQuickPayload,
  RoomResumePayload,
} from "@thebingofi/protocol";
import { setBounded } from "../../boundedMap.ts";
import { serverError } from "../../errors.ts";
import { validateNickname } from "../../social/nickname.ts";
import { broadcastLobby, broadcastMatchState, syncClocks } from "../matchFlow.ts";
import {
  assertCanSetLoadout,
  createBotRoom,
  createRoom,
  getRoom,
  joinRoom,
  listJoinableRooms,
  quickMatch,
  rematchRoom,
  resumeSeat,
  setPlayerLoadout,
  startDraft,
  submitBoard,
} from "../rooms.ts";
import { clearSocketRoom, ensureAccountId, joinSocketToRoom, requireSocketRoom, safeHandler } from "../sockets.ts";
import type { RealtimeContext, RealtimeSocket } from "../types.ts";
import {
  validateBotLevel,
  validateIsPublicFlag,
  validateNumbersArray,
  validateOptionalMaxPlayers,
  validateRoomCode,
  validateRoomMode,
  validateRoomSize,
  validateSkillIdsArray,
} from "../validate.ts";
import { lobbyView, roomSummaryView } from "../views.ts";

export function roomHandlers(ctx: RealtimeContext): (socket: RealtimeSocket) => void {
  const { io, identity, verifyLoadout, startOpts, seatNames, assertNotBanned } = ctx;
  const {
    releaseFinishedRoom,
    detachSeat,
    clearGrace,
    settleQuickLobby,
    handleExit,
    clearRoomClocks,
    evictSeat,
    bannedSeats,
    onMatchStarted,
  } = ctx.lifecycle;
  return (socket) => {
    socket.on(
      "room:create",
      safeHandler<RoomCreatePayload, RoomJoinedAckData>(async (payload, ack) => {
        const nickname = validateNickname(payload?.nickname);
        const mode = validateRoomMode(payload?.mode);
        if (mode === "standard" && !verifyLoadout) {
          throw serverError("CHAIN_UNAVAILABLE", 'Chain not configured - "standard" mode unavailable');
        }
        const maxPlayers = validateOptionalMaxPlayers(payload?.maxPlayers);
        const visibility = validateIsPublicFlag(payload?.isPublic) ? "public" : "private";
        await releaseFinishedRoom(socket);
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        const { room, playerId } = createRoom(await identity.nicknameFor(accountId, nickname), accountId, {
          mode,
          maxPlayers,
          visibility,
          wallet: socket.data.walletAddress,
        });
        joinSocketToRoom(socket, room.code, playerId);
        setBounded(seatNames, accountId, nickname);
        syncClocks(io, room); // so the ack already carries a fresh draft deadline
        ack({ ok: true, code: room.code, playerId, view: lobbyView(room) });
      }),
    );

    socket.on(
      "room:join",
      safeHandler<RoomJoinPayload, RoomJoinedAckData>(async (payload, ack) => {
        const code = validateRoomCode(payload?.code);
        const nickname = validateNickname(payload?.nickname);
        await releaseFinishedRoom(socket);
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        const shown = await identity.nicknameFor(accountId, nickname);
        const { room, playerId } = joinRoom(code, shown, accountId, { wallet: socket.data.walletAddress });
        joinSocketToRoom(socket, room.code, playerId);
        setBounded(seatNames, accountId, nickname);
        syncClocks(io, room); // so the ack already carries a fresh draft deadline
        ack({ ok: true, code: room.code, playerId, view: lobbyView(room) });
        broadcastLobby(io, room);
      }),
    );

    socket.on(
      "room:resume",
      safeHandler<RoomResumePayload, RoomJoinedAckData>(async (payload, ack) => {
        const accountId = socket.data.accountId;
        if (accountId) await assertNotBanned(accountId);
        const code = typeof payload?.code === "string" ? validateRoomCode(payload.code) : undefined;
        const seat = accountId ? resumeSeat(accountId, code) : undefined;
        if (!seat) throw serverError("NOT_IN_ROOM", "No match to resume");
        const { playerId } = seat;
        if (socket.data.roomCode && socket.data.roomCode !== seat.room.code) await releaseFinishedRoom(socket);
        // Another socket (an old tab, a not-yet-timed-out connection) loses the seat.
        detachSeat(playerId, socket, "SEAT_MOVED");
        clearGrace(seat.room.code, playerId);
        joinSocketToRoom(socket, seat.room.code, playerId);
        // A Quick Match player back in a waiting room pairs up with anyone queued meanwhile.
        settleQuickLobby(seat.room.code);
        const room = getRoom(socket.data.roomCode ?? seat.room.code) ?? seat.room;
        syncClocks(io, room); // so the ack already carries a fresh draft deadline
        ack({ ok: true, code: room.code, playerId, view: lobbyView(room) });
        broadcastLobby(io, room);
        if (room.match) broadcastMatchState(io, room);
      }),
    );

    socket.on(
      "room:list",
      safeHandler<EmptyAckData, RoomListAckData>((_payload, ack) => {
        ack({ ok: true, rooms: listJoinableRooms().map(roomSummaryView) });
      }),
    );

    socket.on(
      "room:quick",
      safeHandler<RoomQuickPayload, RoomJoinedAckData>(async (payload, ack) => {
        const nickname = validateNickname(payload?.nickname);
        const size = validateRoomSize(payload?.size);
        const mode = validateRoomMode(payload?.mode);
        if (mode === "standard" && !verifyLoadout) {
          throw serverError("CHAIN_UNAVAILABLE", 'Chain not configured - "standard" mode unavailable');
        }
        await releaseFinishedRoom(socket);
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        const { room, playerId } = quickMatch(await identity.nicknameFor(accountId, nickname), size, accountId, {
          wallet: socket.data.walletAddress,
          mode,
        });
        joinSocketToRoom(socket, room.code, playerId);
        setBounded(seatNames, accountId, nickname);
        syncClocks(io, room); // so the ack already carries a fresh draft deadline
        ack({ ok: true, code: room.code, playerId, view: lobbyView(room) });
        // Only broadcast when this call actually JOINED an existing room
        // (mirrors room:join) - quickMatch's other branch just created a
        // brand new room with this caller as its only player, same as
        // room:create, which also doesn't broadcast (nobody else to tell).
        if (room.players.length > 1) broadcastLobby(io, room);
      }),
    );

    socket.on(
      "room:createBot",
      safeHandler<RoomCreateBotPayload, RoomJoinedAckData>(async (payload, ack) => {
        const nickname = validateNickname(payload?.nickname);
        const level = validateBotLevel(payload?.level);
        const mode = validateRoomMode(payload?.mode);
        await releaseFinishedRoom(socket);
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        const shown = await identity.nicknameFor(accountId, nickname);
        const { room, playerId } = await createBotRoom(shown, level, accountId, {
          mode,
          wallet: socket.data.walletAddress,
          tutorial: payload?.tutorial === true,
        });
        joinSocketToRoom(socket, room.code, playerId);
        setBounded(seatNames, accountId, nickname);
        syncClocks(io, room); // so the ack already carries a fresh draft deadline
        ack({ ok: true, code: room.code, playerId, view: lobbyView(room) });
        broadcastLobby(io, room);
      }),
    );

    socket.on(
      "loadout:set",
      safeHandler<LoadoutSetPayload, LobbyAckData>(async (payload, ack) => {
        const ctx = requireSocketRoom(socket);
        const skillIds = validateSkillIdsArray(payload?.skillIds);

        const room = getRoom(ctx.roomCode);
        if (!room) throw serverError("ROOM_NOT_FOUND", `Room ${ctx.roomCode} not found`);

        const player = assertCanSetLoadout(room, ctx.playerId);
        if (!verifyLoadout) {
          throw serverError("CHAIN_UNAVAILABLE", 'Chain not configured - "standard" mode unavailable');
        }

        const verification = await verifyLoadout(player.wallet!, skillIds);
        // The room may have moved on while the chain answered (e.g. the match started).
        if (getRoom(ctx.roomCode) !== room) throw serverError("ROOM_NOT_FOUND", `Room ${ctx.roomCode} not found`);
        assertCanSetLoadout(room, ctx.playerId);
        if (!verification.valid) {
          ack({ ok: false, error: verification.reason, code: verification.code });
          return;
        }

        setPlayerLoadout(room, ctx.playerId, skillIds);
        ack({ ok: true, view: lobbyView(room) });
        broadcastLobby(io, room);
      }),
    );

    socket.on(
      "room:leave",
      safeHandler<EmptyAckData, EmptyAckData>(async (_payload, ack) => {
        const ctx = requireSocketRoom(socket);
        clearSocketRoom(socket);
        ack({ ok: true });
        await handleExit(ctx.roomCode, ctx.playerId, "leave");
      }),
    );

    socket.on(
      "room:rematch",
      safeHandler<EmptyAckData, LobbyAckData>(async (_payload, ack) => {
        const ctx = requireSocketRoom(socket);
        if (socket.data.accountId) await assertNotBanned(socket.data.accountId);
        const before = getRoom(ctx.roomCode);
        const finished = before?.phase === "finished";
        const seats = before?.players.map((p) => p.playerId) ?? [];
        const room = rematchRoom(ctx.roomCode, ctx.playerId);
        if (finished) {
          // A fresh match: no idle strikes or timers carried over from the last one.
          clearRoomClocks(room.code);
          // A seat dropped from the rematch (gone, or seated elsewhere) stops following this room.
          for (const id of seats) if (!room.players.some((p) => p.playerId === id)) detachSeat(id);
        }
        ack({ ok: true, view: lobbyView(room) });
        broadcastLobby(io, room);
      }),
    );

    socket.on(
      "draft:start",
      safeHandler<EmptyAckData, LobbyAckData>(async (_payload, ack) => {
        const ctx = requireSocketRoom(socket);
        if (socket.data.accountId && (await identity.isBanned(socket.data.accountId))) {
          // Out of the room, so host passes on and the others can still play.
          if (getRoom(ctx.roomCode)?.phase === "lobby") await evictSeat(ctx.roomCode, ctx.playerId);
          throw serverError("BANNED", "This account is suspended");
        }
        const room = startDraft(ctx.roomCode, ctx.playerId);
        for (const playerId of await bannedSeats(room)) await evictSeat(room.code, playerId);
        ack({ ok: true, view: lobbyView(room) });
        broadcastLobby(io, room);
      }),
    );

    socket.on(
      "draft:submit",
      safeHandler<DraftSubmitPayload, LobbyAckData>(async (payload, ack) => {
        const ctx = requireSocketRoom(socket);
        const numbers = validateNumbersArray(payload?.numbers);
        if (socket.data.accountId && (await identity.isBanned(socket.data.accountId))) {
          if (getRoom(ctx.roomCode)?.phase === "draft") await evictSeat(ctx.roomCode, ctx.playerId);
          throw serverError("BANNED", "This account is suspended");
        }
        const wasPlaying = getRoom(ctx.roomCode)?.phase === "playing";
        const room = await submitBoard(ctx.roomCode, ctx.playerId, numbers, startOpts);
        ack({ ok: true, view: lobbyView(room) });
        broadcastLobby(io, room);
        if (room.phase === "playing" && !wasPlaying) onMatchStarted(room);
      }),
    );
  };
}
