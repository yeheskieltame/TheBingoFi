/**
 * Socket.IO wiring: the only place that talks to the network. Every
 * client request goes through the ack-callback pattern
 * `(payload, cb) => cb({ ok: true, ...data } | { ok: false, error })` so
 * the client always gets a definite answer instead of guessing from side
 * effects. Room/match *logic* lives in rooms.ts and views.ts - this file
 * only: (1) validates raw payload shape at the boundary, (2) calls into
 * that logic, (3) turns the result into an ack + broadcasts.
 *
 * Server is authoritative, client is never trusted: nothing here ever
 * accepts board contents, turn order, or win state from the client beyond
 * "here's the number I'm calling" - the engine (via rooms.ts) re-validates
 * everything.
 */

import type { Server as NodeHttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { getAddress, type Address, type Hex } from "viem";

import type {
  Ack,
  ClientToServerEvents,
  DraftSubmitPayload,
  EmptyAckData,
  ErrorCode,
  IdentityHelloAckData,
  IdentityHelloPayload,
  LoadoutFailureCode,
  LoadoutSetPayload,
  LobbyAckData,
  MatchCallAckData,
  MatchCallPayload,
  MatchEndReason,
  PlazaHistoryAckData,
  FeedHistoryAckData,
  FeedHistoryPayload,
  FeedReactAckData,
  FeedReactPayload,
  ClubCreatePayload,
  ClubGetAckData,
  ClubGetPayload,
  ClubJoinPayload,
  ClubListAckData,
  PlazaAttachment,
  PlazaReportAckData,
  PlazaReportPayload,
  ReferralClaimAckData,
  ReferralClaimPayload,
  PlazaSendAckData,
  PlazaSendPayload,
  RoomCreateBotPayload,
  RoomCreatePayload,
  RoomJoinPayload,
  RoomJoinedAckData,
  RoomListAckData,
  RoomQuickPayload,
  RoomResumePayload,
  ServerToClientEvents,
  SkillRespondPayload,
  SkillUsePayload,
  WalletLinkAckData,
  WalletLinkPayload,
  WalletLoginAckData,
  WalletLoginPayload,
  WalletNonceAckData,
  WalletNoncePayload,
  WalletPurpose,
} from "@thebingofi/protocol";
import { getProgress, recordEvent } from "../api/questStore.ts";
import { getProgression, recordProgressionEvent } from "../api/progressionStore.ts";
import { grantCosmetic } from "../api/cosmeticStore.ts";
import { getActiveQuests } from "../liveops/liveOps.ts";
import { applyProgression, EMPTY_PROGRESSION } from "@thebingofi/engine/progression";
import {
  createActivityStore,
  isStamp,
  parseFeedCursor,
  type ActivityInput,
  type ActivityStore,
} from "../social/activityStore.ts";
import { createLevelCardGate, mergeOutcomes, type ProgressOutcome, progressCards } from "../social/progressCards.ts";
import {
  createClubCardThrottle,
  createClubStore,
  validateClubName,
  validateClubTag,
  type ClubStore,
} from "../social/clubStore.ts";
import { validateNickname } from "../social/nickname.ts";
import { botShouldNullify, MAX_BOT_LEVEL, MIN_BOT_LEVEL, pickBotSkill, pickCall } from "@thebingofi/engine/bot";
import {
  callCount,
  countCompletedLinesForPlayer,
  EngineError,
  lockedNumbers,
  MIN_PLAYERS,
  playersWithBingo,
  reservedNumbersFor,
  NULLIFY,
  skillNumber,
  type MatchState,
  type PendingSkill,
  type SkillArgs,
  type SkillInstance,
} from "@thebingofi/engine";
import { matchCounts } from "@thebingofi/engine/points";
import { getPointsConfig } from "../liveops/liveOps.ts";
import { createChainClient, loadChainConfig } from "../chain/config.ts";
import { setBounded } from "../boundedMap.ts";
import { serverError } from "../errors.ts";
import { clientNetwork } from "../clientIp.ts";
import { isEstablished } from "../identity/established.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { createSiweChallenges, type SignatureVerifier } from "../identity/siwe.ts";
import { isAllowedOrigin, loadAllowedOrigins } from "../origins.ts";
import { createPlazaStore, type PlazaStore } from "../plaza/plaza.ts";
import { createPointsStore, type MatchRecord, type PointsStore } from "../points/pointsStore.ts";
import { createReferralStore, type ReferralStore } from "../referral/referralStore.ts";
import { eventsFromCall, type GameEvent, periodKeyFor, type QuestDef } from "@thebingofi/engine/quest";
import {
  assertCanSetLoadout,
  autoArrangeMissingBoards,
  callNumberInRoom,
  createBotRoom,
  createRoom,
  deleteRoom,
  dropAwaySeat,
  type ExitKind,
  type ExitResult,
  exitRoom,
  findActiveSeat,
  forfeitSeat,
  getRoom,
  hasConnectedHuman,
  isBotSeat,
  joinRoom,
  listJoinableRooms,
  MAX_LOADOUT_SIZE,
  MAX_PLAYERS,
  maybeStartMatch,
  mergeQuickLobby,
  quickMatch,
  respondToSkillInRoom,
  resumeSeat,
  type Room,
  type RoomPlayer,
  type RoomMode,
  setPlayerLoadout,
  setPlayerWallet,
  rematchRoom,
  startDraft,
  submitBoard,
  sweepRooms,
  useSkillInRoom,
} from "./rooms.ts";
import { lobbyView, matchViewFor, roomSummaryView } from "./views.ts";

const MAX_ROOM_CODE_LENGTH = 12;
/** A SIWE message is ~500 chars; anything far past that is not one we issued. */
const MAX_SIGNED_MESSAGE_LENGTH = 2048;
/** How long a Nullify window stays open before every still-`awaiting` opponent auto-passes - see armNullifyTimer. Override via opts.nullifyTimeoutMs (tests use a much smaller value). */
const DEFAULT_NULLIFY_TIMEOUT_MS = 15_000;
/** How long the server waits before playing a VS Bot's turn (docs/gameplay.mdx) - just enough to feel like a "thinking" opponent rather than instant. Override via opts.botDelayMs (tests use 0). */
const DEFAULT_BOT_DELAY_MS = 700;
/** A turn auto-calls a random number after this long. */
const DEFAULT_TURN_TIMEOUT_MS = 25_000;
/** Missing boards are auto-arranged after this long in draft. */
const DEFAULT_DRAFT_TIMEOUT_MS = 60_000;
/** A disconnected seat can be resumed for this long before it forfeits (playing) or is dropped (draft). */
const DEFAULT_RECONNECT_GRACE_MS = 60_000;
/** Consecutive auto-called turns before an idle player forfeits. */
const MAX_IDLE_TURNS = 3;
const SWEEP_INTERVAL_MS = 60_000;
/** Per-socket token bucket over every client event. */
const RATE_BUCKET_SIZE = 30;
const RATE_REFILL_PER_SEC = 10;
/** Fresh guest accounts per client network: a burst, then one every refillMs (a person mints one, a script thousands). */
const DEFAULT_MINT_LIMIT = { burst: 30, refillMs: 6_000 };

/**
 * A thin, injectable stand-in for chain/skillService.ts's `verifyLoadout` -
 * deliberately NOT importing viem's PublicClient or anything chain-specific
 * here so the realtime layer never hard-wires a real chain connection (unit
 * tests inject a mock; production wiring - reading env/deployments and
 * building a real viem client - lives in chain/defaultVerifier.ts and is
 * wired in from index.ts). Structurally compatible with chain/skillService.ts's
 * `verifyLoadout`, so the real one can be passed in as-is - which
 * is also why the failure branch carries the ack's `code` itself: the
 * verifier, not its caller, knows whether a loadout was rejected for
 * ownership or for another rule. An unreachable chain is a thrown
 * CHAIN_UNAVAILABLE, which safeHandler forwards as-is.
 */
export type LoadoutVerifier = (
  owner: string,
  skillIds: readonly number[],
) => Promise<
  { readonly valid: true } | { readonly valid: false; readonly code: LoadoutFailureCode; readonly reason: string }
>;

/**
 * Resolves a seat's loadout into fresh SkillInstance[] at match start (see
 * rooms.ts's submitBoard). The production one (chain/skillService.ts)
 * re-checks ownership against `wallet` and never throws: an unreachable
 * chain means the player starts without skills.
 */
export type LoadoutResolver = (wallet: Address | undefined, skillIds: readonly number[]) => Promise<SkillInstance[]>;

export interface RealtimeServerOptions {
  /**
   * Verifies a candidate loadout against on-chain ownership. When absent,
   * "standard" mode rooms (which require it) are rejected at room:create
   * with a clear CHAIN_UNAVAILABLE error - see index.ts for the
   * production default (chain/defaultVerifier.ts).
   */
  readonly verifyLoadout?: LoadoutVerifier;
  /**
   * See LoadoutResolver. Absent (or a player who never set a loadout) means
   * that player simply starts with no skills - see index.ts for the
   * production default.
   */
  readonly resolveLoadout?: LoadoutResolver;
  /**
   * How long a Nullify window (see skill:pending) stays open before every
   * still-`awaiting` opponent auto-passes - default DEFAULT_NULLIFY_TIMEOUT_MS
   * (15s). Override for tests that need to observe a timeout without
   * actually waiting 15 real seconds.
   */
  readonly nullifyTimeoutMs?: number;
  /**
   * How long the server waits after it becomes a VS Bot's turn before it
   * actually plays (docs/gameplay.mdx) - default DEFAULT_BOT_DELAY_MS (700ms).
   * Override to 0 for tests that need a bot match to run to completion
   * without waiting in real time.
   */
  readonly botDelayMs?: number;
  /** Turn clock; default DEFAULT_TURN_TIMEOUT_MS. */
  readonly turnTimeoutMs?: number;
  /** Draft clock; default DEFAULT_DRAFT_TIMEOUT_MS. */
  readonly draftTimeoutMs?: number;
  /** Reconnect grace; default DEFAULT_RECONNECT_GRACE_MS. */
  readonly reconnectGraceMs?: number;
  /** Who calls first and auto-arranged boards; default Math.random (tests pin it). */
  readonly rng?: () => number;
  /** Per-socket token bucket over every client event; `false` disables it (tests). */
  readonly rateLimit?: { readonly burst: number; readonly perSecond: number } | false;
  /** Per-network bucket over new guest accounts (loopback is never limited); `false` disables it. */
  readonly mintLimit?: { readonly burst: number; readonly refillMs: number } | false;
  /**
   * Stable player identity store (see ../identity/identity.ts) backing
   * `identity:hello` and every place a persisted, cross-match identity is
   * needed (room:create/join/quick/createBot, wallet:link, wallet:login -
   * see server/API.md's "Identity" section). Defaults to
   * `createIdentityStore()` (in-memory, or Postgres if `DATABASE_URL` is
   * set - see ../db/pool.ts) when absent - unlike `verifyLoadout`, this is
   * never "disabled", just picks its backend automatically. Overridable for
   * tests that need a specific store instance shared across assertions.
   */
  readonly identity?: IdentityStore;
  /**
   * Plaza store instance for plaza:send/plaza:history and the HTTP layer's
   * GET /plaza/recent. When absent (default), a fresh PlazaStore is created
   * for this server instance, keeping rate-limit state isolated (no cross-
   * instance bleeding). For production (index.ts), pass the same store
   * instance to both createRealtimeServer and createHttpHandler so the
   * realtime and HTTP layers share one backend and see the same messages.
   * Overridable for tests needing isolated or shared store configurations.
   */
  readonly plazaStore?: PlazaStore;
  /**
   * Verifies wallet:link/wallet:login signatures (EOA locally, ERC-1271/6492
   * via eth_call). Defaults to a GIWA Sepolia public client from
   * chain/config.ts; tests inject one that never touches an RPC.
   */
  readonly signatureVerifier?: SignatureVerifier;
  /** Browser origins allowed to connect (and to be a SIWE domain). Defaults to ALLOWED_ORIGINS - see ../origins.ts. */
  readonly allowedOrigins?: readonly string[];
  /**
   * Bingo Points ledger and match records (../points/pointsStore.ts). Defaults
   * to one backed by `identity`; production passes the instance the HTTP layer
   * also reads, so in-memory dev sees one ledger.
   */
  readonly pointsStore?: PointsStore;
  /** Referral codes and claims (referral/referralStore.ts); share one with the HTTP layer's GET /referral. */
  readonly referralStore?: ReferralStore;
  /** The Clubhouse activity feed (social/activityStore.ts); share one with the HTTP layer, which writes Daily cards. */
  readonly activityStore?: ActivityStore;
  /** Finished matches an account needs before it may post in the Plaza or found/join a club (spam/abuse gate). Default 1. */
  readonly plazaMinMatches?: number;
  /** Clubs and the weekly Club Battle (social/clubStore.ts). */
  readonly clubStore?: ClubStore;
  /**
   * Whether an account is established (../identity/established.ts): who a
   * human win must be over to count, and whose Plaza reports count toward
   * hiding a post. Default: read from `identity` and progression; tests
   * that don't exercise the rule pass `async () => true`.
   */
  readonly isEstablished?: (accountId: string) => Promise<boolean>;
}

// -- wire types ---------------------------------------------------------
//
// ClientToServerEvents/ServerToClientEvents come from @thebingofi/protocol -
// the ONE typed contract shared with FE, which imports the same package.
// `new Server<ClientToServerEvents, ServerToClientEvents>(...)` below means
// any mismatch between what a handler actually sends/expects and what the
// protocol package declares is a compile error here, not a runtime surprise
// for FE.

interface SocketData {
  roomCode?: string;
  playerId?: string;
  /** The wallet linked to `accountId` (lowercased), mirrored from the identity store - never trusted on its own. */
  walletAddress?: string;
  /**
   * Stable account id (../identity/identity.ts) - set on the FIRST
   * identity:hello call, REPLACED wholesale by a successful wallet:login,
   * OR set lazily by ensureAccountId the first time some other handler
   * needs one (room:create/join/quick/createBot, wallet:link)
   * for a socket that never called identity:hello explicitly ("a guest who
   * never calls identity:hello at all" - see server/API.md's "Identity"
   * section). Unlike roomCode/playerId, this is NOT cleared on
   * room:leave/disconnect from a room - it's tied to the socket's connection
   * lifetime, not room membership.
   */
  accountId?: string;
}

type RealtimeServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type RealtimeSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

// -- boundary validation --------------------------------------------------
// Deliberately minimal: shape/type checks only, so a bad payload never
// throws an uncaught TypeError. Semantic validation (board legality, turn
// order, duplicate calls, ...) stays in the engine/rooms.ts, which already
// does it and returns clear error messages. Nicknames are the exception:
// social/nickname.ts's validateNickname is the one display-name rule.

function validateRoomCode(value: unknown): string {
  if (typeof value !== "string") throw serverError("INVALID_ROOM_CODE", "code must be a string");
  const trimmed = value.trim().toUpperCase();
  if (trimmed.length === 0 || trimmed.length > MAX_ROOM_CODE_LENGTH) {
    throw serverError("INVALID_ROOM_CODE", "code is not a valid room code");
  }
  return trimmed;
}

function validateNumbersArray(value: unknown): number[] {
  if (!Array.isArray(value)) throw serverError("INVALID_PAYLOAD", "numbers must be an array");
  const numbers: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number") throw serverError("INVALID_PAYLOAD", "numbers must contain only numbers");
    numbers.push(entry);
  }
  return numbers;
}

function validateCalledNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw serverError("INVALID_PAYLOAD", "number must be a finite number");
  }
  return value;
}

function validateRoomMode(value: unknown): RoomMode {
  if (value === undefined) return "casual";
  if (value === "casual" || value === "standard") return value;
  throw serverError("INVALID_PAYLOAD", 'mode must be "casual" or "standard"');
}

/** room:create's optional maxPlayers - undefined means "use rooms.ts's default (5)", anything else must be 2-5 (rooms.ts re-validates too, but a boundary check here gives a clearer error message than letting the shape through). */
function validateOptionalMaxPlayers(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_PLAYERS || value > MAX_PLAYERS) {
    throw serverError("INVALID_PAYLOAD", `maxPlayers must be an integer between ${MIN_PLAYERS} and ${MAX_PLAYERS}`);
  }
  return value;
}

function validateIsPublicFlag(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw serverError("INVALID_PAYLOAD", "isPublic must be a boolean");
  return value;
}

/** room:quick's target size - required (unlike room:create's optional maxPlayers), 2-5. */
function validateRoomSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_PLAYERS || value > MAX_PLAYERS) {
    throw serverError("INVALID_PAYLOAD", `size must be an integer between ${MIN_PLAYERS} and ${MAX_PLAYERS}`);
  }
  return value;
}

function validateBotLevel(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_BOT_LEVEL || value > MAX_BOT_LEVEL) {
    throw serverError("INVALID_BOT_LEVEL", `level must be an integer between ${MIN_BOT_LEVEL} and ${MAX_BOT_LEVEL}`);
  }
  return value;
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HEX_RE = /^0x[0-9a-fA-F]+$/;

/** Returns the EIP-55 checksummed form - the one an EIP-4361 message must carry. */
function validateWalletAddress(value: unknown): Address {
  if (typeof value !== "string" || !ADDRESS_RE.test(value)) {
    throw serverError("INVALID_PAYLOAD", "address must be a 0x-prefixed 20-byte hex address");
  }
  return getAddress(value);
}

function validateWalletPurpose(value: unknown): WalletPurpose {
  if (value === "link" || value === "login") return value;
  throw serverError("INVALID_PAYLOAD", 'purpose must be "link" or "login"');
}

function validateSignedMessage(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_SIGNED_MESSAGE_LENGTH) {
    throw serverError("INVALID_PAYLOAD", "message must be the message wallet:nonce returned");
  }
  return value;
}

