/**
 * In-memory room state: lobby -> draft -> playing -> finished.
 *
 * This module owns all room *logic* (creating/joining rooms, starting the
 * draft, submitting boards, calling numbers, leaving/disconnecting) so it
 * can be unit-tested without touching a socket. server.ts is only a thin
 * transport layer on top: it turns Socket.IO events into calls here and
 * turns the results back into acks/broadcasts.
 *
 * The pure game engine (../engine) never sees a Room - it only sees the
 * MatchState that gets built once every player has submitted a board.
 *
 * // ponytail: rooms/matches stay in-memory on purpose (minutes long, tied to
 * live sockets); a server restart loses in-flight matches. Accounts, quests,
 * progression, daily and Plaza persist in Postgres.
 */

import { randomInt, randomUUID } from "node:crypto";
import { arrangeBoard, botLoadout, type Rng } from "@thebingofi/engine/bot";
import {
  type Board,
  type MatchPlayer,
  type MatchState,
  type SkillArgs,
  type SkillInstance,
  callNumber as engineCallNumber,
  createMatch,
  EngineError,
  forfeitPlayer,
  MIN_PLAYERS,
  respondToSkill as engineRespondToSkill,
  useSkill as engineUseSkill,
  validateBoard,
} from "@thebingofi/engine";
import type { ErrorCode, RoomMode, RoomPhase, RoomVisibility } from "@thebingofi/protocol";
import type { Address } from "viem";
import { serverError } from "../errors.ts";

export type { RoomMode, RoomPhase, RoomVisibility };

/** 32^8 ≈ 1.1e12 codes: private rooms can't be found by guessing. */
export const ROOM_CODE_LENGTH = 8;
/** Room capacity ceiling AND default - mirrors engine/match.ts's MAX_PLAYERS (docs/gameplay.mdx: "2–5 players per room"). Individual rooms may set a smaller `maxPlayers` (>= MIN_PLAYERS) via CreateRoomOptions, never larger. */
export const MAX_PLAYERS = 5;

/** Uppercase alphanumeric, no 0/O/1/I to avoid ambiguity when read aloud/typed. */
const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * Which bot (if any) occupies a seat in this room - set once, at
 * creation, by createBotRoom (docs/gameplay.mdx's "VS Bot"). `playerId`
 * matches one entry in `players` (see bot/bot.ts's isBotPlayerId - always
 * `bot:<uuid>`); `level` (1-10) drives bot/bot.ts's pickCall difficulty and
 * is echoed back into quest events (see ../realtime/server.ts) so the bot
 * ladder quests (QuestFilter.minBotLevel) can track it.
 */
export interface RoomBot {
  readonly level: number;
  readonly playerId: string;
  /** Standard-mode VS Bot only: the bot's own starter skills (engine/bot's botLoadout), no NFT behind them. */
  readonly loadout?: readonly SkillInstance[];
}

/**
 * Max skills a loadout may contain - mirrors chain/reader.ts's
 * MAX_LOADOUT_SIZE (CLAUDE.md: "At most 2 skills per loadout"). Kept as its own
 * constant rather than importing chain/reader.ts here so this module stays
 * entirely chain-agnostic (see server.ts's LoadoutVerifier for the DI
 * boundary that actually talks to chain).
 */
export const MAX_LOADOUT_SIZE = 2;

export interface RoomPlayer {
  /** Ephemeral, per-room seat id - fresh randomUUID() every createRoom/joinRoom, used for turn order/board redaction. NEVER used as a persistence key (see accountId below) - see server/API.md's "Identity" section for why. */
  readonly playerId: string;
  nickname: string;
  board?: Board;
  connected: boolean;
  /**
   * Stable account id (../identity/identity.ts) - survives across rooms/
   * matches/reconnects, the key quest progress and (when supplied) the
   * daily leaderboard are recorded against (see api/questStore.ts,
   * api/dailyLeaderboard.ts). Always set for a human player (server.ts
   * resolves one via identity:hello or an automatic anonymous fallback
   * before ever calling createRoom/joinRoom) - absent only for the
   * synthetic VS Bot seat (see createBotRoom), which has no persistent
   * identity of its own.
   */
  readonly accountId?: string;
  /** Linked wallet address (lowercased) - set via wallet:link, see server.ts. */
  wallet?: string;
  /** On-chain-verified loadout (skill token ids) - set via loadout:set, "standard" mode only. */
  loadout?: readonly number[];
}

export interface Room {
  readonly code: string;
  hostId: string;
  readonly mode: RoomMode;
  /** Room capacity, 2-5 (docs/gameplay.mdx's "Create Room: set the player target 2–5") - default MAX_PLAYERS (5). Fixed for the room's lifetime. */
  readonly maxPlayers: number;
  /** Discoverability - see RoomVisibility. Default "private". */
  readonly visibility: RoomVisibility;
  /**
   * Quick-match rooms only (docs/gameplay.mdx): once `players.length` reaches
   * `maxPlayers`, the room advances straight into "draft" without a host
   * action - see joinRoom. Default false (manual rooms always need an
   * explicit draft:start).
   */
  readonly autoStart: boolean;
  /** Set only for a VS Bot room (room:createBot) - see RoomBot. */
  bot?: RoomBot;
  untimed?: boolean;
  players: RoomPlayer[];
  phase: RoomPhase;
  match?: MatchState;
  /** True while match-start loadout resolution is in flight; joins are refused meanwhile. */
  starting?: boolean;
  /** Epoch ms when missing boards get auto-arranged (phase "draft"). Owned by the realtime layer's clock. */
  draftDeadline?: number;
  /** Epoch ms when the current turn auto-calls (phase "playing"). Owned by the realtime layer's clock. */
  turnDeadline?: number;
  /** Last state change, epoch ms - for sweepRooms. */
  updatedAt: number;
  /** Set when the match starts: the id it is recorded under (match_results). */
  matchId?: string;
  /** Epoch ms the match started. */
  matchStartedAt?: number;
  /** Set when the realtime layer starts recording the match's end, so it is recorded and announced once. */
  matchEnding?: boolean;
  /** Set once that end has been recorded and announced (match:ended). Only then may the room play again. */
  matchEnded?: boolean;
}

const rooms = new Map<string, Room>();

function generateRoomCode(): string {
  let code: string;
  do {
    code = Array.from(
      { length: ROOM_CODE_LENGTH },
      () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]!,
    ).join("");
  } while (rooms.has(code));
  return code;
}

