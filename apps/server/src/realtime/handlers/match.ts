/** In-match moves: match:call, skill:use and skill:respond (the Nullify window). */

import type { MatchCallAckData, MatchCallPayload, SkillRespondPayload, SkillUsePayload } from "@thebingofi/protocol";
import { serverError } from "../../errors.ts";
import { finishMatch } from "../matchEnd.ts";
import {
  announceSkillResolved,
  armNullifyTimer,
  broadcastMatchState,
  maybeScheduleBotTurn,
  settleSkillResponse,
  syncClocks,
} from "../matchFlow.ts";
import { processQuestEvents } from "../progress.ts";
import { callNumberInRoom, getRoom, respondToSkillInRoom, useSkillInRoom } from "../rooms.ts";
import { requireSocketRoom, roomChannel, safeHandler } from "../sockets.ts";
import type { RealtimeContext, RealtimeSocket } from "../types.ts";
import {
  validateCalledNumber,
  validateEffectType,
  validateNullifyFlag,
  validateSkillArgsPayload,
} from "../validate.ts";
import { matchViewFor } from "../views.ts";

export function matchHandlers(ctx: RealtimeContext): (socket: RealtimeSocket) => void {
  const { io, nullifyTimeoutMs, botDelayMs } = ctx;
  const { idleStrikes } = ctx.lifecycle;
  return (socket) => {
    socket.on(
      "match:call",
      safeHandler<MatchCallPayload, MatchCallAckData>(async (payload, ack) => {
        const ctx = requireSocketRoom(socket);
        const number = validateCalledNumber(payload?.number);

        const room = getRoom(ctx.roomCode);
        if (!room) throw serverError("ROOM_NOT_FOUND", `Room ${ctx.roomCode} not found`);
        const prevMatch = room.match;

        const result = callNumberInRoom(ctx.roomCode, ctx.playerId, number);
        idleStrikes.delete(`${ctx.roomCode}:${ctx.playerId}`);
        if (!result.ok || !result.room) {
          ack({ ok: false, error: result.error ?? "Unknown error", code: result.code ?? "INTERNAL" });
          return;
        }

        const updatedRoom = result.room;
        syncClocks(io, updatedRoom); // so the ack view carries the restarted (or paused) turn deadline
        const view = matchViewFor(updatedRoom, ctx.playerId);
        if (!view) {
          // Unreachable in practice: callNumberInRoom only succeeds when
          // updatedRoom has a match and ctx.playerId is one of its players,
          // which is exactly what matchViewFor needs to return a view.
          ack({ ok: false, error: "Match state unavailable", code: "INTERNAL" });
          return;
        }
        ack({ ok: true, view });
        broadcastMatchState(io, updatedRoom);

        // This call's own result: the next call can land while the writes below are awaited (see "match end").
        const nextMatch = updatedRoom.match;
        if (prevMatch && nextMatch) {
          await processQuestEvents(io, updatedRoom, prevMatch, nextMatch);
        }

        if (nextMatch?.status === "finished") {
          await finishMatch(io, updatedRoom, nextMatch);
        } else {
          maybeScheduleBotTurn(io, updatedRoom, botDelayMs);
        }
      }),
    );

    socket.on(
      "skill:use",
      safeHandler<SkillUsePayload, MatchCallAckData>(async (payload, ack) => {
        const ctx = requireSocketRoom(socket);
        const effectType = validateEffectType(payload?.effectType);
        const args = validateSkillArgsPayload(payload?.args);

        const room = getRoom(ctx.roomCode);
        if (!room) throw serverError("ROOM_NOT_FOUND", `Room ${ctx.roomCode} not found`);
        const prevMatch = room.match;

        const result = useSkillInRoom(ctx.roomCode, ctx.playerId, effectType, args);
        idleStrikes.delete(`${ctx.roomCode}:${ctx.playerId}`);
        if (!result.ok || !result.room) {
          ack({ ok: false, error: result.error ?? "Unknown error", code: result.code ?? "INTERNAL" });
          return;
        }

        const updatedRoom = result.room;
        syncClocks(io, updatedRoom); // so the ack view carries the restarted (or paused) turn deadline
        const view = matchViewFor(updatedRoom, ctx.playerId);
        if (!view) {
          // Unreachable in practice - see match:call's identical guard above.
          ack({ ok: false, error: "Match state unavailable", code: "INTERNAL" });
          return;
        }
        ack({ ok: true, view });
        broadcastMatchState(io, updatedRoom);

        const nextMatch = updatedRoom.match!;
        if (nextMatch.pendingSkill) {
          // Newly opened Nullify window - broadcast once here; further
          // narrowing of `awaiting` as opponents respond is only observable
          // via match:state (already sent above), not a repeat of this event.
          io.to(roomChannel(ctx.roomCode)).emit("skill:pending", {
            playerId: ctx.playerId,
            effectType,
            awaiting: nextMatch.pendingSkill.awaiting,
          });
          armNullifyTimer(io, ctx.roomCode, nullifyTimeoutMs);
          return;
        }

        // Resolved immediately: no Nullify-capable opponent, or CELL_SWAP
        // (which never opens a window at all - see engine/skills.ts).
        if (prevMatch) {
          await announceSkillResolved(io, updatedRoom, prevMatch, nextMatch, { playerId: ctx.playerId, effectType });
        }
      }),
    );

    socket.on(
      "skill:respond",
      safeHandler<SkillRespondPayload, MatchCallAckData>(async (payload, ack) => {
        const ctx = requireSocketRoom(socket);
        const nullify = validateNullifyFlag(payload?.nullify);

        const room = getRoom(ctx.roomCode);
        if (!room) throw serverError("ROOM_NOT_FOUND", `Room ${ctx.roomCode} not found`);
        const prevMatch = room.match;
        const pending = prevMatch?.pendingSkill;

        const result = respondToSkillInRoom(ctx.roomCode, ctx.playerId, nullify);
        if (!result.ok || !result.room) {
          ack({ ok: false, error: result.error ?? "Unknown error", code: result.code ?? "INTERNAL" });
          return;
        }

        const updatedRoom = result.room;
        syncClocks(io, updatedRoom); // so the ack view carries the restarted (or paused) turn deadline
        const view = matchViewFor(updatedRoom, ctx.playerId);
        if (!view) {
          // Unreachable in practice - see match:call's identical guard above.
          ack({ ok: false, error: "Match state unavailable", code: "INTERNAL" });
          return;
        }
        ack({ ok: true, view });
        broadcastMatchState(io, updatedRoom);

        const nextMatch = updatedRoom.match!;
        if (nextMatch.pendingSkill || !pending || !prevMatch) {
          // Still awaiting other opponents (or, defensively, nothing was
          // actually pending) - nothing resolved yet.
          return;
        }

        await settleSkillResponse(io, updatedRoom, prevMatch, pending, ctx.playerId, nullify);
      }),
    );
  };
}