function validateSignature(value: unknown): Hex {
  if (typeof value !== "string" || !HEX_RE.test(value)) {
    throw serverError("INVALID_PAYLOAD", "signature must be a 0x-prefixed hex string");
  }
  return value as Hex;
}

/** array of 0..MAX_LOADOUT_SIZE unique positive integers - shape-level only, ownership/active checks happen on-chain. */
function validateSkillIdsArray(value: unknown): number[] {
  if (!Array.isArray(value)) throw serverError("INVALID_PAYLOAD", "skillIds must be an array");
  if (value.length > MAX_LOADOUT_SIZE) {
    throw serverError("INVALID_PAYLOAD", `skillIds must contain at most ${MAX_LOADOUT_SIZE} entries`);
  }
  const seen = new Set<number>();
  const skillIds: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 1) {
      throw serverError("INVALID_PAYLOAD", "skillIds must contain only positive integers");
    }
    if (seen.has(entry)) throw serverError("INVALID_PAYLOAD", "skillIds must not contain duplicates");
    seen.add(entry);
    skillIds.push(entry);
  }
  return skillIds;
}

function validateEffectType(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw serverError("INVALID_PAYLOAD", "effectType must be a non-empty string");
  }
  return value;
}

/** Shape-only: which of cellIndex/a/b are present and are numbers. Range/relevance-to-effectType checks (e.g. "cellIndex 0-24", "CELL_SWAP needs both a and b") are the engine's job - see engine/skills.ts's validateSkillArgs, re-run server-side regardless of what the client sends. */
function validateSkillArgsPayload(value: unknown): SkillArgs {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null) {
    throw serverError("INVALID_PAYLOAD", "args must be an object");
  }
  const raw = value as Record<string, unknown>;
  const args: { cellIndex?: number; a?: number; b?: number } = {};
  for (const key of ["cellIndex", "a", "b"] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== "number") throw serverError("INVALID_PAYLOAD", `args.${key} must be a number`);
    args[key] = raw[key];
  }
  return args;
}

function validateNullifyFlag(value: unknown): boolean {
  if (typeof value !== "boolean") throw serverError("INVALID_PAYLOAD", "nullify must be a boolean");
  return value;
}

/**
 * Wraps a handler so a bad/unexpected payload (wrong shape despite what the
 * protocol type promises, missing ack, or a thrown Error / rejected Promise
 * from downstream logic - including async ones like the chain-backed
 * loadout:set) always turns into `ack({ ok: false, error, code })` instead
 * of an uncaught exception - Socket.IO event listeners don't catch throws
 * (sync or async) for you, and one bad payload should never take the whole
 * server down. `P`/`R` tie this to the exact payload/ack-data types
 * protocol.ts declares for the event being wrapped.
 *
 * Two distinct outcomes, deliberately:
 *  - an `EngineError` (every INTENTIONAL failure - see ../errors.ts's
 *    `serverError` and the engine's own throws) is a rule the caller broke,
 *    so its message AND its stable `code` go straight to the client.
 *  - anything else is a bug on our side. The client gets a generic
 *    "Internal server error" + `INTERNAL` - internals (stack-derived
 *    messages, driver errors, library internals) must never leak onto the
 *    wire - and the ORIGINAL is logged here so it isn't silently swallowed.
 */
function safeHandler<P, R>(
  handler: (payload: P, ack: Ack<R>) => void | Promise<void>,
): (payload: P, ack: Ack<R>) => void {
  return (payload, ack) => {
    const send: Ack<R> = typeof ack === "function" ? ack : ((() => {}) as Ack<R>);
    Promise.resolve()
      .then(() => handler(payload, send))
      .catch((err: unknown) => {
        if (err instanceof EngineError) {
          send({ ok: false, error: err.message, code: err.code as ErrorCode });
          return;
        }
        console.error("[realtime] unhandled error:", err);
        send({ ok: false, error: "Internal server error", code: "INTERNAL" });
      });
  };
}

// -- channels ---------------------------------------------------------

function roomChannel(code: string): string {
  return `room:${code}`;
}

function playerChannel(playerId: string): string {
  return `player:${playerId}`;
}

/** Delivery channel for a stable accountId (../identity/identity.ts) - quest:completed is targeted here (see emitQuestEvent), NOT playerChannel, since the ephemeral per-room playerId resets every match. */
function accountChannel(accountId: string): string {
  return `account:${accountId}`;
}

/**
 * Sockets with the Clubhouse open. A socket joins on its first feed:history
 * or plaza:history and leaves when it takes a seat, and feed:event,
 * feed:reaction, plaza:message and plaza:hidden go only here, so a match or
 * lobby socket never pays for Clubhouse traffic. Still global: every
 * Clubhouse viewer, never one room.
 */
export const CLUBHOUSE_CHANNEL = "clubhouse";

/**
 * Resolves this socket's stable accountId, creating one via `identity`'s
 * anonymous-hello path the first time it's needed if the client never called
 * identity:hello explicitly - see SocketData.accountId's doc and
 * server/API.md's "Identity" section ("a guest who never calls identity:hello
 * at all"). Joins the socket to its account channel (see accountChannel)
 * exactly once, the first time an accountId is established for it.
 *
 * Also re-reads the account's wallet from the store into
 * socket.data.walletAddress, so the room actions that seat that wallet never
 * use a stale or foreign one (it may have been linked from another socket).
 */
async function ensureAccountId(socket: RealtimeSocket, identity: IdentityStore): Promise<string> {
  const known = socket.data.accountId;
  if (known) {
    socket.data.walletAddress = (await identity.walletOf(known)) ?? undefined;
    return known;
  }
  mintGuardsByServer.get(socket.nsp.server)?.(socket);
  const { playerId } = await identity.hello();
  socket.data.accountId = playerId;
  socket.data.walletAddress = undefined;
  socket.join(accountChannel(playerId));
  return playerId;
}

/**
 * Who a sign-in challenge belongs to: the socket's account when it has one, so
 * a challenge survives the reconnect a phone makes while its wallet app has
 * the signature prompt open (the new socket says hello as the same account).
 * ponytail: a socket with no account yet keys by socket id, and that challenge dies with it.
 */
function challengeOwner(socket: RealtimeSocket): string {
  return socket.data.accountId ? `account:${socket.data.accountId}` : socket.id;
}

/** Every owner a challenge this socket redeems may have been issued to (before or after its hello). */
function challengeOwners(socket: RealtimeSocket): string[] {
  return [socket.id, challengeOwner(socket)];
}

/** Per server: throws RATE_LIMITED when the socket's network minted too many guest accounts. */
const mintGuardsByServer = new WeakMap<RealtimeServer, (socket: RealtimeSocket) => void>();

/** The client's network for per-network limits (an IPv4 address or an IPv6 /64), see ../clientIp.ts. */
function clientIp(socket: RealtimeSocket): string | undefined {
  return clientNetwork(socket.handshake.headers["x-forwarded-for"], socket.handshake.address);
}

function joinSocketToRoom(socket: RealtimeSocket, code: string, playerId: string): void {
  socket.data.roomCode = code;
  socket.data.playerId = playerId;
  socket.join(roomChannel(code));
  socket.join(playerChannel(playerId));
  // A seated socket is on a room screen, not the Clubhouse: stop its Clubhouse broadcasts.
  // The Clubhouse re-subscribes with feed:history/plaza:history when it opens again.
  socket.leave(CLUBHOUSE_CHANNEL);
}

function clearSocketRoom(socket: RealtimeSocket): void {
  const { roomCode, playerId } = socket.data;
  if (roomCode) socket.leave(roomChannel(roomCode));
  if (playerId) socket.leave(playerChannel(playerId));
  socket.data.roomCode = undefined;
  socket.data.playerId = undefined;
}

function requireSocketRoom(socket: RealtimeSocket): { roomCode: string; playerId: string } {
  const { roomCode, playerId } = socket.data;
  if (!roomCode || !playerId) throw serverError("NOT_IN_ROOM", "Not currently in a room");
  return { roomCode, playerId };
}

// -- broadcasts ---------------------------------------------------------

function broadcastLobby(io: RealtimeServer, room: Room): void {
  syncClocks(io, room);
  io.to(roomChannel(room.code)).emit("room:state", lobbyView(room));
}