function touch(room: Room): void {
  room.updatedAt = Date.now();
}

export function isBotSeat(room: Room, playerId: string): boolean {
  return room.bot?.playerId === playerId;
}

function isForfeited(room: Room, playerId: string): boolean {
  return room.match?.players.find((p) => p.id === playerId)?.forfeited === true;
}

export function hasConnectedHuman(room: Room): boolean {
  return room.players.some((p) => !isBotSeat(room, p.playerId) && p.connected);
}

/** The seat this account still owes play to (lobby/draft/playing, not forfeited), if any. */
export function findActiveSeat(accountId: string): { room: Room; player: RoomPlayer } | undefined {
  // ponytail: linear scan; sweepRooms keeps the map small. Index by account if room counts grow.
  for (const room of rooms.values()) {
    if (room.phase === "finished") continue;
    const player = room.players.find((p) => p.accountId === accountId);
    if (player && !isForfeited(room, player.playerId)) return { room, player };
  }
  return undefined;
}

/** One live seat per account: stops self-play in one room and parallel bot farming. */
function assertNoActiveSeat(accountId: string): void {
  const seat = findActiveSeat(accountId);
  if (seat) throw serverError("ALREADY_IN_ROOM", `Already seated in room ${seat.room.code}`);
}

export function deleteRoom(code: string): void {
  rooms.delete(code);
}

function requireRoom(code: string): Room {
  const room = rooms.get(code);
  if (!room) throw serverError("ROOM_NOT_FOUND", `Room ${code} not found`);
  return room;
}

function requirePlayer(room: Room, playerId: string): RoomPlayer {
  const player = room.players.find((p) => p.playerId === playerId);
  if (!player) throw serverError("UNKNOWN_PLAYER", `Player ${playerId} is not in room ${room.code}`);
  return player;
}

/** Looks up a room by code without throwing. Used for read-only access (views, socket wiring). */
export function getRoom(code: string): Room | undefined {
  return rooms.get(code);
}

/** Back office counts: rooms in lobby/draft/playing and their connected human seats. Read-only. */
export function liveRoomStats(): { rooms: number; players: number } {
  let live = 0;
  let players = 0;
  for (const room of rooms.values()) {
    if (room.phase !== "lobby" && room.phase !== "draft" && room.phase !== "playing") continue;
    live += 1;
    players += room.players.filter((p) => p.connected && !isBotSeat(room, p.playerId)).length;
  }
  return { rooms: live, players };
}

export interface CreateRoomOptions {
  /** Defaults to "casual". */
  readonly mode?: RoomMode;
  /** Wallet already linked on this socket (via wallet:link) before creating the room, if any. */
  readonly wallet?: string;
  /** Room capacity, 2-5. Defaults to MAX_PLAYERS (5). */
  readonly maxPlayers?: number;
  /** Defaults to "private". */
  readonly visibility?: RoomVisibility;
  /** Defaults to false - see Room.autoStart. */
  readonly autoStart?: boolean;
}

function validateMaxPlayers(maxPlayers: number): void {
  if (!Number.isInteger(maxPlayers) || maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS) {
    throw serverError(
      "INVALID_PAYLOAD",
      `maxPlayers must be an integer between ${MIN_PLAYERS} and ${MAX_PLAYERS}, got ${maxPlayers}`,
    );
  }
}

