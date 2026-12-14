/**
 * Server-driven match flow: the broadcasts (which keep the clocks and the bot
 * in step), the Nullify window timer, and VS Bot turns and answers.
 */

import { botShouldNullify, pickBotSkill, pickCall } from "@thebingofi/engine/bot";
import {
  countCompletedLinesForPlayer,
  lockedNumbers,
  NULLIFY,
  reservedNumbersFor,
  skillNumber,
  type MatchState,
  type PendingSkill,
} from "@thebingofi/engine";
import { finishMatch } from "./matchEnd.ts";
import { emitQuestEventWithCards, processQuestEvents } from "./progress.ts";
import { callNumberInRoom, getRoom, respondToSkillInRoom, type Room, useSkillInRoom } from "./rooms.ts";
import { roomChannel } from "./sockets.ts";
import type { RealtimeServer } from "./types.ts";
import { lobbyView, matchViewFor } from "./views.ts";

/** How long a Nullify window stays open before every still-`awaiting` opponent auto-passes - see armNullifyTimer. Override via opts.nullifyTimeoutMs (tests use a much smaller value). */
export const DEFAULT_NULLIFY_TIMEOUT_MS = 15_000;
/** How long the server waits before playing a VS Bot's turn (docs/gameplay.mdx) - just enough to feel like a "thinking" opponent rather than instant. Override via opts.botDelayMs (tests use 0). */
export const DEFAULT_BOT_DELAY_MS = 700;

// -- broadcasts ---------------------------------------------------------

export function broadcastLobby(io: RealtimeServer, room: Room): void {
  syncClocks(io, room);
  io.to(roomChannel(room.code)).emit("room:state", lobbyView(room));
}

/** match:state is per-viewer (own board only), so it can't be a single room-wide emit. */
export function broadcastMatchState(io: RealtimeServer, room: Room): void {
  syncClocks(io, room);
  const socketIds = io.sockets.adapter.rooms.get(roomChannel(room.code));
  if (!socketIds) return;

  for (const socketId of socketIds) {
    const socket = io.sockets.sockets.get(socketId);
    const playerId = socket?.data.playerId;
    if (!socket || !playerId) continue;

    const view = matchViewFor(room, playerId);
    if (view) socket.emit("match:state", view);
  }
  driveBot(io, room);
}

// -- clocks ------------------------------------------------------------
//
// Turn, draft and reconnect-grace timers. broadcastLobby/broadcastMatchState
// sync them on every state change, so no handler can forget to; the expiry
// actions live in lifecycle.ts (they need the server's options).

export interface Clocks {
  sync(room: Room): void;
}

export const clocksByServer = new WeakMap<RealtimeServer, Clocks>();

export function syncClocks(io: RealtimeServer, room: Room): void {
  clocksByServer.get(io)?.sync(room);
}

// -- skills (in-match) ---------------------------------------------------
//
// useSkill/respondToSkill (via rooms.ts's useSkillInRoom/respondToSkillInRoom)
// live behind the skill:use/skill:respond socket handlers below. A
// nullifiable skill use opens a Nullify window (MatchState.pendingSkill,
// see engine/skills.ts) that every capable opponent can act on via
// skill:respond - this section also owns the server-side timeout that
// auto-passes for whoever hasn't answered once the window expires, so a
// silent/AFK opponent can never stall a match indefinitely.
//
// One timer per room code (never per-skill) is enough: a room can only ever
// have one skill pending at a time (useSkill/respondToSkill both reject
// while one already is), so a fresh arm always first clears whatever was
// there before.

const nullifyTimers = new Map<string, NodeJS.Timeout>();

export function logTimerError(err: unknown): void {
  console.error("[realtime] timer callback failed:", err);
}

export function clearNullifyTimer(code: string): void {
  const timer = nullifyTimers.get(code);
  if (timer) {
    clearTimeout(timer);
    nullifyTimers.delete(code);
  }
}

export function armNullifyTimer(io: RealtimeServer, code: string, timeoutMs: number): void {
  clearNullifyTimer(code);
  const timer = setTimeout(() => void autoPassNullify(io, code).catch(logTimerError), timeoutMs);
  timer.unref?.(); // never keep the process alive just for a pending Nullify window
  nullifyTimers.set(code, timer);
}