/** match:state is per-viewer (own board only), so it can't be a single room-wide emit. */
function broadcastMatchState(io: RealtimeServer, room: Room): void {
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
// actions live in createRealtimeServer (they need its options).

interface Clocks {
  sync(room: Room): void;
}

const clocksByServer = new WeakMap<RealtimeServer, Clocks>();

function syncClocks(io: RealtimeServer, room: Room): void {
  clocksByServer.get(io)?.sync(room);
}

// -- quest progress -----------------------------------------------------
//
// Progress itself lives in ../api/questStore.ts, shared with the HTTP API's
// GET /quests/progress/:playerId - this is just the realtime-side glue that
// turns a match transition into events and broadcasts newly-completed
// quests. IMPORTANT: quest progress is recorded against the STABLE
// accountId (../identity/identity.ts), never rooms.ts's ephemeral per-room
// playerId - see accountIdFor below and server/API.md's "Identity" section
// for why (the old behavior reset progress every match).

/** Today's date (UTC) as YYYY-MM-DD - the period key questStore.ts's recordEvent needs. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The stable accountId for a room's ephemeral seat id, if that seat has one - absent for the synthetic VS Bot seat (see rooms.ts's createBotRoom), which never gets an accountId. */
function accountIdFor(room: Room, ephemeralPlayerId: string): string | undefined {
  return room.players.find((p) => p.playerId === ephemeralPlayerId)?.accountId;
}

/** Folds one GameEvent (already carrying an accountId in `playerId` - see accountIdFor) into the shared quest store AND the progression store, then broadcasts quest:completed (to that account's socket(s) only) for anything it newly completes. */
async function emitQuestEvent(io: RealtimeServer, event: GameEvent, dateISO: string): Promise<ProgressOutcome> {
  const points = pointsByServer.get(io);
  // Season quests restart every season: key them on the current one, never the engine's "S1" default.
  const seasonId = await points?.currentSeasonId();
  const result = await recordEvent(event, dateISO, seasonId);
  // Progression folds in the SAME place, from the same event: direct
  // match_played/match_won xp plus the rewards of whatever quests this very
  // event just completed (see api/progressionStore.ts). Every caller has
  // already mapped the ephemeral seat id to a stable accountId and dropped
  // the synthetic VS Bot seat, so the bot can never accrue progression.
  const rewards = result.completed.map((quest) => quest.reward);
  const after = await recordProgressionEvent(event, rewards);
  for (const quest of result.completed) {
    if (quest.reward.cosmeticId) {
      await grantCosmetic(event.playerId, quest.reward.cosmeticId).catch((err: unknown) =>
        console.error(`[realtime] cosmetic for ${event.playerId} failed:`, err),
      );
    }
    if (points && quest.reward.seasonPoints > 0) {
      await awardQuestPoints(points, event.playerId, quest, dateISO, seasonId);
    }
    io.to(accountChannel(event.playerId)).emit("quest:completed", { questId: quest.id, title: quest.title });
  }
  // Before/after both come from the one atomic XP write, so two overlapping
  // calls never both see the same level jump.
  const xpBefore = after.xp - applyProgression(EMPTY_PROGRESSION, event, rewards).xp;
  return { completed: result.completed, xpBefore, xpAfter: after.xp };
}

/** A quest's seasonPoints as Bingo Points; the period key makes each period pay once. */
async function awardQuestPoints(
  points: PointsStore,
  accountId: string,
  quest: QuestDef,
  dateISO: string,
  seasonId: string | undefined,
): Promise<void> {
  await points
    .awardQuest({
      accountId,
      questId: quest.id,
      periodKey: periodKeyFor(quest.window, dateISO, seasonId),
      seasonPoints: quest.reward.seasonPoints,
    })
    .catch((err: unknown) => console.error(`[realtime] quest BP for ${accountId} failed:`, err));
}

/**
 * Pays the BP of quests this account completed in the current periods while
 * it could not earn BP (a guest who links a wallet afterwards). Each quest
 * period's source id is paid at most once, so the ones already paid are no-ops.
 */
async function payOwedQuestPoints(io: RealtimeServer, accountId: string): Promise<void> {
  const points = pointsByServer.get(io);
  if (!points) return;
  const dateISO = today();
  const seasonId = await points.currentSeasonId();
  const quests = getActiveQuests();
  for (const row of await getProgress(accountId, dateISO, seasonId)) {
    const quest = quests.find((q) => q.id === row.questId);
    if (row.completed && quest && quest.reward.seasonPoints > 0) {
      await awardQuestPoints(points, accountId, quest, dateISO, seasonId);
    }
  }
}

/** emitQuestEvent for a quest event outside a match call (a skill, a shared result, a referral), with the same feed cards. */
async function emitQuestEventWithCards(
  io: RealtimeServer,
  event: GameEvent,
  actor: Omit<ActivityInput, "accountId" | "data"> | undefined,
): Promise<void> {
  const outcome = await emitQuestEvent(io, event, today());
  const activity = activityByServer.get(io);
  if (activity && actor) await postProgressCards(activity, { ...actor, accountId: event.playerId }, outcome);
}

/**
 * eventsFromCall (../quest/events.ts) derives events from raw MatchState -
 * it has no idea a bot was even involved. `match_won` events therefore get
 * augmented HERE, once, with the room's bot difficulty (docs/gameplay.mdx's
 * bot ladder quests, QuestFilter.minBotLevel) whenever `room.bot` is set
 * AND the winner is the human (a bot "winning" against itself is
 * meaningless - there's exactly one human per bot room, so this is really
 * just "don't tag the bot's own win, which never happens to be recorded as
 * a quest anyway since quest progress is per human playerId").
 */
function augmentEventsForBot(room: Room, events: readonly GameEvent[]): readonly GameEvent[] {
  if (!room.bot) return events;
  const bot = room.bot;
  return events.map((event) =>
    event.type === "match_won" && event.playerId !== bot.playerId ? { ...event, botLevel: bot.level } : event,
  );
}

/**
 * A private room's host brought everyone else in (by code or invite link), so
 * a finished match there earns the host one `friend_invited` per other human.
 * Public rooms and Quick Match strangers don't count, nor does the bot.
 */
export function withFriendInvites(room: Room, events: readonly GameEvent[]): readonly GameEvent[] {
  if (room.bot || room.visibility !== "private") return events;
  if (!events.some((event) => event.type === "match_played")) return events;
  const friends = room.players.filter((p) => p.playerId !== room.hostId && p.accountId !== undefined);
  return [...events, ...friends.map((): GameEvent => ({ type: "friend_invited", playerId: room.hostId }))];
}

/**
 * The one crediting rule (engine matchCounts): a finished match under the
 * back office's minCalls is history only - no XP, played/won tally (so no
 * PLAY_FIRST pass), quest progress, referral, club win or win card.
 */
function matchCountsFor(match: MatchState): boolean {
  return matchCounts(callCount(match), getPointsConfig());
}

/** Per server: whether an account is established (../identity/established.ts); RealtimeServerOptions.isEstablished. */
const establishedCheckByServer = new WeakMap<RealtimeServer, (accountId: string) => Promise<boolean>>();
/** The human seats' accounts that were established when the room's current match started; read once per match. */
const establishedByRoom = new WeakMap<
  Room,
  { readonly matchId: string | undefined; readonly accounts: Promise<ReadonlySet<string>> }
>();

/** Primed by onMatchStarted, so the standing is read before this match can change it. A failed read counts as not established. */
function establishedAtStart(io: RealtimeServer, room: Room): Promise<ReadonlySet<string>> {
  const cached = establishedByRoom.get(room);
  if (cached && cached.matchId === room.matchId) return cached.accounts;
  const check = establishedCheckByServer.get(io);
  const ids = room.players.flatMap((p) => (p.accountId ? [p.accountId] : []));
  const accounts = Promise.all(
    ids.map(async (id) => {
      const established = await (check ? check(id) : Promise.resolve(true)).catch((err: unknown) => {
        console.error(`[realtime] established check for ${id} failed:`, err);
        return false;
      });
      return established ? id : undefined;
    }),
  ).then((found) => new Set(found.filter((id): id is string => id !== undefined)));
  establishedByRoom.set(room, { matchId: room.matchId, accounts });
  return accounts;
}

/**
 * BIN-68: a human-vs-human win counts (match_won BP, win quests and XP, the
 * win card, Club Battle) only when another human at the table was
 * established at match start, so a host can't farm throwaway guests. A VS
 * Bot win has its own caps.
 */
async function winCounts(io: RealtimeServer, room: Room, winnerSeatId: string): Promise<boolean> {
  if (room.bot) return true;
  const winner = accountIdFor(room, winnerSeatId);
  return [...(await establishedAtStart(io, room))].some((id) => id !== winner);
}

/**
 * Whose win is credited: nobody's in a match that doesn't count, nor over no
 * established opponent (winCounts). A winner who is away is still inside their
 * reconnect grace (an expired grace forfeits the seat, and a forfeited seat
 * never wins), so the last seat standing is credited.
 */
async function creditedWinnerId(io: RealtimeServer, room: Room, match: MatchState): Promise<string | undefined> {
  if (!matchCountsFor(match) || !match.winnerId) return undefined;
  return (await winCounts(io, room, match.winnerId)) ? match.winnerId : undefined;
}

/** Drops the match_played/match_won events a finished match doesn't credit; friend_invited follows match_played. */
async function creditedEvents(
  io: RealtimeServer,
  room: Room,
  match: MatchState,
  events: readonly GameEvent[],
): Promise<readonly GameEvent[]> {
  const counts = matchCountsFor(match);
  const winnerId = events.some((event) => event.type === "match_won")
    ? await creditedWinnerId(io, room, match)
    : undefined;
  return events.filter((event) =>
    event.type === "match_played" ? counts : event.type === "match_won" ? event.playerId === winnerId : true,
  );
}

async function processQuestEvents(
  io: RealtimeServer,
  room: Room,
  prevMatch: MatchState,
  nextMatch: MatchState,
): Promise<void> {
  const derived = await creditedEvents(io, room, nextMatch, eventsFromCall(prevMatch, nextMatch));
  const events = withFriendInvites(room, augmentEventsForBot(room, derived));
  if (events.length === 0) return;

  const dateISO = today();
  const outcomes = new Map<string, ProgressOutcome>();
  for (const event of events) {
    // Bot's own events (match_played/match_won for the synthetic VS Bot
    // seat) have no accountId - there's nothing persistent to record
    // progress against, so they're dropped rather than recorded under the
    // bot's ephemeral seat id (see accountIdFor's doc).
    const accountId = accountIdFor(room, event.playerId);
    if (!accountId) continue;
    try {
      const outcome = await emitQuestEvent(io, { ...event, playerId: accountId }, dateISO);
      outcomes.set(accountId, mergeOutcomes(outcomes.get(accountId), outcome));
    } catch (err) {
      // A store hiccup must not skip the other players' events or match:ended.
      console.error(`[realtime] quest event ${event.type} failed for ${accountId}:`, err);
    }
  }
  const activity = activityByServer.get(io);
  if (!activity) return;
  for (const [accountId, outcome] of outcomes) {
    const seat = room.players.find((p) => p.accountId === accountId);
    if (seat) await postProgressCards(activity, { accountId, nickname: seat.nickname, wallet: seat.wallet }, outcome);
  }
}

/** Process-wide, like lastWinCardAt: one level card per level, and per LEVEL_CARD_GAP_MS, per player. */
const levelCardGate = createLevelCardGate();

/** A player's feed cards for one call's progress (see social/progressCards.ts for what is news). */
async function postProgressCards(
  activity: ActivityStore,
  actor: Omit<ActivityInput, "data">,
  outcome: ProgressOutcome,
): Promise<void> {
  try {
    for (const data of progressCards(actor.accountId, outcome, levelCardGate)) await activity.add({ ...actor, data });
  } catch (err) {
    console.error(`[realtime] feed card for ${actor.accountId} failed:`, err);
  }
}

/** VS Bot wins below this level are practice, not news. */
const FEED_MIN_BOT_LEVEL = 5;
/** At most one win card per player in this window, so a winning streak doesn't flood the feed. */
const WIN_CARD_GAP_MS = 10 * 60_000;
// ponytail: process-wide map; one server process today.
const lastWinCardAt = new Map<string, number>();

/** The winner's seat when the win counts socially: a BINGO (not a forfeit) against players or a Bot of FEED_MIN_BOT_LEVEL+. */
async function newsworthyWinner(
  io: RealtimeServer,
  room: Room,
  reason: MatchEndReason | undefined,
): Promise<(RoomPlayer & { accountId: string }) | undefined> {
  const match = room.match;
  if (!match?.winnerId || reason === "forfeit") return undefined;
  if ((await creditedWinnerId(io, room, match)) !== match.winnerId) return undefined;
  if (room.bot && room.bot.level < FEED_MIN_BOT_LEVEL) return undefined;
  const seat = room.players.find((p) => p.playerId === match.winnerId);
  return seat?.accountId ? (seat as RoomPlayer & { accountId: string }) : undefined;
}

/** The newsworthy winner's (newsworthyWinner) feed card, at most one per WIN_CARD_GAP_MS. */
async function postWinCard(
  activity: ActivityStore,
  room: Room,
  seat: RoomPlayer & { accountId: string },
): Promise<void> {
  const match = room.match!;
  const now = Date.now();
  if (now - (lastWinCardAt.get(seat.accountId) ?? 0) < WIN_CARD_GAP_MS) return;
  setBounded(lastWinCardAt, seat.accountId, now);
  const card: ActivityInput = {
    accountId: seat.accountId,
    nickname: seat.nickname,
    wallet: seat.wallet,
    data: {
      kind: "match_won",
      ...(room.bot ? { botLevel: room.bot.level } : {}),
      opponents: match.players
        .filter((p) => p.id !== match.winnerId)
        .map((p) => room.players.find((seatOf) => seatOf.playerId === p.id)?.nickname ?? "?"),
      calls: callCount(match),
      mode: room.mode,
    },
  };
  await activity.add(card, now).catch((err: unknown) => console.error("[realtime] win card failed:", err));
}

// -- match end ------------------------------------------------------------
//
// Every way a match can finish - a winning call (human or bot), a resolved
// skill, a forfeit - ends in finishMatch, which records the match (history,
// Bingo Points, review flags) exactly once and then announces match:ended.
//
// Only the transition that finished the match announces it, after its own
// processQuestEvents (the played/won tally) has been written. Each handler
// keeps the match state its own transition produced, read before any await:
// a slower handler for an earlier call wakes up to a match a later call has
// finished, and must neither announce it (match:ended would beat that
// call's tally, so a first-match Plaza post got PLAY_FIRST) nor derive quest
// events from it (they would be counted twice).

const pointsByServer = new WeakMap<RealtimeServer, PointsStore>();
const activityByServer = new WeakMap<RealtimeServer, ActivityStore>();
const clubsByServer = new WeakMap<RealtimeServer, ClubStore>();
/** Per server: qualify a finisher's pending referral (needs the server's identity + referral stores). */
const referralQualifiersByServer = new WeakMap<RealtimeServer, (accountId: string) => Promise<void>>();

/**
 * What the points store records for a finished match; bot seats have no
 * account and are left out. `winCounted` false marks a win over no
 * established opponent (winCounts): history, but no match_won BP.
 */
function matchRecordFor(
  room: Room,
  reason: MatchEndReason | undefined,
  endedAt: Date,
  winCounted: boolean,
): MatchRecord | undefined {
  const match = room.match;
  if (!match || !room.matchId) return undefined;
  const participants: MatchRecord["participants"][number][] = [];
  for (const player of match.players) {
    const seat = room.players.find((p) => p.playerId === player.id);
    if (!seat?.accountId || participants.some((p) => p.accountId === seat.accountId)) continue;
    const won = match.winnerId === player.id;
    participants.push({
      accountId: seat.accountId,
      nickname: seat.nickname,
      won,
      forfeited: player.forfeited === true,
      ...(won && !winCounted ? { winCounted: false } : {}),
    });
  }
  return {
    matchId: room.matchId,
    roomCode: room.code,
    mode: room.mode,
    botLevel: room.bot?.level ?? null,
    calls: callCount(match),
    endReason: reason === "forfeit" ? "forfeit" : "bingo",
    startedAt: new Date(room.matchStartedAt ?? endedAt.getTime()),
    endedAt,
    participants,
  };
}

/** What a Plaza result/board card must match to count as a real share (the daily "Share a result" quest). */
interface LastMatch {
  readonly won: boolean;
  readonly calls: number;
  /** Their completed lines, as the match view's lineCount showed them. */
  readonly lines: number;
  readonly board: readonly number[];
}
// ponytail: process-wide map like lastWinCardAt; after a restart a share counts again once the account finishes a match.
const lastMatches = new Map<string, LastMatch>();

function rememberLastMatch(room: Room): void {
  const match = room.match!;
  const called = new Set(match.calledNumbers);
  for (const player of match.players) {
    const accountId = room.players.find((p) => p.playerId === player.id)?.accountId;
    if (!accountId) continue;
    const lines = countCompletedLinesForPlayer(
      player.board,
      called,
      new Set(player.ghostNumbers ?? []),
      player.daubedCells ?? [],
    );
    setBounded(lastMatches, accountId, {
      won: match.winnerId === player.id,
      calls: callCount(match),
      lines,
      board: player.board,
    });
  }
}

/** A shared result or board card that shows the sender's own last finished match, not a made-up one. */
function sharesLastMatch(accountId: string, card: PlazaAttachment): boolean {
  const last = lastMatches.get(accountId);
  if (!last) return false;
  if (card.kind === "result") return card.won === last.won && card.calls === last.calls && card.lines === last.lines;
  if (card.kind === "board") {
    return card.numbers.length === last.board.length && card.numbers.every((n, i) => n === last.board[i]);
  }
  return false;
}

/**
 * Records a just-finished match once, then emits match:ended. `after` is the
 * state the caller's own transition produced (read before its awaits). A
 * no-op when that transition did not finish the match, or the match was
 * already announced. See "match end" above.
 *
 * Until it returns the room refuses Play Again (rooms.ts rematchRoom): a
 * rematch clears room.match, which every step below reads.
 */
async function finishMatch(io: RealtimeServer, room: Room, after: MatchState, reason?: MatchEndReason): Promise<void> {
  if (after.status !== "finished" || room.match !== after || room.matchEnding) return;
  room.matchEnding = true;
  try {
    await recordMatchEnd(io, room, after, reason);
  } finally {
    room.matchEnded = true;
  }
}

async function recordMatchEnd(
  io: RealtimeServer,
  room: Room,
  match: MatchState,
  reason?: MatchEndReason,
): Promise<void> {
  rememberLastMatch(room);
  const winCounted = match.winnerId ? await winCounts(io, room, match.winnerId) : true;
  const record = matchRecordFor(room, reason, new Date(), winCounted);
  const points = pointsByServer.get(io);
  let repeatPair: readonly string[] = [];
  if (record && points) {
    try {
      ({ repeatPair } = await points.recordMatch(record));
    } catch (err) {
      // A store failure costs this match's record, never its match:ended.
      console.error(`[realtime] recording match ${record.matchId} failed:`, err);
    }
  }
  const qualify = referralQualifiersByServer.get(io);
  for (const participant of qualify && matchCountsFor(match) ? (record?.participants ?? []) : []) {
    if (participant.forfeited) continue;
    await qualify!(participant.accountId).catch((err: unknown) =>
      console.error(`[realtime] referral qualify for ${participant.accountId} failed:`, err),
    );
  }
  // Same-call BINGOs the turn order broke, so the result can say why they lost.
  const tiedWith = playersWithBingo(match).filter((id) => id !== match.winnerId);
  io.to(roomChannel(room.code)).emit("match:ended", {
    winnerId: match.winnerId ?? null,
    reason,
    ...(tiedWith.length > 0 ? { tiedWith } : {}),
  });
  const activity = activityByServer.get(io);
  const winner = await newsworthyWinner(io, room, reason);
  if (activity && winner) await postWinCard(activity, room, winner);
  const clubs = clubsByServer.get(io);
  // Like match BP, a win over an opponent the pair already played repeatPairLimit times today doesn't count.
  if (clubs && winner && !repeatPair.includes(winner.accountId)) {
    try {
      // VS Bot wins count for at most CLUB_BOT_WINS_PER_DAY per account and UTC day (social/clubStore.ts).
      const credited = await clubs.recordWin(
        winner.accountId,
        periodKeyFor("weekly", today()),
        room.bot ? today() : undefined,
      );
      if (credited?.reachedGoal && activity) {
        await activity.add({
          accountId: winner.accountId,
          nickname: winner.nickname,
          wallet: winner.wallet,
          data: { kind: "club_goal", club: credited.name, tag: credited.tag, target: credited.target },
        });
      }
    } catch (err) {
      console.error(`[realtime] club win for ${winner.accountId} failed:`, err);
    }
  }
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

function logTimerError(err: unknown): void {
  console.error("[realtime] timer callback failed:", err);
}

function clearNullifyTimer(code: string): void {
  const timer = nullifyTimers.get(code);
  if (timer) {
    clearTimeout(timer);
    nullifyTimers.delete(code);
  }
}

function armNullifyTimer(io: RealtimeServer, code: string, timeoutMs: number): void {
  clearNullifyTimer(code);
  const timer = setTimeout(() => void autoPassNullify(io, code).catch(logTimerError), timeoutMs);
  timer.unref?.(); // never keep the process alive just for a pending Nullify window
  nullifyTimers.set(code, timer);
}

/** Broadcasts a resolved (non-Nullified) skill's aftermath: updated match:state, skill:resolved, the skill_used quest event, whatever eventsFromCall derives from the prev->next transition (line completions, a win), and match:ended if it just finished. Shared by all three ways a skill can resolve without being Nullified: no capable opponent / CELL_SWAP (immediate, in the skill:use handler), every awaiting opponent passed (skill:respond), and the Nullify window timing out (autoPassNullify). */
async function announceSkillResolved(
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
async function announceSkillPlayed(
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
function clearBotTimer(code: string): void {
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

function maybeScheduleBotTurn(io: RealtimeServer, room: Room, delayMs: number): void {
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
const botConfigByServer = new WeakMap<RealtimeServer, { delayMs: number; nullifyTimeoutMs: number }>();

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
async function settleSkillResponse(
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

// -- server ---------------------------------------------------------

export function createRealtimeServer(httpServer: NodeHttpServer, opts: RealtimeServerOptions = {}): RealtimeServer {
  const allowedOrigins = opts.allowedOrigins ?? loadAllowedOrigins();
  const io: RealtimeServer = new Server(httpServer, {
    cors: { origin: [...allowedOrigins] },
    // CORS alone does not cover WebSocket upgrades. A browser always sends
    // Origin; a request without one is a non-browser client, which no
    // phishing page can drive.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, origin === undefined || isAllowedOrigin(origin, allowedOrigins));
    },
  });
  const challenges = createSiweChallenges(opts.signatureVerifier ?? createChainClient(loadChainConfig()));
  const verifyLoadout = opts.verifyLoadout;
  const resolveLoadout = opts.resolveLoadout;
  const nullifyTimeoutMs = opts.nullifyTimeoutMs ?? DEFAULT_NULLIFY_TIMEOUT_MS;
  const botDelayMs = opts.botDelayMs ?? DEFAULT_BOT_DELAY_MS;
  // Stable identity store - picks Postgres/in-memory automatically (see
  // ../identity/identity.ts and ../db/pool.ts) unless a test injects its
  // own. Unlike verifyLoadout, this is never "disabled" - every socket ends
  // up with an accountId, explicitly via identity:hello or automatically
  // via ensureAccountId (see server/API.md's "Identity" section).
  const identity = opts.identity ?? createIdentityStore();
  // Plaza store - when injected (production index.ts), shared with the HTTP
  // layer so realtime and HTTP see the same messages. When absent (default,
  // tests), a fresh per-instance store keeps rate-limit state isolated - see
  // plaza/plaza.ts's createPlazaStore doc.
  const plaza = opts.plazaStore ?? createPlazaStore();
  const points = opts.pointsStore ?? createPointsStore(identity);
  pointsByServer.set(io, points);
  botConfigByServer.set(io, { delayMs: botDelayMs, nullifyTimeoutMs });
  const referrals = opts.referralStore ?? createReferralStore();
  const activity = opts.activityStore ?? createActivityStore();
  activityByServer.set(io, activity);
  activity.subscribe((event) => io.to(CLUBHOUSE_CHANNEL).emit("feed:event", event));
  const plazaMinMatches = opts.plazaMinMatches ?? 1;
  const clubs = opts.clubStore ?? createClubStore();
  clubsByServer.set(io, clubs);
  const clubCards = createClubCardThrottle();

  const established =
    opts.isEstablished ??
    (async (accountId: string): Promise<boolean> => {
      // One read at a time, cheapest first: most opponents are wallet-linked or old enough.
      if ((await identity.walletOf(accountId)) !== null) return true;
      const facts = { walletLinked: false, createdAt: await identity.createdAt(accountId), matchesPlayed: 0 };
      if (isEstablished(facts)) return true;
      return isEstablished({ ...facts, matchesPlayed: (await getProgression(accountId)).matchesPlayed });
    });
  establishedCheckByServer.set(io, established);

  /** The spam/abuse gate for free text, stamps and clubs: the account must have finished plazaMinMatches matches. */
  async function assertPlayed(accountId: string | undefined): Promise<void> {
    if (plazaMinMatches <= 0) return;
    const played = accountId ? (await getProgression(accountId)).matchesPlayed : 0;
    if (played < plazaMinMatches) throw serverError("PLAY_FIRST", `Finish ${plazaMinMatches} match first`);
  }

  /**
   * The name each account last took a seat under. Plaza posts and club
   * rosters use it instead of the payload's nickname, so one account can't
   * post as another player (identity.nicknameFor still puts a pinned back
   * office name first). Per process: after a restart (or once the map forgot
   * the account) the account's stored name stands in until it sits down again.
   */
  const seatNames = new Map<string, string>();
  /** The account's own name (seat name, else stored name), else the payload's; validated either way. */
  async function nameOf(accountId: string | undefined, nickname: unknown): Promise<string> {
    const known = accountId && (seatNames.get(accountId) ?? (await identity.storedNickname(accountId)));
    if (known) {
      try {
        return validateNickname(known);
      } catch {
        // A name stored before today's rules: fall back to the payload's.
      }
    }
    return validateNickname(nickname);
  }

  /** Only a linked wallet that owns a skill (catalog + a fresh ownership read) may show its card in the Plaza. */
  async function ownsSkill(wallet: string | undefined, skillId: number): Promise<boolean> {
    return !!wallet && !!verifyLoadout && (await verifyLoadout(wallet, [skillId])).valid;
  }

  /** A club with its own feed (its club cards, and its members' cards since they joined), as the viewer sees it. */
  async function clubView(clubId: string, viewerId: string | undefined): Promise<ClubGetAckData> {
    const week = periodKeyFor("weekly", today());
    const club = await clubs.detail(clubId, week, viewerId);
    const scope = club && (await clubs.feedScope(club.id));
    if (!club || !scope) throw serverError("NOT_FOUND", "No such club");
    return { club, events: await activity.clubFeed(viewerId, scope) };
  }
  /** Claims a referral code for a new account: one that already finished a match wasn't brought in by the link. */
  async function claimReferral(accountId: string, code: string) {
    return referrals.claim(accountId, code, (await getProgression(accountId)).matchesPlayed > 0);
  }
  referralQualifiersByServer.set(io, async (accountId) => {
    // Only a wallet-linked finisher counts: guests are free to mint. A banned one doesn't either.
    if (!(await identity.walletOf(accountId)) || (await identity.isBanned(accountId))) return;
    const referrerId = await referrals.qualify(accountId);
    if (!referrerId) return;
    // The referrer is not in this match: their card carries the name their wallet's profile shows.
    const wallet = (await identity.walletOf(referrerId)) ?? undefined;
    const nickname = wallet ? (await identity.accountByWallet(wallet))?.nickname : undefined;
    await emitQuestEventWithCards(
      io,
      { type: "friend_referred", playerId: referrerId },
      nickname ? { nickname, wallet } : undefined,
    );
  });
  const turnTimeoutMs = opts.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS;
  const draftTimeoutMs = opts.draftTimeoutMs ?? DEFAULT_DRAFT_TIMEOUT_MS;
  const reconnectGraceMs = opts.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS;
  const rng = opts.rng ?? Math.random;
  const rateLimit = opts.rateLimit ?? { burst: RATE_BUCKET_SIZE, perSecond: RATE_REFILL_PER_SEC };
  const mintLimit = opts.mintLimit ?? DEFAULT_MINT_LIMIT;
  const startOpts = { resolveLoadout, rng };

  /** A banned account keeps its session (hello still works) but can't take a seat or chat. */
  async function assertNotBanned(accountId: string): Promise<void> {
    if (await identity.isBanned(accountId)) throw serverError("BANNED", "This account is suspended");
  }

  // -- clocks (see the Clocks section above) --------------------------------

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

  /** Fresh guest accounts one client network may mint: a burst, then one per refill. */
  const mintBuckets = new Map<string, { tokens: number; at: number }>();
  mintGuardsByServer.set(io, (socket) => {
    const ip = clientIp(socket);
    if (!mintLimit || ip === undefined) return;
    const now = Date.now();
    const bucket = mintBuckets.get(ip) ?? { tokens: mintLimit.burst, at: now };
    bucket.tokens = Math.min(mintLimit.burst, bucket.tokens + (now - bucket.at) / mintLimit.refillMs);
    bucket.at = now;
    mintBuckets.set(ip, bucket);
    if (bucket.tokens < 1) throw serverError("RATE_LIMITED", "Too many new accounts from this network");
    bucket.tokens -= 1;
  });

  const sweeper = setInterval(() => {
    for (const code of sweepRooms()) clearRoomClocks(code);
    const now = Date.now();
    for (const [ip, bucket] of mintBuckets) {
      if (mintLimit && bucket.tokens + (now - bucket.at) / mintLimit.refillMs >= mintLimit.burst)
        mintBuckets.delete(ip);
    }
  }, SWEEP_INTERVAL_MS);
  sweeper.unref?.();
  httpServer.on("close", () => clearInterval(sweeper));

  io.on("connection", (socket) => {
    if (rateLimit) {
      const bucket = { tokens: rateLimit.burst, at: Date.now() };
      socket.use((packet, next) => {
        const now = Date.now();
        bucket.tokens = Math.min(rateLimit.burst, bucket.tokens + ((now - bucket.at) / 1000) * rateLimit.perSecond);
        bucket.at = now;
        if (bucket.tokens >= 1) {
          bucket.tokens -= 1;
          next();
          return;
        }
        const ack: unknown = packet[packet.length - 1];
        if (typeof ack === "function") ack({ ok: false, error: "Too many requests", code: "RATE_LIMITED" });
      });
    }

    socket.on(
      "identity:hello",
      safeHandler<IdentityHelloPayload, IdentityHelloAckData>(async (payload, ack) => {
        const token = typeof payload?.token === "string" ? payload.token : undefined;
        const known = token ? await identity.resolveToken(token) : undefined;
        // A seat belongs to the account that took it: switching mid-match would
        // credit the match to one account and leave the other unable to resume.
        if (holdsLiveSeat(socket) && known?.playerId !== socket.data.accountId) {
          throw serverError("ALREADY_IN_ROOM", "Finish or leave the match before switching accounts");
        }
        if (!known) mintGuardsByServer.get(io)?.(socket);
        const { playerId, token: resolvedToken, wallet } = await identity.hello(token);
        // Mid-connection re-hellos that switch sessions are a designed flow
        // now (Phase 17: the client re-handshakes whenever its active
        // session changes) - when the resolved account changes, drop the
        // previous account's channel, exactly like wallet:login below:
        // quest:completed is targeted per account (see accountChannel), and
        // this socket is no longer that account.
        const previousAccountId = socket.data.accountId;
        if (previousAccountId && previousAccountId !== playerId) {
          // A finished room's seat stays with the account that played it.
          await releaseFinishedRoom(socket);
          socket.leave(accountChannel(previousAccountId));
        }
        socket.data.accountId = playerId;
        // The socket's wallet is the account's, always: a re-hello as another
        // account must not keep the previous wallet (its NFTs would serve
        // both), and a wallet-bound reconnect gets its wallet back unsigned.
        socket.data.walletAddress = wallet ?? undefined;
        socket.join(accountChannel(playerId));
        await points
          .touchActivity(playerId)
          .catch((err: unknown) => console.error("[realtime] activity write failed:", err));
        // `wallet` is additive (Phase 17): the client needs to know whether
        // the token it just presented belongs to a guest or to a
        // wallet-bound account, since a wallet-bound one may only be
        // PRESENTED while that wallet is connected - something only the
        // client can see.
        ack({ ok: true, playerId, token: resolvedToken, wallet });
      }),
    );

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

    // -- wallet (EIP-4361 challenges, see ../identity/siwe.ts) ------------

    socket.on(
      "wallet:nonce",
      safeHandler<WalletNoncePayload, WalletNonceAckData>((payload, ack) => {
        const address = validateWalletAddress(payload?.address);
        const purpose = validateWalletPurpose(payload?.purpose);
        // The SIWE domain is the page the user is on; only an allowlisted
        // one may be named, so a phishing origin can never get a message.
        const origin = socket.handshake.headers.origin;
        if (!isAllowedOrigin(origin, allowedOrigins)) {
          throw serverError("ORIGIN_NOT_ALLOWED", "Wallet sign-in needs an allowlisted Origin");
        }
        ack({ ok: true, ...challenges.issue({ owner: challengeOwner(socket), purpose, address, origin }) });
      }),
    );

    socket.on(
      "wallet:link",
      safeHandler<WalletLinkPayload, WalletLinkAckData>(async (payload, ack) => {
        const message = validateSignedMessage(payload?.message);
        const signature = validateSignature(payload?.signature);
        const owner = challengeOwners(socket);
        const linkedAddress = await challenges.verify({ owner, purpose: "link", message, signature });

        // Persist the link to the stable account (../identity/identity.ts):
        // throws WALLET_ALREADY_LINKED (wallet on another account) or
        // ACCOUNT_ALREADY_LINKED (account on another wallet). wallet:link may
        // come before any room, so this may create the socket's account.
        const accountId = await ensureAccountId(socket, identity);
        await identity.linkWallet(accountId, linkedAddress);

        socket.data.walletAddress = linkedAddress;
        ack({ ok: true, address: linkedAddress });
        // Quests finished as a guest pay their BP now that the account can earn them.
        await payOwedQuestPoints(io, accountId).catch((err: unknown) =>
          console.error(`[realtime] owed quest BP for ${accountId} failed:`, err),
        );

        // Only this account's own seat takes the wallet - whichever tab holds it.
        const seat = findActiveSeat(accountId);
        if (seat) {
          setPlayerWallet(seat.room, seat.player.playerId, linkedAddress);
          broadcastLobby(io, seat.room);
        }
      }),
    );

    socket.on(
      "wallet:login",
      safeHandler<WalletLoginPayload, WalletLoginAckData>(async (payload, ack) => {
        const message = validateSignedMessage(payload?.message);
        const signature = validateSignature(payload?.signature);

        // Switching accounts mid-room would misattribute the rest of the
        // match (quests, progression, streak). Checked before the challenge
        // is consumed, so the same signature works after room:leave; and
        // again after, in case a room was joined while verifying.
        const refuseInRoom = (): void => {
          if (holdsLiveSeat(socket)) {
            throw serverError("WALLET_LOGIN_IN_ROOM", "Leave the room before signing in with a wallet");
          }
        };
        refuseInRoom();
        const owner = challengeOwners(socket);
        const address = await challenges.verify({ owner, purpose: "login", message, signature });
        refuseInRoom();
        // A finished room's seat stays with the account that played it.
        await releaseFinishedRoom(socket);

        // Throws WALLET_NO_ACCOUNT when nothing is linked (login never
        // creates an account). The acked token is rotated; the old one is dead.
        const result = await identity.loginByWallet(address);
        // Non-null by construction: loginByWallet only resolves for a linked address.
        const wallet = result.wallet!;

        // Sockets still bound to this account hold the token just rotated
        // away (another device, or whoever stole it) - they go too, told why
        // first (the notice is flushed before the close).
        const kicked = io.in(accountChannel(result.playerId)).except(socket.id);
        kicked.emit("session:notice", { code: "SIGNED_IN_ELSEWHERE" });
        kicked.disconnectSockets(true);

        // Drop the previous account's channel: this socket is no longer that
        // account and must not keep receiving its quest:completed events.
        const previousAccountId = socket.data.accountId;
        if (previousAccountId && previousAccountId !== result.playerId) {
          socket.leave(accountChannel(previousAccountId));
        }
        socket.data.accountId = result.playerId;
        socket.data.walletAddress = wallet;
        socket.join(accountChannel(result.playerId));

        // The guest this device used until now is left behind: a referral it claimed moves to the
        // account signed in to when that one can still take it, and never counts for the guest.
        if (previousAccountId && previousAccountId !== result.playerId) {
          try {
            const code = (await identity.walletOf(previousAccountId))
              ? null
              : await referrals.release(previousAccountId);
            if (code) await claimReferral(result.playerId, code);
          } catch (err) {
            console.error(`[realtime] moving a referral to ${result.playerId} failed:`, err);
          }
        }
        ack({ ok: true, playerId: result.playerId, token: result.token, wallet });
      }),
    );

    // A challenge held by the account outlives this socket (it expires on its own).
    socket.on("disconnect", () => challenges.drop(socket.id));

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

    // -- plaza (global chat, see plaza/plaza.ts) -------------------------
    //
    // Deliberately NOT room-scoped: plaza:send broadcasts to every socket
    // with the Clubhouse open (CLUBHOUSE_CHANNEL, joined by plaza:history or
    // feed:history), never io.to(roomChannel(...)) - one global chat, see
    // docs/social-growth.mdx. Validation, trimming, rate limiting, and reply
    // rules (optional `replyTo`, max depth 1) all live in plaza.ts's
    // addMessage; this handler only forwards the raw payload in and the
    // resulting message (post or reply, same shape either way) out. History
    // stays flat/chronological - grouping replies under their post is a
    // client-side concern.

    socket.on(
      "plaza:send",
      safeHandler<PlazaSendPayload, PlazaSendAckData>(async (payload, ack) => {
        // accountId is attached ONLY if this socket already has one (see
        // plaza.ts's doc) - Plaza never forces identity creation just to
        // chat (guest play stays guest play).
        const accountId = socket.data.accountId;
        if (accountId) await assertNotBanned(accountId);
        await assertPlayed(accountId);
        // The name the account plays under (nameOf), unless a back office rename pinned
        // another one (plaza.ts still validates whichever is sent, and words a bad payload name).
        const requested = accountId
          ? await nameOf(accountId, payload?.nickname).catch(() => payload?.nickname)
          : payload?.nickname;
        const nickname =
          accountId && typeof requested === "string"
            ? await identity.nicknameFor(accountId, requested, false)
            : requested;
        const wallet = socket.data.walletAddress;
        const message = await plaza.addMessage(
          socket.id,
          { ...payload, nickname },
          undefined,
          accountId,
          wallet,
          (id) => ownsSkill(wallet, id),
        );
        ack({ ok: true, message });
        io.to(CLUBHOUSE_CHANNEL).emit("plaza:message", message);
        // Only a card of the sender's own last match counts as sharing a result.
        if (accountId && message.attachment && sharesLastMatch(accountId, message.attachment)) {
          await emitQuestEventWithCards(
            io,
            { type: "result_shared", playerId: accountId },
            { nickname: message.nickname, wallet },
          ).catch((err: unknown) => console.error("[realtime] result_shared quest event failed:", err));
        }
      }),
    );

    socket.on(
      "referral:claim",
      safeHandler<ReferralClaimPayload, ReferralClaimAckData>(async (payload, ack) => {
        const accountId = socket.data.accountId;
        if (!accountId) throw serverError("INVALID_PAYLOAD", "identity:hello first");
        await assertNotBanned(accountId);
        const code = typeof payload?.code === "string" ? payload.code.trim() : "";
        if (code.length === 0 || code.length > 16) throw serverError("INVALID_PAYLOAD", "code must be 1-16 characters");
        ack({ ok: true, result: await claimReferral(accountId, code) });
      }),
    );

    socket.on(
      "plaza:history",
      safeHandler<EmptyAckData, PlazaHistoryAckData>(async (_payload, ack) => {
        // Joined before the read: a message posted meanwhile is in the history or broadcast, never lost.
        socket.join(CLUBHOUSE_CHANNEL);
        ack({ ok: true, messages: await plaza.getHistory() });
      }),
    );

    socket.on(
      "plaza:report",
      safeHandler<PlazaReportPayload, PlazaReportAckData>(async (payload, ack) => {
        // Hiding a post takes the same standing as posting one: an existing
        // account (never minted here) that finished a match.
        const accountId = socket.data.accountId;
        if (!accountId) throw serverError("PLAY_FIRST", "Finish a match first");
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        // A report from an account that isn't established is kept for the back office but hides nothing.
        const result = await plaza.report(payload?.messageId, accountId, await established(accountId));
        if (!result) throw serverError("NOT_FOUND", "No such message");
        ack({ ok: true, hidden: result.hidden });
        if (result.hidden) io.to(CLUBHOUSE_CHANNEL).emit("plaza:hidden", { messageId: result.messageId });
      }),
    );

    socket.on(
      "club:list",
      safeHandler<EmptyAckData, ClubListAckData>(async (_payload, ack) => {
        const mine = socket.data.accountId ? await clubs.clubOf(socket.data.accountId) : undefined;
        ack({ ok: true, clubs: await clubs.list(periodKeyFor("weekly", today())), ...(mine ? { mine } : {}) });
      }),
    );

    socket.on(
      "club:get",
      safeHandler<ClubGetPayload, ClubGetAckData>(async (payload, ack) => {
        if (typeof payload?.clubId !== "string") throw serverError("INVALID_PAYLOAD", "clubId is required");
        ack({ ok: true, ...(await clubView(payload.clubId, socket.data.accountId)) });
      }),
    );

    socket.on(
      "club:create",
      safeHandler<ClubCreatePayload, ClubGetAckData>(async (payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        const nickname = await identity.nicknameFor(accountId, await nameOf(accountId, payload?.nickname));
        const member = { accountId, nickname, wallet: socket.data.walletAddress };
        const name = validateClubName(payload?.name);
        const tag = validateClubTag(payload?.tag);
        const clubId = await clubs.create(member, name, tag);
        if (clubCards.shouldPost(accountId, tag)) {
          await activity.add({ ...member, data: { kind: "club_joined", club: name, tag } });
        }
        ack({ ok: true, ...(await clubView(clubId, accountId)) });
      }),
    );

    socket.on(
      "club:join",
      safeHandler<ClubJoinPayload, ClubGetAckData>(async (payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        if (typeof payload?.clubId !== "string") throw serverError("INVALID_PAYLOAD", "clubId is required");
        const nickname = await identity.nicknameFor(accountId, await nameOf(accountId, payload?.nickname));
        const member = { accountId, nickname, wallet: socket.data.walletAddress };
        const clubId = await clubs.join(member, payload.clubId);
        const view = await clubView(clubId, accountId);
        if (clubCards.shouldPost(accountId, view.club.tag)) {
          await activity.add({ ...member, data: { kind: "club_joined", club: view.club.name, tag: view.club.tag } });
        }
        ack({ ok: true, ...view });
      }),
    );

    socket.on(
      "club:leave",
      safeHandler<EmptyAckData, EmptyAckData>(async (_payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await clubs.leave(accountId);
        ack({ ok: true });
      }),
    );

    socket.on(
      "feed:history",
      safeHandler<FeedHistoryPayload, FeedHistoryAckData>(async (payload, ack) => {
        socket.join(CLUBHOUSE_CHANNEL);
        const { before, beforeId } = parseFeedCursor(payload);
        ack({ ok: true, events: await activity.list(socket.data.accountId, before, undefined, beforeId) });
      }),
    );

    socket.on(
      "feed:react",
      safeHandler<FeedReactPayload, FeedReactAckData>(async (payload, ack) => {
        const accountId = await ensureAccountId(socket, identity);
        await assertNotBanned(accountId);
        await assertPlayed(accountId);
        if (typeof payload?.eventId !== "string" || !isStamp(payload?.stamp)) {
          throw serverError("INVALID_PAYLOAD", "eventId and a known stamp are required");
        }
        const result = await activity.react(payload.eventId, accountId, payload.stamp);
        if (!result) throw serverError("NOT_FOUND", "No such card");
        ack({ ok: true, ...result });
        io.to(CLUBHOUSE_CHANNEL).emit("feed:reaction", { eventId: result.eventId, reactions: result.reactions });
      }),
    );

    socket.on("disconnect", () => {
      const { roomCode, playerId } = socket.data;
      if (!roomCode || !playerId) return;
      void handleExit(roomCode, playerId, "disconnect").catch(logTimerError);
    });
  });

  return io;
}