/** Creates a new lobby with `nickname` as the sole player and host. `accountId` is the caller's stable identity (../identity/identity.ts) - server.ts always resolves one (identity:hello or an automatic anonymous fallback) before calling this. */
export function createRoom(
  nickname: string,
  accountId: string,
  opts: CreateRoomOptions = {},
): { room: Room; playerId: string } {
  const maxPlayers = opts.maxPlayers ?? MAX_PLAYERS;
  validateMaxPlayers(maxPlayers);
  assertNoActiveSeat(accountId);

  const playerId = randomUUID();
  const code = generateRoomCode();
  const room: Room = {
    code,
    hostId: playerId,
    mode: opts.mode ?? "casual",
    maxPlayers,
    visibility: opts.visibility ?? "private",
    autoStart: opts.autoStart ?? false,
    players: [{ playerId, accountId, nickname, connected: true, wallet: opts.wallet }],
    phase: "lobby",
    updatedAt: Date.now(),
  };
  rooms.set(code, room);
  return { room, playerId };
}

export interface JoinRoomOptions {
  /** Wallet already linked on this socket (via wallet:link) before joining the room, if any. */
  readonly wallet?: string;
}

/**
 * Joins an existing room. Only allowed while the room is still in its lobby
 * (a newcomer mid-draft would get whatever is left of everyone else's draft
 * clock) and not yet full (room.maxPlayers). If this join
 * fills an autoStart room (docs/gameplay.mdx's Quick Match) while it's still
 * in "lobby", the room advances straight into "draft" - no host action
 * needed, matching room:quick's "start the draft as soon as they fill".
 * `accountId` - see createRoom's doc.
 */
export function joinRoom(
  code: string,
  nickname: string,
  accountId: string,
  opts: JoinRoomOptions = {},
): { room: Room; playerId: string } {
  const room = requireRoom(code);

  if (room.phase !== "lobby") {
    throw serverError("ROOM_ALREADY_STARTED", `Cannot join room ${code}: match already in progress`);
  }
  if (room.starting) {
    throw serverError("ROOM_ALREADY_STARTED", `Cannot join room ${code}: match is starting`);
  }
  if (room.players.length >= room.maxPlayers) {
    throw serverError("ROOM_FULL", `Room ${code} is full`);
  }
  assertNoActiveSeat(accountId);

  const playerId = randomUUID();
  room.players.push({ playerId, accountId, nickname, connected: true, wallet: opts.wallet });
  touch(room);

  if (room.autoStart && room.phase === "lobby" && room.players.length >= room.maxPlayers) {
    room.phase = "draft";
  }

  return { room, playerId };
}

/**
 * Public, joinable rooms for room:list / the Room Browser (docs/gameplay.mdx): "public" visibility, still in "lobby" (draft has already started
 * drafting boards - joining mid-draft would leave a player behind), and
 * with an open seat. Never returns a private room - see views.ts's
 * roomSummaryView for the redaction that keeps players[]/match state out
 * of what's sent back too.
 */
export function listJoinableRooms(): readonly Room[] {
  return [...rooms.values()].filter(
    (room) =>
      room.visibility === "public" &&
      room.phase === "lobby" &&
      room.players.length < room.maxPlayers &&
      hasConnectedHuman(room),
  );
}

export interface QuickMatchOptions {
  /** Wallet already linked on this socket (via wallet:link), if any. */
  readonly wallet?: string;
  /** "standard" queues with skills on, matched only against other standard rooms. Defaults to "casual". */
  readonly mode?: RoomMode;
}

/**
 * Quick Match (docs/gameplay.mdx): joins an existing public, autoStart,
 * still-open room of exactly `size` maxPlayers and the same mode if one
 * exists, otherwise creates a fresh one (host = this caller) - same ack shape
 * as createRoom/joinRoom either way, so callers (server.ts) don't need to
 * branch on which happened. Casual by default; "standard" is the Skills On
 * queue, matched only with other standard rooms.
 */
export function quickMatch(
  nickname: string,
  size: number,
  accountId: string,
  opts: QuickMatchOptions = {},
): { room: Room; playerId: string } {
  validateMaxPlayers(size);
  const mode = opts.mode ?? "casual";

  const existing = [...rooms.values()].find(
    (room) =>
      room.mode === mode &&
      room.visibility === "public" &&
      room.autoStart &&
      room.phase === "lobby" &&
      room.maxPlayers === size &&
      room.players.length < room.maxPlayers &&
      hasConnectedHuman(room),
  );

  if (existing) {
    return joinRoom(existing.code, nickname, accountId, { wallet: opts.wallet });
  }

  return createRoom(nickname, accountId, {
    mode,
    visibility: "public",
    autoStart: true,
    maxPlayers: size,
    wallet: opts.wallet,
  });
}