/** Broadcasts a resolved (non-Nullified) skill's aftermath: updated match:state, skill:resolved, the skill_used quest event, whatever eventsFromCall derives from the prev->next transition (line completions, a win), and match:ended if it just finished. Shared by all three ways a skill can resolve without being Nullified: no capable opponent / CELL_SWAP (immediate, in the skill:use handler), every awaiting opponent passed (skill:respond), and the Nullify window timing out (autoPassNullify). */
export async function announceSkillResolved(
  io: RealtimeServer,
  room: Room,
  prevMatch: MatchState,
  nextMatch: MatchState,
  pending: Pick<PendingSkill, "playerId" | "effectType">,
): Promise<void> {
  await announceSkillPlayed(io, room, pending);
  await processQuestEvents(io, room, prevMatch, nextMatch);
  await finishMatch(io, room, nextMatch);
}

/** skill:resolved (not Nullified) plus the caster's skill_used quest event - also used when a forfeit closes the window (afterTransition). */
export async function announceSkillPlayed(
  io: RealtimeServer,
  room: Room,
  pending: Pick<PendingSkill, "playerId" | "effectType">,
): Promise<void> {
  io.to(roomChannel(room.code)).emit("skill:resolved", {
    playerId: pending.playerId,
    effectType: pending.effectType,
    nullified: false,
  });
  // pending.playerId is the ephemeral room seat id (public, fine for the
  // broadcast above) - map to accountId before recording quest progress,
  // same as processQuestEvents (see accountIdFor's doc).
  const seat = room.players.find((p) => p.playerId === pending.playerId);
  if (seat?.accountId) {
    await emitQuestEventWithCards(
      io,
      { type: "skill_used", playerId: seat.accountId, effectType: pending.effectType },
      { nickname: seat.nickname, wallet: seat.wallet },
    ).catch((err: unknown) => console.error("[realtime] skill_used quest event failed:", err));
  }
}

/** Fires once a room's Nullify window (see armNullifyTimer) expires: every opponent still in `awaiting` auto-passes, in order - respondToSkill only needs each id to still be in the (shrinking) awaiting list, which holds regardless of order since every id here started out in it exactly once. */
async function autoPassNullify(io: RealtimeServer, code: string): Promise<void> {
  nullifyTimers.delete(code);
  const room = getRoom(code);
  const pending = room?.match?.pendingSkill;
  if (!room || !pending) return;

  const prevMatch = room.match!;
  let result: ReturnType<typeof respondToSkillInRoom> = { ok: true, room };
  for (const playerId of pending.awaiting) {
    if (!result.ok || !result.room) break;
    result = respondToSkillInRoom(code, playerId, false);
  }
  if (!result.ok || !result.room) return; // unreachable in practice: every id in `awaiting` was valid when the window opened

  const updatedRoom = result.room;
  broadcastMatchState(io, updatedRoom);
  await announceSkillResolved(io, updatedRoom, prevMatch, updatedRoom.match!, pending);
}

// -- bot (VS Bot turns, docs/gameplay.mdx) ----------------------------------
//
// A VS Bot room (room.bot set, see rooms.ts's createBotRoom) may be casual or
// standard; in standard the bot also plays its own skills and answers Nullify
// windows (see playBotTurn). Every place a human's call could hand the turn
// to the bot (draft:submit completing the match, match:call itself) calls
// maybeScheduleBotTurn, which is a no-op unless it's actually the bot's
// turn right now. One timer per room code is enough for the same reason
// nullifyTimers is: a room only ever has one bot, and scheduling always
// clears whatever timer was there before.

const botTimers = new Map<string, NodeJS.Timeout>();

/** Clears a room's scheduled bot turn, if any - called both when a fresh turn is (re-)scheduled and when a bot room goes away (see exitRoom's docs on why a bot room is deleted outright rather than lingering). */
export function clearBotTimer(code: string): void {
  const timer = botTimers.get(code);
  if (timer) {
    clearTimeout(timer);
    botTimers.delete(code);
  }
}