export interface CreateBotRoomOptions {
  /** Source of randomness for the bot's drafted board (bot/bot.ts's arrangeBoard) - defaults to Math.random. Overridable for deterministic tests. */
  readonly rng?: Rng;
  /** "standard" turns skills on: the human may set a loadout and the bot carries botLoadout(level). Defaults to "casual". */
  readonly mode?: RoomMode;
  /** Wallet already linked on this socket, if any - needed for loadout:set. */
  readonly wallet?: string;
  readonly tutorial?: boolean;
}

/**
 * VS Bot (docs/gameplay.mdx): a private 2-seat room (casual, or standard
 * with skills on) with `nickname`
 * as the human host plus one bot player (id `bot:<uuid>`, nickname
 * `Bot Lv<level>`) at the given difficulty (1-10, see bot/bot.ts's
 * MIN_BOT_LEVEL/MAX_BOT_LEVEL). Skips the lobby entirely - the room starts
 * straight in "draft" ("the match starts instantly") and the bot immediately
 * "submits" a random board via submitBoard (bot/bot.ts's arrangeBoard),
 * same path a human's draft:submit takes. The match itself only actually
 * starts once the human ALSO submits a board (submitBoard's usual "every
 * player has one" gate) - see realtime/server.ts for what schedules the
 * bot's own turns once play begins.
 *
 * `accountId` - the human host's stable identity (see createRoom's doc) -
 * used for the bot-ladder quest events a win against this bot produces
 * (docs/gameplay.mdx). The bot's own RoomPlayer entry deliberately gets no
 * accountId - it has no persistent identity, and its own match_played/
 * match_won events are dropped rather than recorded (see
 * realtime/progress.ts's accountIdFor).
 */
export async function createBotRoom(
  nickname: string,
  level: number,
  accountId: string,
  opts: CreateBotRoomOptions = {},
): Promise<{ room: Room; playerId: string }> {
  if (!Number.isInteger(level) || level < 1 || level > 10) {
    throw serverError("INVALID_BOT_LEVEL", `Bot level must be an integer between 1 and 10, got ${level}`);
  }
  const rng = opts.rng ?? Math.random;

  const mode = opts.mode ?? "casual";
  const { room, playerId } = createRoom(nickname, accountId, {
    mode,
    visibility: "private",
    maxPlayers: 2,
    wallet: opts.wallet,
  });

  const botPlayerId = `bot:${randomUUID()}`;
  room.players.push({ playerId: botPlayerId, nickname: `Bot Lv${level}`, connected: true });
  room.bot = { level, playerId: botPlayerId, loadout: mode === "standard" ? botLoadout(level, rng) : undefined };
  if (opts.tutorial) room.untimed = true;
  room.phase = "draft";

  await submitBoard(room.code, botPlayerId, arrangeBoard(rng));

  return { room, playerId };
}

/** Host goes to a seat that is still here when there is one, so a dropped player can't hold the room hostage. */
function handOverHost(room: Room): void {
  room.hostId = (room.players.find((p) => p.connected && !isBotSeat(room, p.playerId)) ?? room.players[0]!).playerId;
}

/**
 * Removes a player entirely from a room: transfers host if the host left,
 * deletes the room if it's now empty. Used both for an explicit leave
 * during lobby/draft and internally by exitRoom.
 */
export function leaveRoom(code: string, playerId: string): Room | undefined {
  const room = rooms.get(code);
  if (!room) return undefined;

  room.players = room.players.filter((p) => p.playerId !== playerId);
  touch(room);

  if (room.players.length === 0) {
    rooms.delete(code);
    return undefined;
  }

  if (room.hostId === playerId) handOverHost(room);

  if (room.phase === "draft" && room.players.length < MIN_PLAYERS) {
    room.phase = "lobby";
    for (const p of room.players) p.board = undefined;
  }

  return room;
}

/**
 * "Play again" in a room friends joined by code: the SAME room goes back to
 * its lobby - same code, same seats - instead of everyone scattering into
 * fresh rooms. Anyone still seated may trigger it; seats whose player
 * already left are dropped, and the host (handed on if they left) starts the
 * next draft as usual. Quick Match and VS Bot rooms keep their own rematch
 * (a fresh room of the same kind, see the web client). Seats whose account
 * already sits in another live room are dropped too (one live seat per
 * account). A second Play Again on a room that is already back in its lobby
 * just returns that lobby. A finished match whose end is still being recorded
 * is RESULT_PENDING: its record and match:ended read room.match, which a
 * rematch clears.
 */
export function rematchRoom(code: string, playerId: string): Room {
  const room = requireRoom(code);
  if (room.bot || room.autoStart) {
    throw serverError("WRONG_PHASE", "Quick Match and VS Bot rooms rematch by starting a new room");
  }
  const caller = room.players.find((p) => p.playerId === playerId);
  if (room.phase === "lobby" && caller) return room;
  if (room.phase !== "finished") {
    throw serverError("WRONG_PHASE", `Cannot rematch before the match ends (current phase: "${room.phase}")`);
  }
  if (!caller) {
    throw serverError("NOT_IN_ROOM", "You are not seated in this room");
  }
  if (!room.matchEnded) {
    throw serverError("RESULT_PENDING", "The match result is still being recorded; try again in a moment");
  }
  const seatedElsewhere = (p: RoomPlayer): boolean => p.accountId !== undefined && !!findActiveSeat(p.accountId);
  if (seatedElsewhere(caller)) throw serverError("ALREADY_IN_ROOM", "Already seated in another room");
  room.players = room.players.filter((p) => p === caller || (p.connected && !seatedElsewhere(p)));
  if (!room.players.some((p) => p.playerId === room.hostId)) room.hostId = room.players[0]!.playerId;
  for (const p of room.players) p.board = undefined;
  room.phase = "lobby";
  room.match = undefined;
  room.matchId = undefined;
  room.matchStartedAt = undefined;
  room.matchEnding = undefined;
  room.matchEnded = undefined;
  room.turnDeadline = undefined;
  room.draftDeadline = undefined;
  touch(room);
  return room;
}

/** Host-only: moves the room from "lobby" into "draft". Requires >= MIN_PLAYERS. */
export function startDraft(code: string, playerId: string): Room {
  const room = requireRoom(code);

  if (room.hostId !== playerId) {
    throw serverError("NOT_HOST", "Only the host can start the draft phase");
  }
  if (room.phase !== "lobby") {
    throw serverError("WRONG_PHASE", `Cannot start draft from phase "${room.phase}"`);
  }
  if (room.autoStart) {
    throw serverError("WRONG_PHASE", "A Quick Match room starts on its own once it is full");
  }
  if (room.players.length < MIN_PLAYERS) {
    throw serverError(
      "NOT_ENOUGH_PLAYERS",
      `Draft requires at least ${MIN_PLAYERS} players, got ${room.players.length}`,
    );
  }

  room.phase = "draft";
  touch(room);
  return room;
}

export interface SubmitBoardOptions {
  /**
   * Turns a seat's chosen skill ids into SkillInstances at match start,
   * re-checking on-chain ownership for `wallet`. A failure starts that seat
   * without skills rather than leaving the room stuck in draft.
   */
  readonly resolveLoadout?: (wallet: Address | undefined, skillIds: readonly number[]) => Promise<SkillInstance[]>;
  /** Picks who calls first; defaults to Math.random. */
  readonly rng?: Rng;
  /** How long match start waits for the loadouts; a seat still unresolved then starts without skills. */
  readonly resolveTimeoutMs?: number;
}

/** A slow or hung chain read must not hold every seat in the draft (the RPC client alone retries for ~15 s). */
const LOADOUT_RESOLVE_TIMEOUT_MS = 4_000;

/** Records a player's drafted board, then starts the match if every seat has one. */
export async function submitBoard(
  code: string,
  playerId: string,
  numbers: readonly number[],
  opts: SubmitBoardOptions = {},
): Promise<Room> {
  const room = requireRoom(code);

  if (room.phase !== "draft") {
    throw serverError("WRONG_PHASE", `Cannot submit a board outside draft phase (current phase: "${room.phase}")`);
  }

  const player = requirePlayer(room, playerId);

  const validation = validateBoard(numbers);
  if (!validation.valid) {
    throw serverError("INVALID_BOARD", `Invalid board: ${validation.error}`);
  }

  player.board = numbers;
  touch(room);
  await maybeStartMatch(room, opts);
  return room;
}

/** Draft clock ran out: every seat without a board gets a random one. */
export function autoArrangeMissingBoards(room: Room, rng: Rng = Math.random): void {
  for (const p of room.players) {
    if (!p.board) p.board = arrangeBoard(rng);
  }
  touch(room);
}

/**
 * Starts the match once every seat (2+) has a board. Loadouts resolve over the
 * network, so joins are refused meanwhile and seats that left are re-checked
 * afterwards. Returns true if this call started the match.
 */