/** True iff `room` currently needs a bot turn scheduled: it has a bot, a match in progress, and it's that bot's turn right now. */
function isBotsTurn(room: Room): boolean {
  if (!room.bot || room.phase !== "playing" || !room.match || room.match.status !== "in_progress") {
    return false;
  }
  return !room.match.pendingSkill && room.match.players[room.match.currentTurnIndex]?.id === room.bot.playerId;
}

export function maybeScheduleBotTurn(io: RealtimeServer, room: Room, delayMs: number): void {
  if (!isBotsTurn(room)) return;
  clearBotTimer(room.code);
  // +/-40% jitter so the bot doesn't answer like a metronome (a 0 delay in tests stays 0).
  const timer = setTimeout(
    () => void playBotTurn(io, room.code, delayMs).catch(logTimerError),
    delayMs * (0.6 + Math.random() * 0.8),
  );
  timer.unref?.(); // never keep the process alive just for a scheduled bot turn
  botTimers.set(room.code, timer);
}

/**
 * Plays the bot's turn: picks a call via bot/bot.ts's pickCall (level +
 * public state only - the bot's own board plus calledNumbers, never an
 * opponent's board, see bot/bot.ts's fairness doc) and runs it through
 * EXACTLY the same path a human's match:call takes (callNumberInRoom,
 * broadcastMatchState, quest events, match:ended) - the bot is just
 * another player from the engine's point of view. Re-checks isBotsTurn
 * after the lookup in case the room vanished or the turn moved on for some
 * other reason between scheduling and firing (e.g. the human left, which
 * deletes a bot room outright - see rooms.ts's exitRoom).
 */
async function playBotTurn(io: RealtimeServer, code: string, delayMs: number): Promise<void> {
  botTimers.delete(code);
  const room = getRoom(code);
  if (!room || !isBotsTurn(room)) return;

  const bot = room.bot!;
  const prevMatch = room.match!;
  const botPlayer = prevMatch.players[prevMatch.currentTurnIndex]!;
  const ghostNumbers = botPlayer.ghostNumbers ?? [];
  const daubedCells = botPlayer.daubedCells ?? [];

  // Standard mode: a skill first, when one finishes a line now. Whatever it
  // leads to (a Nullify window, a bonus call) re-enters through driveBot.
  const self = { board: botPlayer.board, loadout: botPlayer.loadout ?? [], daubedCells, ghostNumbers };
  const move = pickBotSkill(self, prevMatch.calledNumbers, bot.level, Math.random, lockedNumbers(prevMatch));
  const used = move && useSkillInRoom(code, bot.playerId, move.effectType, move.args);
  if (move && used?.ok && used.room) {
    const next = used.room.match!;
    broadcastMatchState(io, used.room);
    if (next.pendingSkill) {
      io.to(roomChannel(code)).emit("skill:pending", {
        playerId: bot.playerId,
        effectType: move.effectType,
        awaiting: next.pendingSkill.awaiting,
      });
      armNullifyTimer(io, code, botConfigByServer.get(io)?.nullifyTimeoutMs ?? DEFAULT_NULLIFY_TIMEOUT_MS);
      return;
    }
    await announceSkillResolved(io, used.room, prevMatch, next, {
      playerId: bot.playerId,
      effectType: move.effectType,
    });
    return;
  }

  const ownMarks = [...ghostNumbers, ...daubedCells.map((i) => botPlayer.board[i]!)];
  // Ghost-locked numbers and the human's unplayed card numbers are off limits
  // for the bot too, but not marked on its board; its own card numbers are
  // kept for its cards (like the idle auto-call, onTurnTimeout).
  const number = pickCall(botPlayer.board, prevMatch.calledNumbers, bot.level, Math.random, ownMarks, {
    excluded: [...lockedNumbers(prevMatch), ...reservedNumbersFor(prevMatch, bot.playerId)],
    avoid: (botPlayer.loadout ?? []).filter((s) => s.chargesLeft > 0 && s.effectType !== NULLIFY).map(skillNumber),
  });

  const result = callNumberInRoom(code, bot.playerId, number);
  if (!result.ok || !result.room) return; // unreachable in practice: pickCall only ever returns a legal, uncalled number

  const updatedRoom = result.room;
  const nextMatch = updatedRoom.match!; // this call's own result, see "match end"
  broadcastMatchState(io, updatedRoom);
  await processQuestEvents(io, updatedRoom, prevMatch, nextMatch);

  if (nextMatch.status === "finished") {
    await finishMatch(io, updatedRoom, nextMatch);
    return;
  }

  maybeScheduleBotTurn(io, updatedRoom, delayMs); // defensive - never actually the bot's turn again immediately in a 2-player match, but harmless if it ever were
}