export async function maybeStartMatch(room: Room, opts: SubmitBoardOptions = {}): Promise<boolean> {
  if (room.phase !== "draft" || room.starting) return false;
  if (room.players.length < MIN_PLAYERS || !room.players.every((p) => p.board)) return false;

  const loadouts: Record<string, readonly SkillInstance[]> = {};
  room.starting = true;
  try {
    const resolve = opts.resolveLoadout;
    const timeoutMs = opts.resolveTimeoutMs ?? LOADOUT_RESOLVE_TIMEOUT_MS;
    // Every seat at once, each bounded: one slow read must not stall the others.
    await Promise.all(
      room.players.map(async (p) => {
        if (!resolve || !p.loadout?.length) return;
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
        });
        try {
          loadouts[p.playerId] = await Promise.race([resolve(p.wallet as Address | undefined, p.loadout), timeout]);
        } catch (err) {
          console.error(`[rooms] loadout resolution failed in ${room.code}; ${p.playerId} starts without skills`, err);
        } finally {
          clearTimeout(timer);
        }
      }),
    );
  } finally {
    room.starting = false;
  }
  if (room.bot?.loadout?.length) loadouts[room.bot.playerId] = room.bot.loadout;

  if (room.mode === "standard") {
    const skills = room.players.map((p) => `${p.nickname}=[${(loadouts[p.playerId] ?? []).map((s) => s.effectType)}]`);
    console.log(`[rooms] ${room.code} starts with skills: ${skills.join(" ")}`);
  }
  if (rooms.get(room.code) !== room || room.phase !== "draft") return false;
  if (room.players.length < MIN_PLAYERS || !room.players.every((p) => p.board)) return false;

  const rng = opts.rng ?? Math.random;
  const matchPlayers: MatchPlayer[] = room.players.map((p) => ({ id: p.playerId, board: p.board! }));
  room.match = createMatch(matchPlayers, {
    loadouts,
    firstTurnIndex: Math.floor(rng() * matchPlayers.length),
  });
  room.matchId = randomUUID();
  room.matchStartedAt = Date.now();
  room.phase = "playing";
  touch(room);
  return true;
}

// -- wallet / loadout ---------------------------------------------------
//
// Wallet linking itself (nonce issuance, signature verification) lives in
// server.ts - it's a socket-level concern (nonce is per-socket, may happen
// before a player has even joined a room) rather than room state. This
// module only owns attaching the *result* (address, verified loadout) to a
// RoomPlayer, plus the invariants around when a loadout may be set.

/** Attaches a linked wallet address to a player already in this room. */
export function setPlayerWallet(room: Room, playerId: string, wallet: string): void {
  const player = requirePlayer(room, playerId);
  player.wallet = wallet;
}

/**
 * Throws unless `playerId` is currently allowed to set/change a loadout in
 * `room`: "standard" mode only, lobby/draft phase only (frozen once "playing"
 * starts - server/API.md's "Room mode & Loadout": "the loadout is frozen once
 * the room moves to playing"), and only after wallet:link. Returns the player
 * so callers (server.ts) don't need a second lookup before calling the async
 * on-chain verifier.
 */
export function assertCanSetLoadout(room: Room, playerId: string): RoomPlayer {
  if (room.mode !== "standard") {
    throw serverError(
      "ROOM_MODE_UNAVAILABLE",
      `loadout:set is only available in "standard" mode rooms (this room is "${room.mode}")`,
    );
  }
  if (room.phase !== "lobby" && room.phase !== "draft") {
    throw serverError("WRONG_PHASE", `Cannot set loadout outside lobby/draft phase (current phase: "${room.phase}")`);
  }
  // Match start has already read every loadout; a later change would be acked but never played.
  if (room.starting) throw serverError("WRONG_PHASE", "Cannot set loadout while the match is starting");
  const player = requirePlayer(room, playerId);
  if (!player.wallet) {
    throw serverError("WALLET_NOT_LINKED", "Wallet must be linked (wallet:link) before setting a loadout");
  }
  return player;
}

/**
 * Records a player's on-chain-verified loadout. Call only after
 * assertCanSetLoadout AND a successful chain verification - this function
 * itself does not re-check either, by design (see server.ts's loadout:set
 * handler, which is the only caller).
 */
export function setPlayerLoadout(room: Room, playerId: string, skillIds: readonly number[]): void {
  const player = requirePlayer(room, playerId);
  player.loadout = skillIds;
}

/**
 * The engine throws `EngineError` (a stable `code` plus an English
 * message); anything else reaching these catch blocks is a genuine bug, so
 * it collapses to INTERNAL rather than inventing a specific reason - same
 * rule realtime/sockets.ts's safeHandler applies to uncaught throws.
 */
function engineErrorCode(err: unknown): ErrorCode {
  return err instanceof EngineError ? (err.code as ErrorCode) : "INTERNAL";
}

function engineErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface CallNumberResult {
  readonly ok: boolean;
  readonly room?: Room;
  readonly error?: string;
  /**
   * Stable failure reason for `error`, mirroring what a thrown
   * `serverError`/`EngineError` would have carried - these three wrappers
   * swallow the throw (see below), so without this the engine's own code
   * (NOT_YOUR_TURN, NUMBER_ALREADY_CALLED, ...) would never reach the
   * client's ack. Set on every `ok: false`.
   */
  readonly code?: ErrorCode;
}

/**
 * Thin wrapper around the engine's callNumber: delegates, and turns a
 * thrown Error into a { ok: false, error } result instead of propagating -
 * this is called on the hot path (every number call) so the socket layer
 * shouldn't need try/catch for it.
 */
export function callNumberInRoom(code: string, playerId: string, calledNumber: number): CallNumberResult {
  const room = rooms.get(code);
  if (!room) return { ok: false, error: `Room ${code} not found`, code: "ROOM_NOT_FOUND" };
  if (room.phase === "finished") {
    return { ok: false, error: `The match in room ${code} is already over`, code: "MATCH_FINISHED" };
  }
  if (room.phase !== "playing" || !room.match) {
    return { ok: false, error: `Room ${code} does not have a match in progress`, code: "MATCH_NOT_STARTED" };
  }

  try {
    const next = engineCallNumber(room.match, playerId, calledNumber);
    room.match = next;
    if (next.status === "finished") {
      room.phase = "finished";
    }
    touch(room);
    return { ok: true, room };
  } catch (err) {
    return { ok: false, error: engineErrorMessage(err), code: engineErrorCode(err) };
  }
}

/** Same shape as CallNumberResult - kept as its own alias so useSkillInRoom/respondToSkillInRoom's intent reads clearly at their call sites (server.ts's skill:use/skill:respond handlers). */
export type SkillActionResult = CallNumberResult;

/**
 * Thin wrapper around the engine's useSkill - same shape/purpose as
 * callNumberInRoom (delegates, turns a thrown Error into { ok: false,
 * error } instead of propagating).
 */
export function useSkillInRoom(code: string, playerId: string, effectType: string, args: SkillArgs): SkillActionResult {
  const room = rooms.get(code);
  if (!room) return { ok: false, error: `Room ${code} not found`, code: "ROOM_NOT_FOUND" };
  if (room.phase === "finished") {
    return { ok: false, error: `The match in room ${code} is already over`, code: "MATCH_FINISHED" };
  }
  if (room.phase !== "playing" || !room.match) {
    return { ok: false, error: `Room ${code} does not have a match in progress`, code: "MATCH_NOT_STARTED" };
  }

  try {
    const next = engineUseSkill(room.match, playerId, effectType, args);
    room.match = next;
    if (next.status === "finished") {
      room.phase = "finished";
    }
    touch(room);
    return { ok: true, room };
  } catch (err) {
    return { ok: false, error: engineErrorMessage(err), code: engineErrorCode(err) };
  }
}

/**
 * Thin wrapper around the engine's respondToSkill - same shape/purpose as
 * callNumberInRoom (delegates, turns a thrown Error into { ok: false,
 * error } instead of propagating).
 */
export function respondToSkillInRoom(code: string, playerId: string, nullify: boolean): SkillActionResult {
  const room = rooms.get(code);
  if (!room) return { ok: false, error: `Room ${code} not found`, code: "ROOM_NOT_FOUND" };
  if (room.phase === "finished") {
    return { ok: false, error: `The match in room ${code} is already over`, code: "MATCH_FINISHED" };
  }
  if (room.phase !== "playing" || !room.match) {
    return { ok: false, error: `Room ${code} does not have a match in progress`, code: "MATCH_NOT_STARTED" };
  }

  try {
    const next = engineRespondToSkill(room.match, playerId, nullify);
    room.match = next;
    if (next.status === "finished") {
      room.phase = "finished";
    }
    touch(room);
    return { ok: true, room };
  } catch (err) {
    return { ok: false, error: engineErrorMessage(err), code: engineErrorCode(err) };
  }
}

export type ExitKind = "leave" | "disconnect";

export interface ExitResult {
  /** Undefined when the room was deleted. */
  readonly room: Room | undefined;
  /** Set when the exit forfeited a seat mid-match: the transition for quest events and match:ended. */
  readonly prevMatch?: MatchState;
  /** A draft seat was removed: the realtime layer re-runs maybeStartMatch. */
  readonly draftChanged?: boolean;
  /** The seat is kept but disconnected: the realtime layer arms the reconnect grace timer. */
  readonly awaitingReconnect?: boolean;
}

/**
 * A player is gone, deliberately ("leave") or because their socket dropped
 * ("disconnect"):
 *  - lobby + leave: the seat is removed.
 *  - Quick Match lobby or draft + disconnect: the seat is removed too. An
 *    away seat there would count toward filling the room and start a draft
 *    with a ghost, or hold a stranger in a dead draft until its clock runs
 *    out; the others go back to the queue at once, and a player who only
 *    reloaded simply queues again.
 *  - lobby/draft/playing + disconnect: the seat is kept, marked disconnected,
 *    and can be resumed until the realtime layer's grace timer gives up. A
 *    host keeps host meanwhile, so a reload comes back as host; only when
 *    the grace expires (dropAwaySeat, a leave) does host pass on.
 *  - draft + leave: the seat is removed (a bot room is deleted).
 *  - playing + leave: the player forfeits - they get a played loss, and the
 *    last player standing wins.
 *  - finished: marked disconnected; the room is deleted once no human is left.
 */