/** Per-server bot pacing, so module-level helpers (driveBot) can schedule without threading options through. */
export const botConfigByServer = new WeakMap<RealtimeServer, { delayMs: number; nullifyTimeoutMs: number }>();

/**
 * After every match:state broadcast: queue whatever the bot owes next - its
 * turn (calls, a skill, a Double Call's bonus call) or its answer to an open
 * Nullify window. Rescheduling just restarts the short delay, so calling this
 * repeatedly is harmless.
 */
function driveBot(io: RealtimeServer, room: Room): void {
  const bot = room.bot;
  const pending = room.match?.pendingSkill;
  const delayMs = botConfigByServer.get(io)?.delayMs ?? DEFAULT_BOT_DELAY_MS;
  if (!bot || room.phase !== "playing" || room.match?.status !== "in_progress") return;
  if (pending?.awaiting.includes(bot.playerId)) {
    clearBotTimer(room.code);
    const timer = setTimeout(() => void playBotResponse(io, room.code).catch(logTimerError), delayMs);
    timer.unref?.();
    botTimers.set(room.code, timer);
    return;
  }
  maybeScheduleBotTurn(io, room, delayMs);
}

/** The bot answers a rival's Nullify window: it spends Nullify only once that rival has 3+ lines (public counts). */
async function playBotResponse(io: RealtimeServer, code: string): Promise<void> {
  botTimers.delete(code);
  const room = getRoom(code);
  const prevMatch = room?.match;
  const pending = prevMatch?.pendingSkill;
  if (!room?.bot || !prevMatch || !pending?.awaiting.includes(room.bot.playerId)) return;

  const caster = prevMatch.players.find((p) => p.id === pending.playerId)!;
  const casterLines = countCompletedLinesForPlayer(
    caster.board,
    new Set(prevMatch.calledNumbers),
    new Set(caster.ghostNumbers ?? []),
    caster.daubedCells ?? [],
  );
  const nullify = botShouldNullify(casterLines, room.bot.level, Math.random);
  const result = respondToSkillInRoom(code, room.bot.playerId, nullify);
  if (!result.ok || !result.room) return;
  broadcastMatchState(io, result.room);
  await settleSkillResponse(io, result.room, prevMatch, pending, room.bot.playerId, nullify);
}

/** Once a Nullify window closes after a response (human skill:respond or the bot): announce a Nullify, or resolve the skill. No-op while others still have to answer. */
export async function settleSkillResponse(
  io: RealtimeServer,
  room: Room,
  prevMatch: MatchState,
  pending: PendingSkill,
  responderId: string,
  nullify: boolean,
): Promise<void> {
  const nextMatch = room.match!; // the response's own result, see "match end"
  if (nextMatch.pendingSkill) return;
  clearNullifyTimer(room.code);

  if (nullify) {
    io.to(roomChannel(room.code)).emit("skill:resolved", {
      playerId: pending.playerId,
      effectType: pending.effectType,
      nullified: true,
      nullifiedBy: responderId,
    });
    const seat = room.players.find((p) => p.playerId === responderId);
    if (seat?.accountId) {
      await emitQuestEventWithCards(
        io,
        { type: "skill_used", playerId: seat.accountId, effectType: NULLIFY },
        { nickname: seat.nickname, wallet: seat.wallet },
      ).catch((err: unknown) => console.error("[realtime] skill_used quest event failed:", err));
    }
    // Nullify marks its own number, which can finish lines - and the match - like any call.
    await processQuestEvents(io, room, prevMatch, nextMatch);
    await finishMatch(io, room, nextMatch);
    return;
  }

  await announceSkillResolved(io, room, prevMatch, nextMatch, pending);
}