export function exitRoom(code: string, playerId: string, kind: ExitKind): ExitResult {
  const room = rooms.get(code);
  if (!room) return { room: undefined };
  const player = room.players.find((p) => p.playerId === playerId);
  if (!player) return { room };

  if (room.phase === "lobby" && (kind === "leave" || room.autoStart)) return { room: leaveRoom(code, playerId) };

  if (room.phase === "finished") {
    player.connected = false;
    touch(room);
    if (!hasConnectedHuman(room)) {
      rooms.delete(code);
      return { room: undefined };
    }
    return { room };
  }

  if (kind === "disconnect" && !(room.autoStart && room.phase === "draft")) {
    player.connected = false;
    touch(room);
    return { room, awaitingReconnect: true };
  }

  if (room.phase === "draft") {
    if (room.bot) {
      rooms.delete(code);
      return { room: undefined };
    }
    return { room: leaveRoom(code, playerId), draftChanged: true };
  }

  player.connected = false;
  const forfeit = forfeitSeat(code, playerId);
  return { room, prevMatch: forfeit?.prevMatch };
}

/** Takes a seat out of the running match (left, reconnect grace expired, or idle too long). */
export function forfeitSeat(code: string, playerId: string): { room: Room; prevMatch: MatchState } | undefined {
  const room = rooms.get(code);
  if (!room?.match || room.phase !== "playing") return undefined;
  const prevMatch = room.match;
  room.match = forfeitPlayer(prevMatch, playerId);
  if (room.match.status === "finished") room.phase = "finished";
  touch(room);
  return { room, prevMatch };
}

/** Reconnect grace expired before the match started (lobby or draft): the seat is dropped like a leave. */
export function dropAwaySeat(code: string, playerId: string): ExitResult {
  const room = rooms.get(code);
  if (!room || (room.phase !== "lobby" && room.phase !== "draft")) return { room };
  return exitRoom(code, playerId, "leave");
}

/**
 * Re-attaches an account to the lobby/draft/playing seat it still holds, e.g.
 * after a reconnect. Failing that, when the client names the room it was in
 * (`code`), to its seat there if that match has finished: a player who was
 * away at the end still gets the result, and can play again with the room.
 */
export function resumeSeat(accountId: string, code?: string): { room: Room; playerId: string } | undefined {
  const active = findActiveSeat(accountId);
  const room = active?.room ?? (code ? rooms.get(code) : undefined);
  const player =
    active?.player ?? (room?.phase === "finished" ? room.players.find((p) => p.accountId === accountId) : undefined);
  if (!room || !player) return undefined;
  player.connected = true;
  touch(room);
  return { room, playerId: player.playerId };
}

/**
 * Quick Match keeps one waiting room per mode and size. A draft that fell back
 * to its lobby, or a waiting player who came back, can leave two half-full
 * rooms side by side that would never pair; this moves `code`'s connected seats
 * into the other one until either is full (and starts) or `code` is left with
 * no one present. Returns the room they now sit in and the moved seat ids.
 */
export function mergeQuickLobby(code: string): { into: Room; moved: string[] } | undefined {
  const room = rooms.get(code);
  if (!room?.autoStart || room.phase !== "lobby" || !hasConnectedHuman(room)) return undefined;
  const into = [...rooms.values()].find(
    (other) =>
      other !== room &&
      other.autoStart &&
      other.phase === "lobby" &&
      !other.starting &&
      other.mode === room.mode &&
      other.visibility === room.visibility &&
      other.maxPlayers === room.maxPlayers &&
      other.players.length < other.maxPlayers &&
      hasConnectedHuman(other),
  );
  if (!into) return undefined;

  const moved: string[] = [];
  for (const seat of room.players.filter((p) => p.connected)) {
    if (into.players.length >= into.maxPlayers) break;
    room.players = room.players.filter((p) => p !== seat);
    into.players.push(seat);
    moved.push(seat.playerId);
  }
  if (room.players.length === 0) rooms.delete(code);
  else if (!room.players.some((p) => p.playerId === room.hostId)) handOverHost(room);
  if (into.players.length >= into.maxPlayers) into.phase = "draft";
  touch(room);
  touch(into);
  return { into, moved };
}

const IDLE_LOBBY_TTL_MS = 30 * 60_000;
/** Well past the reconnect grace: a seat that was away when the match ended can still come back to its result. */
export const FINISHED_ROOM_TTL_MS = 5 * 60_000;

/**
 * Deletes finished rooms and idle lobbies nobody is present in any more;
 * returns the deleted codes so timers can be cleared. A room with a connected
 * player is never pulled out from under them (they would get no word of it).
 */
export function sweepRooms(now: number = Date.now()): string[] {
  const deleted: string[] = [];
  for (const [code, room] of rooms) {
    const idle = now - room.updatedAt;
    const ttl =
      room.phase === "finished" ? FINISHED_ROOM_TTL_MS : room.phase === "lobby" ? IDLE_LOBBY_TTL_MS : Infinity;
    const stale = !hasConnectedHuman(room) && idle > ttl;
    if (stale) {
      rooms.delete(code);
      deleted.push(code);
    }
  }
  return deleted;
}
