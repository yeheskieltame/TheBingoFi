/**
 * Integration tests for the realtime layer: real Socket.IO client <-> real
 * Socket.IO server (over a real ephemeral-port HTTP server), exercising
 * the whole path room:create -> room:join -> draft:start -> draft:submit
 * -> match:call the same way a browser client would, via the ack-callback
 * pattern. Engine/quest correctness is already covered by their own unit
 * tests - this file is about the transport/redaction/error-boundary layer
 * wired on top of them.
 */

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server as NodeHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

import { getProgress } from "../api/questStore.ts";
import { getProgression } from "../api/progressionStore.ts";
import {
  BOARD_SIZE,
  CELL_SWAP,
  DOUBLE_CALL,
  GHOST_CALL,
  NULLIFY,
  WILD_DAUB,
  type SkillInstance,
} from "@thebingofi/engine";
import { exampleQuests, periodKeyFor } from "@thebingofi/engine/quest";
import { EMPTY_PROGRESSION, MATCH_PLAYED_XP, MATCH_WON_XP } from "@thebingofi/engine/progression";
import type { QuestCompletedPayload } from "@thebingofi/protocol";
import { createSkillService } from "../chain/skillService.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { createReferralStore } from "../referral/referralStore.ts";
import { createClubStore } from "../social/clubStore.ts";
import {
  createPointsStore,
  type MatchRecord,
  type MatchRecordResult,
  type PointsStore,
  type PointsStoreOptions,
} from "../points/pointsStore.ts";
import { POINTS_CONFIG } from "@thebingofi/engine/points";
import {
  createRealtimeServer,
  type LoadoutResolver,
  type LoadoutVerifier,
  type RealtimeServerOptions,
} from "./server.ts";

type AckResponse = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string; code?: string };

/** 1..25 in row-major order. */
function identityBoard(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

/** identityBoard shifted by +1 (mod 25): [2,3,...,25,1] - still a valid, unrelated permutation. */
function shiftedBoard(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => ((i + 1) % BOARD_SIZE) + 1);
}

function emit(socket: ClientSocket, event: string, payload: unknown): Promise<AckResponse> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (response: AckResponse) => resolve(response));
  });
}

function waitForEvent<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, (payload: T) => resolve(payload)));
}

/** `promise`, or a rejection naming `what` after `ms` - for events a bug would never send. */
function within<T>(promise: Promise<T>, what: string, ms = 1_000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no ${what} within ${ms}ms`)), ms).unref()),
  ]);
}

/**
 * A pull-based queue over every `event` a socket receives, in order -
 * needed for the VS Bot test below, where a single socket receives a whole
 * SEQUENCE of match:state broadcasts (its own calls AND the bot's, all on
 * the same connection) and the test needs to consume them one at a time in
 * delivery order rather than racing multiple `.once` listeners against
 * each other.
 */
function eventQueue<T>(socket: ClientSocket, event: string): () => Promise<T> {
  const buffered: T[] = [];
  const waiters: ((value: T) => void)[] = [];
  socket.on(event, (payload: T) => {
    const waiter = waiters.shift();
    if (waiter) waiter(payload);
    else buffered.push(payload);
  });
  return () =>
    new Promise<T>((resolve) => {
      const next = buffered.shift();
      if (next !== undefined) resolve(next);
      else waiters.push(resolve);
    });
}

/** Recursively collects every array of exactly length 25 anywhere inside `value`. */
function collectBoardSizedArrays(value: unknown, out: unknown[][] = []): unknown[][] {
  if (Array.isArray(value)) {
    if (value.length === BOARD_SIZE) out.push(value);
    for (const item of value) collectBoardSizedArrays(item, out);
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) collectBoardSizedArrays(item, out);
  }
  return out;
}

/** The web app's origin - wallet:nonce only issues SIWE challenges to an allowlisted one. */
const TEST_ORIGIN = "http://localhost:3000";

/** Every test server: EOA-only signature checks (never an RPC) and TEST_ORIGIN allowlisted. */
const BASE_OPTS: RealtimeServerOptions = {
  allowedOrigins: [TEST_ORIGIN],
  signatureVerifier: {
    verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
  },
};

let httpServer: NodeHttpServer;
let port: number;
let sockets: ClientSocket[];

/**
 * Host calls first, no rate limit, Plaza posting open without a finished match, and every
 * opponent established (fresh test accounts' wins count), so scripted games stay deterministic.
 */
const TEST_DEFAULTS: RealtimeServerOptions = {
  rng: () => 0,
  rateLimit: false,
  plazaMinMatches: 0,
  isEstablished: async () => true,
};

beforeEach(async () => {
  httpServer = createServer();
  createRealtimeServer(httpServer, { ...BASE_OPTS, ...TEST_DEFAULTS });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  port = (httpServer.address() as AddressInfo).port;
  sockets = [];
});

afterEach(async () => {
  for (const socket of sockets) socket.disconnect();
  sockets = [];
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

function connectClient(): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://localhost:${port}`, {
      reconnection: false,
      forceNew: true,
      extraHeaders: { origin: TEST_ORIGIN },
    });
    sockets.push(socket);
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

/**
 * Runs `body` against a freshly created, fully independent realtime server
 * (its own httpServer/port/sockets, closed in a `finally`) rather than the
 * shared beforeEach/afterEach one above - needed for tests that require a
 * specific `RealtimeServerOptions` (a mock LoadoutVerifier, or none at all),
 * which the shared server (always created with no opts) can't provide.
 */
async function withServer<T>(
  opts: RealtimeServerOptions,
  body: (ctx: { connect: () => Promise<ClientSocket> }) => Promise<T>,
): Promise<T> {
  const srv = createServer();
  createRealtimeServer(srv, { ...BASE_OPTS, ...TEST_DEFAULTS, ...opts });
  await new Promise<void>((resolve) => srv.listen(0, resolve));
  const srvPort = (srv.address() as AddressInfo).port;
  const localSockets: ClientSocket[] = [];

  const connect = (): Promise<ClientSocket> =>
    new Promise((resolve, reject) => {
      const socket = ioClient(`http://localhost:${srvPort}`, {
        reconnection: false,
        forceNew: true,
        extraHeaders: { origin: TEST_ORIGIN },
      });
      localSockets.push(socket);
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", reject);
    });

  try {
    return await body({ connect });
  } finally {
    for (const socket of localSockets) socket.disconnect();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

/** wallet:nonce for `address` + `purpose`; returns the SIWE message to sign. */
async function requestChallenge(socket: ClientSocket, address: string, purpose: "link" | "login"): Promise<string> {
  const nonceRes = await emit(socket, "wallet:nonce", { address, purpose });
  assert.equal(nonceRes.ok, true, `wallet:nonce should succeed: ${JSON.stringify(nonceRes)}`);
  if (!nonceRes.ok) throw new Error("unreachable");
  return nonceRes.message as string;
}

/** wallet:nonce -> sign the returned message -> wallet:link, in one call. Returns the wallet:link ack. */
async function linkWallet(socket: ClientSocket, account: PrivateKeyAccount): Promise<AckResponse> {
  const message = await requestChallenge(socket, account.address, "link");
  const signature = await account.signMessage({ message });
  return emit(socket, "wallet:link", { message, signature });
}

/** The same nonce -> sign flow as linkWallet, ending in wallet:login instead. Returns the wallet:login ack. */
async function loginWithWallet(socket: ClientSocket, account: PrivateKeyAccount): Promise<AckResponse> {
  const message = await requestChallenge(socket, account.address, "login");
  const signature = await account.signMessage({ message });
  return emit(socket, "wallet:login", { message, signature });
}

interface TwoPlayerMatch {
  readonly host: ClientSocket;
  readonly guest: ClientSocket;
  readonly hostId: string;
  readonly guestId: string;
  readonly code: string;
  /** The very first match:state each side received, i.e. right as the room flipped to "playing" (calledNumbers still empty). */
  readonly hostFirstMatchState: Record<string, unknown>;
  readonly guestFirstMatchState: Record<string, unknown>;
}

/**
 * Full setup through the socket API: host creates a room, guest joins,
 * host starts the draft, host submits identityBoard(), guest submits
 * shiftedBoard(). Once both boards are in, the room flips to "playing"
 * with the host on turn 0 (host joins first, turn order = join order).
 *
 * The submitBoard ack that completes the draft also triggers the first
 * match:state broadcast, so the "first match:state" listeners are attached
 * before that submit fires - a listener attached afterwards would miss it.
 */
async function setupTwoPlayerMatch(): Promise<TwoPlayerMatch> {
  const host = await connectClient();
  const guest = await connectClient();

  const created = await emit(host, "room:create", { nickname: "Host" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;
  const hostId = created.playerId as string;

  const joined = await emit(guest, "room:join", { code, nickname: "Guest" });
  assert.equal(joined.ok, true);
  if (!joined.ok) throw new Error("unreachable");
  const guestId = joined.playerId as string;

  const started = await emit(host, "draft:start", {});
  assert.equal(started.ok, true);

  const hostSubmit = await emit(host, "draft:submit", { numbers: identityBoard() });
  assert.equal(hostSubmit.ok, true);

  const hostFirstMatchStatePromise = waitForEvent<Record<string, unknown>>(host, "match:state");
  const guestFirstMatchStatePromise = waitForEvent<Record<string, unknown>>(guest, "match:state");

  const guestSubmit = await emit(guest, "draft:submit", { numbers: shiftedBoard() });
  assert.equal(guestSubmit.ok, true);

  const [hostFirstMatchState, guestFirstMatchState] = await Promise.all([
    hostFirstMatchStatePromise,
    guestFirstMatchStatePromise,
  ]);

  return { host, guest, hostId, guestId, code, hostFirstMatchState, guestFirstMatchState };
}

test("full 2-player game: alternating calls to a winner, match:ended fires with the right winner", async () => {
  const { host, guest, hostId, guestId } = await setupTwoPlayerMatch();

  // identityBoard (host) vs shiftedBoard (guest), alternating 1..21 starting
  // with the host: both cross 5 completed lines the instant 21 is called,
  // and the caller (host, since 21 is odd => host's turn) wins the tie -
  // same scenario proven deterministically in engine/match.test.ts.
  for (let n = 1; n <= 20; n++) {
    const caller = n % 2 === 1 ? host : guest;
    const result = await emit(caller, "match:call", { number: n });
    assert.equal(result.ok, true, `call ${n} should succeed`);
  }

  const matchEnded = waitForEvent<{ winnerId: string | null; tiedWith?: string[] }>(host, "match:ended");
  const finalCall = await emit(host, "match:call", { number: 21 });
  assert.equal(finalCall.ok, true);
  if (!finalCall.ok) throw new Error("unreachable");
  const finalView = finalCall.view as { status: string; winnerId?: string };
  assert.equal(finalView.status, "finished");
  assert.equal(finalView.winnerId, hostId);

  const endedPayload = await matchEnded;
  assert.equal(endedPayload.winnerId, hostId);
  assert.deepEqual(endedPayload.tiedWith, [guestId], "the guest hit BINGO on 21 too and lost the tie to the caller");

  // Anything after the end is MATCH_FINISHED, not "hasn't started yet".
  const late = await emit(guest, "match:call", { number: 22 });
  assert.equal(late.ok, false);
  if (!late.ok) assert.equal(late.code, "MATCH_FINISHED");
  const lateSkill = await emit(guest, "skill:use", { effectType: WILD_DAUB, args: {} });
  assert.equal(lateSkill.ok, false);
  if (!lateSkill.ok) assert.equal(lateSkill.code, "MATCH_FINISHED");
});

test("match:state redaction: a player's payload never contains another player's board", async () => {
  const { hostFirstMatchState: hostState, guestFirstMatchState: guestState } = await setupTwoPlayerMatch();

  assert.deepEqual(hostState.board, identityBoard());
  assert.deepEqual(guestState.board, shiftedBoard());

  // No opponent board anywhere: exactly one board-sized (25) array in each
  // payload, and it must be the viewer's own.
  const hostArrays = collectBoardSizedArrays(hostState);
  assert.equal(hostArrays.length, 1);
  assert.deepEqual(hostArrays[0], identityBoard());

  const guestArrays = collectBoardSizedArrays(guestState);
  assert.equal(guestArrays.length, 1);
  assert.deepEqual(guestArrays[0], shiftedBoard());

  // Public per-player entries carry no board field at all.
  const players = hostState.players as ReadonlyArray<Record<string, unknown>>;
  for (const player of players) {
    assert.equal("board" in player, false);
  }
});

test("calling out of turn returns an ack error, not a crash", async () => {
  const { guest } = await setupTwoPlayerMatch();

  // It's the host's turn (turn index 0); guest tries to call first.
  const result = await emit(guest, "match:call", { number: 7 });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.match(result.error, /turn/i);
});

test("an in-room action from a socket that never joined one acks NOT_IN_ROOM", async () => {
  const stray = await connectClient();

  for (const event of ["draft:start", "room:leave"]) {
    const res = await emit(stray, event, {});
    assert.equal(res.ok, false, `${event} should be rejected`);
    if (res.ok) throw new Error("unreachable");
    assert.equal(res.code, "NOT_IN_ROOM");
  }
});

test("calling out of turn acks a stable code: NOT_YOUR_TURN (engine code, surfaced through the room wrapper)", async () => {
  const { guest } = await setupTwoPlayerMatch();

  const result = await emit(guest, "match:call", { number: 7 });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "NOT_YOUR_TURN");
});

test("calling an already-called number returns an ack error", async () => {
  const { host, guest } = await setupTwoPlayerMatch();

  const first = await emit(host, "match:call", { number: 9 });
  assert.equal(first.ok, true);

  const duplicate = await emit(guest, "match:call", { number: 9 });
  assert.equal(duplicate.ok, false);
  if (duplicate.ok) throw new Error("unreachable");
  assert.match(duplicate.error, /already/i);
  assert.equal(duplicate.code, "NUMBER_ALREADY_CALLED");
});

test("joining a room with a nonexistent code returns an ack error", async () => {
  const client = await connectClient();

  const result = await emit(client, "room:join", { code: "ZZZZZZ", nickname: "Nobody" });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.match(result.error, /not found/i);
  assert.equal(result.code, "ROOM_NOT_FOUND");
});

test("a 6th join to an already-full (default 5-player) room returns an ack error", async () => {
  const host = await connectClient();
  const created = await emit(host, "room:create", { nickname: "Host" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;

  // 4 more joins fill the room to the default MAX_PLAYERS (5).
  for (let i = 0; i < 4; i++) {
    const guest = await connectClient();
    const joined = await emit(guest, "room:join", { code, nickname: `Guest${i}` });
    assert.equal(joined.ok, true, `join #${i + 2} should succeed`);
  }

  const overflow = await connectClient();
  const result = await emit(overflow, "room:join", { code, nickname: "OneTooMany" });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.match(result.error, /full/i);
});

test("a join into a full room acks a stable code: ROOM_FULL", async () => {
  const host = await connectClient();
  const created = await emit(host, "room:create", { nickname: "Host", maxPlayers: 2 });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;

  const guest = await connectClient();
  assert.equal((await emit(guest, "room:join", { code, nickname: "Guest" })).ok, true);

  const overflow = await connectClient();
  const result = await emit(overflow, "room:join", { code, nickname: "OneTooMany" });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "ROOM_FULL");
  // `error` stays the same English diagnostic - `code` is additive, never a replacement.
  assert.match(result.error, /full/i);
});

test("room:create maxPlayers is honored: a 3rd join to a 2-player room is rejected", async () => {
  const host = await connectClient();
  const created = await emit(host, "room:create", { nickname: "Host", maxPlayers: 2 });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;
  assert.equal((created.view as { maxPlayers: number }).maxPlayers, 2);

  const guest = await connectClient();
  const joined = await emit(guest, "room:join", { code, nickname: "Guest" });
  assert.equal(joined.ok, true);

  const overflow = await connectClient();
  const result = await emit(overflow, "room:join", { code, nickname: "OneTooMany" });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.match(result.error, /full/i);
});

// -- matchmaking: room:list, room:quick, room:createBot (docs/gameplay.mdx) --

test("room:list lists public rooms with an open slot, hides private rooms, and drops full rooms", async () => {
  const publicHost = await connectClient();
  const publicCreated = await emit(publicHost, "room:create", {
    nickname: "PublicHost",
    isPublic: true,
    maxPlayers: 3,
  });
  assert.equal(publicCreated.ok, true);
  if (!publicCreated.ok) throw new Error("unreachable");
  const publicCode = publicCreated.code as string;

  const privateHost = await connectClient();
  const privateCreated = await emit(privateHost, "room:create", { nickname: "PrivateHost" });
  assert.equal(privateCreated.ok, true);
  if (!privateCreated.ok) throw new Error("unreachable");
  const privateCode = privateCreated.code as string;

  const fullHost = await connectClient();
  const fullCreated = await emit(fullHost, "room:create", { nickname: "FullHost", isPublic: true, maxPlayers: 2 });
  assert.equal(fullCreated.ok, true);
  if (!fullCreated.ok) throw new Error("unreachable");
  const fullCode = fullCreated.code as string;
  const fullGuest = await connectClient();
  const fullJoin = await emit(fullGuest, "room:join", { code: fullCode, nickname: "FullGuest" });
  assert.equal(fullJoin.ok, true);

  const lister = await connectClient();
  const listRes = await emit(lister, "room:list", {});
  assert.equal(listRes.ok, true);
  if (!listRes.ok) throw new Error("unreachable");
  const rooms = listRes.rooms as {
    code: string;
    hostNickname: string;
    playerCount: number;
    maxPlayers: number;
    mode: string;
  }[];

  const publicEntry = rooms.find((r) => r.code === publicCode);
  assert.deepEqual(
    publicEntry,
    { code: publicCode, hostNickname: "PublicHost", playerCount: 1, maxPlayers: 3, mode: "casual" },
    "public room with an open slot should be listed, with only the summary fields",
  );

  assert.ok(!rooms.some((r) => r.code === privateCode), "a private room must never be listed");
  assert.ok(!rooms.some((r) => r.code === fullCode), "a full room must not be listed even though it's public");
});

test("room:quick matches two players into the same auto-start room, which auto-starts the draft, and the match plays to completion", async () => {
  const a = await connectClient();
  const b = await connectClient();

  const first = await emit(a, "room:quick", { nickname: "Alice", size: 2 });
  assert.equal(first.ok, true);
  if (!first.ok) throw new Error("unreachable");
  assert.equal((first.view as { phase: string }).phase, "lobby", "not full yet - room:quick alone doesn't force draft");

  const draftBroadcastPromise = waitForEvent<{ phase: string }>(a, "room:state");
  const second = await emit(b, "room:quick", { nickname: "Bob", size: 2 });
  assert.equal(second.ok, true);
  if (!second.ok) throw new Error("unreachable");
  assert.equal(second.code, first.code, "the second room:quick call should join the same room, not create a new one");
  assert.equal(
    (second.view as { phase: string }).phase,
    "draft",
    "the room fills and auto-starts the draft with no host action",
  );

  const draftBroadcast = await draftBroadcastPromise;
  assert.equal(draftBroadcast.phase, "draft", "the other player sees the same auto-start via room:state");

  // From here on this is exactly setupTwoPlayerMatch's flow/board pair - a
  // (the room's creator, turn index 0) vs b, alternating 1..21 with a
  // winning the tie on 21 (see engine/match.test.ts for the underlying math).
  const aFirstMatchState = waitForEvent<Record<string, unknown>>(a, "match:state");
  const bFirstMatchState = waitForEvent<Record<string, unknown>>(b, "match:state");
  const aSubmit = await emit(a, "draft:submit", { numbers: identityBoard() });
  assert.equal(aSubmit.ok, true);
  const bSubmit = await emit(b, "draft:submit", { numbers: shiftedBoard() });
  assert.equal(bSubmit.ok, true);
  await Promise.all([aFirstMatchState, bFirstMatchState]);

  for (let n = 1; n <= 20; n++) {
    const caller = n % 2 === 1 ? a : b;
    const result = await emit(caller, "match:call", { number: n });
    assert.equal(result.ok, true, `call ${n} should succeed`);
  }

  const matchEnded = waitForEvent<{ winnerId: string | null }>(a, "match:ended");
  const finalCall = await emit(a, "match:call", { number: 21 });
  assert.equal(finalCall.ok, true);
  if (!finalCall.ok) throw new Error("unreachable");
  const finalView = finalCall.view as { status: string; winnerId?: string };
  assert.equal(finalView.status, "finished");
  assert.equal(finalView.winnerId, first.playerId);

  const ended = await matchEnded;
  assert.equal(ended.winnerId, first.playerId);
});

test("room:createBot: a full game against a Lv10 bot always runs to completion without hanging (botDelayMs 0), and the bot's board never leaks", async () => {
  await withServer({ botDelayMs: 0 }, async ({ connect }) => {
    const human = await connect();

    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 10 });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const humanId = created.playerId as string;
    const view = created.view as {
      phase: string;
      players: { playerId: string; nickname: string; isBot: boolean }[];
    };
    assert.equal(view.phase, "draft", "VS Bot skips the lobby entirely - match starts instantly");
    const botEntry = view.players.find((p) => p.isBot);
    assert.ok(botEntry, "expected exactly one bot player in the lobby view");
    assert.match(botEntry!.nickname, /Bot Lv10/);

    const nextState = eventQueue<Record<string, unknown>>(human, "match:state");
    const matchEnded = waitForEvent<{ winnerId: string | null }>(human, "match:ended");

    const submitRes = await emit(human, "draft:submit", { numbers: identityBoard() });
    assert.equal(submitRes.ok, true, `expected draft:submit to succeed: ${JSON.stringify(submitRes)}`);

    // First broadcast once both boards are in: calledNumbers still empty.
    let state = await nextState();
    assert.deepEqual(state.calledNumbers, []);
    // The bot's board must never appear anywhere in the human's own view.
    for (const player of state.players as Record<string, unknown>[]) {
      assert.equal("board" in player, false, "no player entry (including the bot's) may carry a board field");
    }

    const called = new Set<number>();
    let guard = 0;
    // Loop bound generously above the true worst case (<=25 calls total in
    // any bingo match) - this is a safety net against a genuine hang, not a
    // substitute for the match actually finishing.
    while (state.status !== "finished" && guard < 30) {
      guard++;
      if (state.currentTurnPlayerId === humanId) {
        let n = 1;
        while (called.has(n)) n++;
        called.add(n);
        const callRes = await emit(human, "match:call", { number: n });
        assert.equal(callRes.ok, true, `expected human's call to succeed: ${JSON.stringify(callRes)}`);
      }
      state = await nextState();
      for (const n of state.calledNumbers as number[]) called.add(n);
    }

    assert.equal(state.status, "finished", "the match must terminate, whoever wins");
    const ended = await matchEnded;
    assert.ok(
      ended.winnerId === humanId || ended.winnerId === botEntry!.playerId,
      `winner must be the human or the bot, got ${ended.winnerId}`,
    );
  });
});

test("room:createBot tutorial: the coached first match runs without a draft or turn clock, and nothing auto-plays", async () => {
  await withServer({ botDelayMs: 0, draftTimeoutMs: 50, turnTimeoutMs: 50 }, async ({ connect }) => {
    const human = await connect();
    const created = await emit(human, "room:createBot", { nickname: "Newbie", level: 1, tutorial: true });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const view = created.view as { phase: string; draftDeadline?: number };
    assert.equal(view.phase, "draft");
    assert.equal(view.draftDeadline, undefined, "no draft clock in the tutorial");

    const states = eventQueue<{ currentTurnPlayerId?: string; turnDeadline?: number; calledNumbers: number[] }>(
      human,
      "match:state",
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const still = await emit(human, "draft:submit", { numbers: identityBoard() });
    assert.equal(still.ok, true, "the board was not auto-locked while the player read the coach");

    let state = await states();
    while (state.currentTurnPlayerId !== created.playerId) state = await states();
    assert.equal(state.turnDeadline, undefined, "no turn clock on the player's turn either");
    const free = [...Array(25).keys()].map((i) => i + 1).find((n) => !state.calledNumbers.includes(n))!;
    await new Promise((resolve) => setTimeout(resolve, 200));
    const call = await emit(human, "match:call", { number: free });
    assert.equal(call.ok, true, "the turn was still the player's - it never timed out into an auto-call");
  });
});

test('room:createBot mode "standard": the bot plays its own skills and the match still runs to completion', async () => {
  let botSkillUses = 0;
  for (let attempt = 0; attempt < 20 && botSkillUses === 0; attempt++) {
    await withServer({ botDelayMs: 0 }, async ({ connect }) => {
      const human = await connect();
      const created = await emit(human, "room:createBot", { nickname: "Solo", level: 10, mode: "standard" });
      assert.equal(created.ok, true, JSON.stringify(created));
      if (!created.ok) throw new Error("unreachable");
      const humanId = created.playerId as string;
      assert.equal((created.view as { mode: string }).mode, "standard");

      human.on("skill:resolved", (payload: { playerId: string }) => {
        if (payload.playerId !== humanId) botSkillUses++;
      });
      const nextState = eventQueue<Record<string, unknown>>(human, "match:state");
      await emit(human, "draft:submit", { numbers: identityBoard() });

      let state = await nextState();
      // Lv10 always carries Nullify; a reactive card holds no number, so 25 stays callable for a skill-less human.
      assert.equal((state.reservedNumbers as number[]).length, 1, "only the bot's active card number is reserved");
      assert.ok(!(state.reservedNumbers as number[]).includes(25));
      let guard = 0;
      while (state.status !== "finished" && guard < 60) {
        guard++;
        if (state.currentTurnPlayerId === humanId && !state.pendingSkill) {
          const called = new Set([
            ...(state.calledNumbers as number[]),
            ...(state.lockedNumbers as number[]),
            ...(state.reservedNumbers as number[]),
          ]);
          let n = 25;
          while (called.has(n)) n--;
          const res = await emit(human, "match:call", { number: n });
          assert.equal(res.ok, true, JSON.stringify(res));
        }
        state = await nextState();
      }
      assert.equal(state.status, "finished", "the match must terminate");
    });
  }
  assert.ok(botSkillUses > 0, "a Lv10 bot with a skill uses it when it finishes a line");
});

test('room:createBot mode "standard": a Lv9 bot answers the human\'s Nullify window itself, long before the timeout', async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer(
    { botDelayMs: 0, verifyLoadout, resolveLoadout: mockResolveLoadout, nullifyTimeoutMs: 60_000 },
    async ({ connect }) => {
      const human = await connect();
      await linkWallet(human, privateKeyToAccount(generatePrivateKey()));
      const created = await emit(human, "room:createBot", { nickname: "Solo", level: 9, mode: "standard" });
      assert.equal(created.ok, true);
      if (!created.ok) throw new Error("unreachable");
      const humanId = created.playerId as string;
      const loadout = await emit(human, "loadout:set", { skillIds: [1] });
      assert.equal(loadout.ok, true, JSON.stringify(loadout));
      await emit(human, "draft:submit", { numbers: identityBoard() });

      const resolved = waitForEvent<{ playerId: string; nullified: boolean }>(human, "skill:resolved");
      const use = await emit(human, "skill:use", { effectType: WILD_DAUB, args: {} });
      assert.equal(use.ok, true, JSON.stringify(use));
      if (!use.ok) throw new Error("unreachable");
      const pending = (use.view as { pendingSkill?: { awaiting: string[] } }).pendingSkill;
      assert.ok(pending && pending.awaiting.length === 1, "the Lv9 bot holds Nullify, so a window opens");

      const result = await resolved;
      assert.equal(result.playerId, humanId);
      assert.equal(result.nullified, false, "a rival with 0 lines is not worth the bot's Nullify");
    },
  );
});

test('room:quick mode "standard" never pairs with a casual queue', async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const a = await connect();
    const b = await connect();
    const c = await connect();
    const casual = await emit(a, "room:quick", { nickname: "A", size: 2 });
    const standard = await emit(b, "room:quick", { nickname: "B", size: 2, mode: "standard" });
    const standard2 = await emit(c, "room:quick", { nickname: "C", size: 2, mode: "standard" });
    assert.ok(casual.ok && standard.ok && standard2.ok);
    if (!casual.ok || !standard.ok || !standard2.ok) throw new Error("unreachable");
    assert.notEqual(casual.code, standard.code);
    assert.equal(standard.code, standard2.code);
  });
});

test("room:createBot: a finished match folds progression into the HUMAN's account only - the bot seat records nothing", async () => {
  await withServer({ botDelayMs: 0 }, async ({ connect }) => {
    const human = await connect();

    // Explicit identity:hello (rather than the automatic anonymous
    // fallback) purely so the test knows the accountId progression is
    // recorded against - see server/API.md's "Identity" section.
    const hello = await emit(human, "identity:hello", {});
    assert.equal(hello.ok, true);
    if (!hello.ok) throw new Error("unreachable");
    const accountId = hello.playerId as string;

    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 1 });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const humanId = created.playerId as string;
    const view = created.view as { players: { playerId: string; isBot: boolean }[] };
    const botEntry = view.players.find((p) => p.isBot);
    assert.ok(botEntry, "expected exactly one bot player in the lobby view");

    // Quest rewards fold into progression on the very event that completes
    // them, so the expected xp is match xp PLUS the reward of every quest
    // that actually completed here - derived from the quest:completed
    // broadcasts and exampleQuests rather than hardcoded, since which
    // quests fire depends on how the match happens to play out.
    const questsCompleted: QuestCompletedPayload[] = [];
    human.on("quest:completed", (payload: QuestCompletedPayload) => questsCompleted.push(payload));

    const nextState = eventQueue<Record<string, unknown>>(human, "match:state");
    const matchEnded = waitForEvent<{ winnerId: string | null }>(human, "match:ended");

    const submitRes = await emit(human, "draft:submit", { numbers: identityBoard() });
    assert.equal(submitRes.ok, true, `expected draft:submit to succeed: ${JSON.stringify(submitRes)}`);

    let state = await nextState();
    const called = new Set<number>();
    let guard = 0;
    while (state.status !== "finished" && guard < 30) {
      guard++;
      if (state.currentTurnPlayerId === humanId) {
        let n = 1;
        while (called.has(n)) n++;
        called.add(n);
        const callRes = await emit(human, "match:call", { number: n });
        assert.equal(callRes.ok, true, `expected human's call to succeed: ${JSON.stringify(callRes)}`);
      }
      state = await nextState();
      for (const n of state.calledNumbers as number[]) called.add(n);
    }
    assert.equal(state.status, "finished", "the match must terminate, whoever wins");

    // match:ended is emitted only AFTER the server has awaited the quest +
    // progression fold (see server.ts's processQuestEvents call sites), and
    // both travel over this same connection - so the store is settled here.
    const ended = await matchEnded;
    const humanWon = ended.winnerId === humanId;

    let rewardXp = 0;
    for (const completed of questsCompleted) {
      const def = exampleQuests.find((q) => q.id === completed.questId);
      assert.ok(def, `quest:completed named an unknown quest: ${completed.questId}`);
      rewardXp += def!.reward.xp;
    }

    const progression = await getProgression(accountId);
    assert.equal(progression.matchesPlayed, 1, "exactly one match_played, however the match went");
    assert.equal(progression.wins, humanWon ? 1 : 0);
    assert.equal(progression.xp, MATCH_PLAYED_XP + (humanWon ? MATCH_WON_XP : 0) + rewardXp);

    // The synthetic VS Bot seat has no accountId at all, so nothing is ever
    // recorded under its ephemeral seat id either (see server.ts's
    // accountIdFor guards at both emitQuestEvent call sites).
    assert.deepEqual(await getProgression(botEntry!.playerId), EMPTY_PROGRESSION);
  });
});

test("room:createBot: lobby and match views carry isBot/botLevel for the bot seat only, not the human", async () => {
  await withServer({ botDelayMs: 0 }, async ({ connect }) => {
    const human = await connect();

    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 3 });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const humanId = created.playerId as string;
    const lobbyView = created.view as {
      players: { playerId: string; isBot: boolean; botLevel?: number }[];
    };

    const botLobbyEntry = lobbyView.players.find((p) => p.isBot);
    assert.ok(botLobbyEntry, "expected a bot seat in the lobby view");
    assert.equal(botLobbyEntry!.botLevel, 3, "bot seat's lobby view should carry its level");

    const humanLobbyEntry = lobbyView.players.find((p) => p.playerId === humanId);
    assert.ok(humanLobbyEntry, "expected the human's own seat in the lobby view");
    assert.equal(humanLobbyEntry!.isBot, false);
    assert.equal(humanLobbyEntry!.botLevel, undefined, "human seat must not carry botLevel");

    const nextState = eventQueue<{
      players: { playerId: string; isBot: boolean; botLevel?: number }[];
    }>(human, "match:state");
    const submitRes = await emit(human, "draft:submit", { numbers: identityBoard() });
    assert.equal(submitRes.ok, true, `expected draft:submit to succeed: ${JSON.stringify(submitRes)}`);

    const matchState = await nextState();
    const botMatchEntry = matchState.players.find((p) => p.isBot);
    assert.ok(botMatchEntry, "expected a bot seat in the match view");
    assert.equal(botMatchEntry!.botLevel, 3, "bot seat's match view should carry its level");

    const humanMatchEntry = matchState.players.find((p) => p.playerId === humanId);
    assert.ok(humanMatchEntry, "expected the human's own seat in the match view");
    assert.equal(humanMatchEntry!.isBot, false);
    assert.equal(humanMatchEntry!.botLevel, undefined, "human seat must not carry botLevel");
  });
});

test("room:leave from a VS Bot room deletes the room outright - no zombie room left with just the bot in it", async () => {
  await withServer({ botDelayMs: 0 }, async ({ connect }) => {
    const human = await connect();
    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 1 });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const code = created.code as string;

    // Match is already "playing" (bot submitted at creation, human submits now).
    const submitRes = await emit(human, "draft:submit", { numbers: identityBoard() });
    assert.equal(submitRes.ok, true, "match should be underway (bot already submitted at room creation)");

    const leaveRes = await emit(human, "room:leave", {});
    assert.equal(leaveRes.ok, true);

    const prober = await connect();
    const joinRes = await emit(prober, "room:join", { code, nickname: "Prober" });
    assert.equal(joinRes.ok, false);
    if (joinRes.ok) throw new Error("unreachable");
    assert.match(joinRes.error, /not found/i, "the room must be gone entirely, not just aborted");
  });
});

test("a VS Bot room whose human disconnects mid-draft is gone once the reconnect grace expires", async () => {
  await withServer({ reconnectGraceMs: 30 }, async ({ connect }) => {
    const human = await connect();
    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 1 });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const code = created.code as string;
    assert.equal((created.view as { phase: string }).phase, "draft");
    assert.equal(typeof (created.view as { draftDeadline?: number }).draftDeadline, "number");

    human.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 120));

    const prober = await connect();
    const joinRes = await emit(prober, "room:join", { code, nickname: "Prober" });
    assert.equal(joinRes.ok, false);
    if (joinRes.ok) throw new Error("unreachable");
    assert.match(joinRes.error, /not found/i);
  });
});

test("the winner receives quest:completed for the daily win-1-match quest", async () => {
  const { host, guest, hostId } = await setupTwoPlayerMatch();

  const dailyWinQuest = exampleQuests.find((q) => q.id === "daily_win_1_match");
  assert.ok(dailyWinQuest, "exampleQuests must define daily_win_1_match");

  for (let n = 1; n <= 20; n++) {
    const caller = n % 2 === 1 ? host : guest;
    await emit(caller, "match:call", { number: n });
  }

  // The winning call also completes the diagonal line quest on the same
  // event, so quest:completed may fire more than once here - collect
  // everything and look for the win quest specifically, rather than
  // assuming it's the first one emitted.
  const questsCompleted: QuestCompletedPayload[] = [];
  host.on("quest:completed", (payload: QuestCompletedPayload) => questsCompleted.push(payload));

  const matchEnded = waitForEvent(host, "match:ended");
  const finalCall = await emit(host, "match:call", { number: 21 });
  assert.equal(finalCall.ok, true);
  if (!finalCall.ok) throw new Error("unreachable");
  assert.equal((finalCall.view as { winnerId?: string }).winnerId, hostId);

  // match:ended is emitted after quest:completed within the same handler,
  // and both travel over the same connection, so by the time match:ended
  // is received every quest:completed from this call has already arrived.
  await matchEnded;

  const winQuestPayload = questsCompleted.find((q) => q.questId === dailyWinQuest!.id);
  assert.ok(
    winQuestPayload,
    `expected a quest:completed for ${dailyWinQuest!.id}, got: ${JSON.stringify(questsCompleted)}`,
  );
  // title travels over the wire as an object now (LocalizedText), not a bare
  // string - assert.equal is strict (=== under node:assert/strict), which
  // would fail on two structurally-equal-but-distinct objects, so this needs
  // deepEqual; also assert both languages actually arrived, not just "some
  // object".
  assert.deepEqual(winQuestPayload.title, dailyWinQuest!.title);
  assert.equal(winQuestPayload.title.en, dailyWinQuest!.title.en);
  assert.ok(winQuestPayload.title.en.length > 0, "en title present");
  assert.equal(winQuestPayload.title.ko, dailyWinQuest!.title.ko);
  assert.ok(winQuestPayload.title.ko.length > 0, "ko title present");
});

// -- identity (server/API.md's "Identity" section) -------------------------
//
// identity:hello establishes a STABLE accountId (../identity/identity.ts),
// distinct from the ephemeral per-room playerId room:create/join/etc.
// return. These tests exercise the handshake itself directly; the big
// regression test below ("quest progress accumulates across separate
// matches...") proves the actual bug this fixes.

test("identity:hello with no token creates a new identity; reusing the returned token resolves to the SAME playerId and the SAME token", async () => {
  const socket = await connectClient();

  const first = await emit(socket, "identity:hello", {});
  assert.equal(first.ok, true, `expected success, got: ${JSON.stringify(first)}`);
  if (!first.ok) throw new Error("unreachable");
  const playerId = first.playerId as string;
  const token = first.token as string;
  assert.equal(typeof playerId, "string");
  assert.equal(typeof token, "string");
  assert.ok(token.length >= 32, "token should be a substantial random string, not something guessable");

  const second = await emit(socket, "identity:hello", { token });
  assert.equal(second.ok, true);
  if (!second.ok) throw new Error("unreachable");
  assert.equal(second.playerId, playerId, "reusing the token must resolve to the same account");
  assert.equal(second.token, token, "the token must never rotate on reuse");
});

test("identity:hello with an unknown/foreign token creates a brand-new identity rather than failing", async () => {
  const socket = await connectClient();
  const res = await emit(socket, "identity:hello", { token: "not-a-real-token-ever-issued-by-anyone" });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error("unreachable");
  assert.equal(typeof res.playerId, "string");
  assert.ok((res.playerId as string).length > 0);
});

test("identity persists across a full reconnect: a fresh socket presenting the saved token resolves to the same playerId", async () => {
  const first = await connectClient();
  const helloRes = await emit(first, "identity:hello", {});
  assert.equal(helloRes.ok, true);
  if (!helloRes.ok) throw new Error("unreachable");
  const playerId = helloRes.playerId as string;
  const token = helloRes.token as string;
  first.disconnect();

  const second = await connectClient();
  const rehello = await emit(second, "identity:hello", { token });
  assert.equal(rehello.ok, true);
  if (!rehello.ok) throw new Error("unreachable");
  assert.equal(rehello.playerId, playerId);
});

test("switching accounts mid-connection leaves the old account channel: neither a re-hello nor a wallet:login keeps delivering the abandoned account's quest:completed events", async () => {
  // Account X is established on spectatorA, which then re-hellos token-less
  // into a brand-new account - the Phase 17 designed session-change flow.
  // Without the hello channel leave it would keep receiving X's events.
  const spectatorA = await connectClient();
  const first = await emit(spectatorA, "identity:hello", {});
  assert.equal(first.ok, true);
  if (!first.ok) throw new Error("unreachable");
  const abandonedId = first.playerId as string;
  const abandonedToken = first.token as string;

  const switched = await emit(spectatorA, "identity:hello", {});
  assert.equal(switched.ok, true);
  if (!switched.ok) throw new Error("unreachable");
  assert.notEqual(switched.playerId, abandonedId, "a token-less re-hello mints a different account");

  // spectatorB abandons the SAME account through wallet:login instead - the
  // login handler's own channel leave (Task 1's parked finding). The wallet
  // it signs in to was linked by a separate socket, so the login has an
  // account to recover; note the login rotates THAT account's token, not
  // X's, so X's token below still resumes X.
  const walletAccount = privateKeyToAccount(generatePrivateKey());
  const linker = await connectClient();
  assert.equal((await linkWallet(linker, walletAccount)).ok, true);

  const spectatorB = await connectClient();
  const resumedB = await emit(spectatorB, "identity:hello", { token: abandonedToken });
  assert.equal(resumedB.ok, true);
  if (!resumedB.ok) throw new Error("unreachable");
  assert.equal(resumedB.playerId, abandonedId);
  assert.equal((await loginWithWallet(spectatorB, walletAccount)).ok, true);

  // Account X now lives on `host`, which wins a match - quest:completed for
  // X is emitted to X's account channel.
  const host = await connectClient();
  const resumed = await emit(host, "identity:hello", { token: abandonedToken });
  assert.equal(resumed.ok, true);
  if (!resumed.ok) throw new Error("unreachable");
  assert.equal(resumed.playerId, abandonedId, "hello never rotates a valid token");

  const guest = await connectClient();
  const created = await emit(host, "room:create", { nickname: "Host" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  assert.equal((await emit(guest, "room:join", { code: created.code as string, nickname: "Guest" })).ok, true);
  assert.equal((await emit(host, "draft:start", {})).ok, true);
  assert.equal((await emit(host, "draft:submit", { numbers: identityBoard() })).ok, true);
  assert.equal((await emit(guest, "draft:submit", { numbers: shiftedBoard() })).ok, true);

  const hostQuests: QuestCompletedPayload[] = [];
  const strayA: QuestCompletedPayload[] = [];
  const strayB: QuestCompletedPayload[] = [];
  host.on("quest:completed", (payload: QuestCompletedPayload) => hostQuests.push(payload));
  spectatorA.on("quest:completed", (payload: QuestCompletedPayload) => strayA.push(payload));
  spectatorB.on("quest:completed", (payload: QuestCompletedPayload) => strayB.push(payload));

  // identityBoard vs shiftedBoard, host calling the odd numbers: host wins
  // on 21 - the same deterministic scenario as the full-game test above.
  for (let n = 1; n <= 20; n++) {
    const caller = n % 2 === 1 ? host : guest;
    assert.equal((await emit(caller, "match:call", { number: n })).ok, true);
  }
  const matchEnded = waitForEvent(host, "match:ended");
  assert.equal((await emit(host, "match:call", { number: 21 })).ok, true);
  await matchEnded;

  assert.ok(hostQuests.length > 0, "the account's live socket receives its quest events");
  // One ack round-trip per spectator connection: any (wrongly) targeted
  // quest:completed was enqueued before it, so the ack's arrival proves
  // nothing is still in flight for these sockets.
  assert.equal((await emit(spectatorA, "room:list", {})).ok, true);
  assert.equal((await emit(spectatorB, "room:list", {})).ok, true);
  assert.deepEqual(strayA, [], "a re-hello that switched accounts must leave the abandoned account's channel");
  assert.deepEqual(strayB, [], "a wallet:login that switched accounts must leave the abandoned account's channel");
});

test("wallet:link rejects a wallet already linked to a DIFFERENT account (one wallet = one account) - neither socket ever called identity:hello, proving the automatic anonymous fallback also participates in the same uniqueness rule", async () => {
  const a = await connectClient();
  const b = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const linkA = await linkWallet(a, account);
  assert.equal(linkA.ok, true, `expected first link to succeed: ${JSON.stringify(linkA)}`);

  const linkB = await linkWallet(b, account);
  assert.equal(linkB.ok, false);
  if (linkB.ok) throw new Error("unreachable");
  assert.match(linkB.error, /wallet|account/i);
  assert.equal(linkB.code, "WALLET_ALREADY_LINKED");
});

test("quest progress accumulates across separate matches for the SAME identified account, even across a full disconnect/reconnect - the bug this task fixes", async () => {
  // Regression test for the exact problem described in CLAUDE.md/this
  // task's spec: rooms.ts hands out a brand-new randomUUID() playerId on
  // every room:create/join, so keying quest progress on THAT id used to
  // reset progress every match. Now progress is keyed on the stable
  // accountId (../identity/identity.ts) - this drives 2 FULL matches as the
  // SAME identity (reconnecting in between, to prove it survives that too)
  // and checks daily_play_3_matches' count reaches 2, not 1-then-reset-to-1.
  const playThreeMatchesQuest = exampleQuests.find((q) => q.id === "daily_play_3_matches");
  assert.ok(playThreeMatchesQuest, "exampleQuests must define daily_play_3_matches");

  async function playOneMatchAsHost(host: ClientSocket): Promise<void> {
    const guest = await connectClient();

    const created = await emit(host, "room:create", { nickname: "Host" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const code = created.code as string;

    const joined = await emit(guest, "room:join", { code, nickname: "Guest" });
    assert.equal(joined.ok, true);

    const started = await emit(host, "draft:start", {});
    assert.equal(started.ok, true);

    const hostFirstMatchStatePromise = waitForEvent<Record<string, unknown>>(host, "match:state");
    const guestFirstMatchStatePromise = waitForEvent<Record<string, unknown>>(guest, "match:state");
    const hostSubmit = await emit(host, "draft:submit", { numbers: identityBoard() });
    assert.equal(hostSubmit.ok, true);
    const guestSubmit = await emit(guest, "draft:submit", { numbers: shiftedBoard() });
    assert.equal(guestSubmit.ok, true);
    await Promise.all([hostFirstMatchStatePromise, guestFirstMatchStatePromise]);

    for (let n = 1; n <= 20; n++) {
      const caller = n % 2 === 1 ? host : guest;
      const result = await emit(caller, "match:call", { number: n });
      assert.equal(result.ok, true, `call ${n} should succeed`);
    }

    const matchEnded = waitForEvent(host, "match:ended");
    const finalCall = await emit(host, "match:call", { number: 21 });
    assert.equal(finalCall.ok, true);
    await matchEnded;
  }

  // Match 1: a freshly-connected socket establishes its identity first via
  // identity:hello, then plays as host.
  const hostSocket1 = await connectClient();
  const hello = await emit(hostSocket1, "identity:hello", {});
  assert.equal(hello.ok, true);
  if (!hello.ok) throw new Error("unreachable");
  const accountId = hello.playerId as string;
  const token = hello.token as string;

  await playOneMatchAsHost(hostSocket1);

  const progressAfterMatch1 = await getProgress(accountId);
  const entryAfterMatch1 = progressAfterMatch1.find(
    (p) => p.questId === playThreeMatchesQuest!.id && p.periodKey === new Date().toISOString().slice(0, 10),
  );
  assert.ok(entryAfterMatch1, "expected progress on daily_play_3_matches after 1 match");
  assert.equal(entryAfterMatch1!.count, 1);

  // Full disconnect + reconnect with a BRAND NEW socket, resuming the SAME
  // identity via the saved token - this is the part that used to be
  // impossible: the old ephemeral-playerId-as-quest-key design had no way
  // to recognize "this is the same player" across a reconnect at all.
  hostSocket1.disconnect();
  const hostSocket2 = await connectClient();
  const rehello = await emit(hostSocket2, "identity:hello", { token });
  assert.equal(rehello.ok, true);
  if (!rehello.ok) throw new Error("unreachable");
  assert.equal(rehello.playerId, accountId, "reconnecting with the saved token must resume the same account");

  await playOneMatchAsHost(hostSocket2);

  const progressAfterMatch2 = await getProgress(accountId);
  const entryAfterMatch2 = progressAfterMatch2.find(
    (p) => p.questId === playThreeMatchesQuest!.id && p.periodKey === new Date().toISOString().slice(0, 10),
  );
  assert.ok(entryAfterMatch2, "expected progress on daily_play_3_matches after 2 matches");
  assert.equal(entryAfterMatch2!.count, 2, "progress must ACCUMULATE across matches/reconnects, not reset");
  assert.equal(entryAfterMatch2!.completed, false, "target is 3 - not yet completed after 2 matches");
});

// -- wallet link ----------------------------------------------------------
//
// Real SIWE flow, no chain involved: BASE_OPTS's verifier is viem's
// standalone verifyMessage (pure signature recovery), so these use real
// viem accounts end-to-end. Contract-wallet, origin and field-tampering
// cases live in walletAuth.test.ts.

test("wallet:nonce then wallet:link with a valid signature succeeds and lowercases the address", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const linkRes = await linkWallet(socket, account);
  assert.equal(linkRes.ok, true, `expected success, got: ${JSON.stringify(linkRes)}`);
  if (!linkRes.ok) throw new Error("unreachable");
  assert.equal(linkRes.address, account.address.toLowerCase());
});

test("wallet:link rejects a signature from a different key than the claimed address", async () => {
  const socket = await connectClient();
  const claimedAccount = privateKeyToAccount(generatePrivateKey());
  const signerAccount = privateKeyToAccount(generatePrivateKey());

  const message = await requestChallenge(socket, claimedAccount.address, "link");
  const signature = await signerAccount.signMessage({ message });

  const linkRes = await emit(socket, "wallet:link", { message, signature });
  assert.equal(linkRes.ok, false);
  if (linkRes.ok) throw new Error("unreachable");
  assert.match(linkRes.error, /signature/i);
  assert.equal(linkRes.code, "WALLET_SIGNATURE_INVALID");
});

test("wallet:link rejects a corrupted signature", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const message = await requestChallenge(socket, account.address, "link");
  const validSignature = await account.signMessage({ message });
  // Flip the last hex character - still well-formed hex, just cryptographically wrong.
  const lastChar = validSignature.at(-1)!;
  const flippedChar = lastChar === "0" ? "1" : "0";
  const corruptedSignature = validSignature.slice(0, -1) + flippedChar;

  const linkRes = await emit(socket, "wallet:link", { message, signature: corruptedSignature });
  assert.equal(linkRes.ok, false);
  if (linkRes.ok) throw new Error("unreachable");
  // viem THROWS (rather than returning false) on a corrupted signature - that
  // throw must still surface as a signature failure, never a bare INTERNAL
  // with a viem-internal message on the wire.
  assert.equal(linkRes.code, "WALLET_SIGNATURE_INVALID");
  assert.match(linkRes.error, /signature/i);
});

test("wallet:link without a prior wallet:nonce is rejected", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());
  const message = "TheBingoFi wallet link\nnonce: made-up";
  const signature = await account.signMessage({ message });

  const linkRes = await emit(socket, "wallet:link", { message, signature });
  assert.equal(linkRes.ok, false);
  if (linkRes.ok) throw new Error("unreachable");
  assert.match(linkRes.error, /nonce/i);
  assert.equal(linkRes.code, "WALLET_NONCE_MISSING");
});

test("a nonce cannot be replayed: a second wallet:link after a successful one fails", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const message = await requestChallenge(socket, account.address, "link");
  const signature = await account.signMessage({ message });

  const first = await emit(socket, "wallet:link", { message, signature });
  assert.equal(first.ok, true);

  // Same signature/message, no new wallet:nonce requested in between.
  const replay = await emit(socket, "wallet:link", { message, signature });
  assert.equal(replay.ok, false);
  if (replay.ok) throw new Error("unreachable");
  assert.match(replay.error, /nonce/i);
  assert.equal(replay.code, "WALLET_NONCE_MISSING");
});

test("wallet:link before room:create carries the wallet into the new room's LobbyView", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const linkRes = await linkWallet(socket, account);
  assert.equal(linkRes.ok, true);

  const created = await emit(socket, "room:create", { nickname: "Alice" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const view = created.view as { players: { wallet?: string }[] };
  assert.equal(view.players[0]!.wallet, account.address.toLowerCase());
});

test("wallet:link after already joining a room updates and broadcasts room:state with the wallet", async () => {
  const host = await connectClient();
  const guest = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const created = await emit(host, "room:create", { nickname: "Host" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;

  // room:join itself triggers a room:state broadcast to everyone already in
  // the channel (including the joiner) - drain that one first so the
  // listener below can't race against it and resolve early with stale
  // (pre-link) state. See setupTwoPlayerMatch's comment for the same
  // pattern (attach-before-trigger) applied to match:state.
  const joinBroadcast = waitForEvent(guest, "room:state");
  await emit(guest, "room:join", { code, nickname: "Guest" });
  await joinBroadcast;

  const roomStatePromise = waitForEvent<{ players: { playerId: string; wallet?: string }[] }>(guest, "room:state");
  const linkRes = await linkWallet(host, account);
  assert.equal(linkRes.ok, true);

  const roomState = await roomStatePromise;
  const hostPlayerId = created.playerId as string;
  const hostEntry = roomState.players.find((p) => p.playerId === hostPlayerId);
  assert.equal(hostEntry?.wallet, account.address.toLowerCase());
});

// -- wallet login / sessions (Phase 17) -----------------------------------
//
// Same real-signature flow as the wallet:link tests above (viem accounts,
// no chain), but the other direction: proving ownership of a wallet to
// RECOVER the account already linked to it - the path a new device or a
// cleared localStorage has to take, since it has no token to present. See
// server/API.md's "Wallet login (sessions)" section.

test("identity:hello acks wallet: null for a guest account, and the linked address once wallet:link ran", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const hello = await emit(socket, "identity:hello", {});
  assert.equal(hello.ok, true);
  if (!hello.ok) throw new Error("unreachable");
  assert.equal(hello.wallet, null, "a fresh account is a guest");
  const token = hello.token as string;

  const linkRes = await linkWallet(socket, account);
  assert.equal(linkRes.ok, true, `expected link to succeed: ${JSON.stringify(linkRes)}`);

  const rehello = await emit(socket, "identity:hello", { token });
  assert.equal(rehello.ok, true);
  if (!rehello.ok) throw new Error("unreachable");
  assert.equal(rehello.playerId, hello.playerId, "the account itself is unchanged");
  assert.equal(rehello.token, token, "identity:hello still never rotates a valid token");
  assert.equal(rehello.wallet, account.address.toLowerCase());
});

test("wallet:login from a brand-new socket recovers the linked account with a ROTATED token, killing the old one", async () => {
  const first = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const hello = await emit(first, "identity:hello", {});
  assert.equal(hello.ok, true);
  if (!hello.ok) throw new Error("unreachable");
  const accountId = hello.playerId as string;
  const oldToken = hello.token as string;
  assert.equal((await linkWallet(first, account)).ok, true);
  first.disconnect();

  // A different device: no token at all, only the wallet.
  const fresh = await connectClient();
  const login = await loginWithWallet(fresh, account);
  assert.equal(login.ok, true, `expected login to succeed: ${JSON.stringify(login)}`);
  if (!login.ok) throw new Error("unreachable");
  assert.equal(login.playerId, accountId, "signing in must resolve the SAME account the wallet is linked to");
  assert.equal(login.wallet, account.address.toLowerCase());
  const newToken = login.token as string;
  assert.notEqual(newToken, oldToken, "the token must be rotated on every wallet:login");

  // Rotation on the wire: the pre-login token is dead (it mints a fresh
  // guest account instead of resuming the wallet-bound one), the new one
  // resumes it, wallet and all.
  const other = await connectClient();
  const withOldToken = await emit(other, "identity:hello", { token: oldToken });
  assert.equal(withOldToken.ok, true);
  if (!withOldToken.ok) throw new Error("unreachable");
  assert.notEqual(withOldToken.playerId, accountId, "the pre-login token must no longer resume the account");
  assert.equal(withOldToken.wallet, null);

  const withNewToken = await emit(await connectClient(), "identity:hello", { token: newToken });
  assert.equal(withNewToken.ok, true);
  if (!withNewToken.ok) throw new Error("unreachable");
  assert.equal(withNewToken.playerId, accountId);
  assert.equal(withNewToken.wallet, account.address.toLowerCase());
});

test("wallet:login carries the recovered account's wallet into the next room (no second wallet:link needed)", async () => {
  const owner = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());
  assert.equal((await linkWallet(owner, account)).ok, true);
  owner.disconnect();

  const fresh = await connectClient();
  assert.equal((await loginWithWallet(fresh, account)).ok, true);

  const created = await emit(fresh, "room:create", { nickname: "Alice" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const view = created.view as { players: { wallet?: string }[] };
  assert.equal(view.players[0]!.wallet, account.address.toLowerCase());
});

test("wallet:login rejects a signature from a different key than the claimed address", async () => {
  const owner = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());
  assert.equal((await linkWallet(owner, account)).ok, true);

  const socket = await connectClient();
  const impostor = privateKeyToAccount(generatePrivateKey());
  const message = await requestChallenge(socket, account.address, "login");
  const signature = await impostor.signMessage({ message });

  const loginRes = await emit(socket, "wallet:login", { message, signature });
  assert.equal(loginRes.ok, false, "a signature by another key must never unlock someone else's account");
  if (loginRes.ok) throw new Error("unreachable");
  assert.equal(loginRes.code, "WALLET_SIGNATURE_INVALID");
  assert.match(loginRes.error, /signature/i);
});

test("wallet:login on an address no account is linked to fails with WALLET_NO_ACCOUNT and creates nothing", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());

  const loginRes = await loginWithWallet(socket, account);
  assert.equal(loginRes.ok, false);
  if (loginRes.ok) throw new Error("unreachable");
  assert.equal(loginRes.code, "WALLET_NO_ACCOUNT");

  // "No account" must stay true afterwards: a failed login is not a
  // back-door registration - linking that same wallet from a guest account
  // still succeeds (it would answer WALLET_ALREADY_LINKED otherwise).
  assert.equal((await linkWallet(socket, account)).ok, true);
});

test("wallet:login is refused while the socket is in a room, and the unconsumed nonce still works after room:leave", async () => {
  const owner = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());
  assert.equal((await linkWallet(owner, account)).ok, true);
  owner.disconnect();

  const socket = await connectClient();
  assert.equal((await emit(socket, "room:create", { nickname: "Guest" })).ok, true);

  const message = await requestChallenge(socket, account.address, "login");
  const signature = await account.signMessage({ message });

  const inRoom = await emit(socket, "wallet:login", { message, signature });
  assert.equal(inRoom.ok, false, "switching accounts mid-room would misattribute quest/progression events");
  if (inRoom.ok) throw new Error("unreachable");
  assert.equal(inRoom.code, "WALLET_LOGIN_IN_ROOM");

  // The in-room refusal comes before the challenge is consumed, so the very
  // same signature works once the socket is out of the room.
  assert.equal((await emit(socket, "room:leave", {})).ok, true);
  const afterLeave = await emit(socket, "wallet:login", { message, signature });
  assert.equal(afterLeave.ok, true, `expected login to succeed after leaving: ${JSON.stringify(afterLeave)}`);
  if (!afterLeave.ok) throw new Error("unreachable");
  assert.equal(afterLeave.wallet, account.address.toLowerCase());
});

test("wallet:login without a prior wallet:nonce is rejected", async () => {
  const socket = await connectClient();
  const account = privateKeyToAccount(generatePrivateKey());
  const message = "TheBingoFi wallet link\nnonce: made-up";
  const signature = await account.signMessage({ message });

  const loginRes = await emit(socket, "wallet:login", { message, signature });
  assert.equal(loginRes.ok, false);
  if (loginRes.ok) throw new Error("unreachable");
  assert.equal(loginRes.code, "WALLET_NONCE_MISSING");
});

// -- mode + loadout ---------------------------------------------------------
//
// These use withServer(...) rather than the shared default server, since
// each needs its own RealtimeServerOptions (a mock LoadoutVerifier, or none
// at all to prove "standard" is rejected without one).

test('room:create with mode "standard" is rejected when no verifyLoadout is configured', async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    const res = await emit(socket, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.match(res.error, /chain/i);
    assert.equal(res.code, "CHAIN_UNAVAILABLE");
  });
});

test('room:create with mode "standard" succeeds when a verifyLoadout is configured, and defaults to "casual" otherwise', async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();

    const standardRes = await emit(socket, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(standardRes.ok, true);
    if (!standardRes.ok) throw new Error("unreachable");
    assert.equal((standardRes.view as { mode: string }).mode, "standard");

    const casualSocket = await connect();
    const casualRes = await emit(casualSocket, "room:create", { nickname: "Host2" });
    assert.equal(casualRes.ok, true);
    if (!casualRes.ok) throw new Error("unreachable");
    assert.equal((casualRes.view as { mode: string }).mode, "casual");
  });
});

test("loadout:set succeeds against a mock verifier and is broadcast (publicly) to every player in the room", async () => {
  const verifyLoadout: LoadoutVerifier = async (_owner, skillIds) => {
    assert.deepEqual(skillIds, [1, 2]);
    return { valid: true };
  };

  await withServer({ verifyLoadout }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    const account = privateKeyToAccount(generatePrivateKey());

    await linkWallet(host, account);
    const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const code = created.code as string;

    // Drain the join-triggered room:state broadcast before attaching the
    // listener for the loadout:set one - see the identical comment in the
    // wallet:link-after-joining test above.
    const joinBroadcast = waitForEvent(guest, "room:state");
    await emit(guest, "room:join", { code, nickname: "Guest" });
    await joinBroadcast;

    const guestRoomState = waitForEvent<{ players: { playerId: string; loadout?: number[] }[] }>(guest, "room:state");
    const setRes = await emit(host, "loadout:set", { skillIds: [1, 2] });
    assert.equal(setRes.ok, true, `expected success, got: ${JSON.stringify(setRes)}`);
    if (!setRes.ok) throw new Error("unreachable");
    const hostPlayerId = created.playerId as string;
    const setView = setRes.view as { players: { playerId: string; loadout?: number[] }[] };
    assert.deepEqual(setView.players.find((p) => p.playerId === hostPlayerId)?.loadout, [1, 2]);

    // The guest (who never set a loadout) also sees the host's picks - public by design.
    const guestState = await guestRoomState;
    assert.deepEqual(guestState.players.find((p) => p.playerId === hostPlayerId)?.loadout, [1, 2]);
  });
});

test("loadout:set is rejected in a casual room", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(socket, account);
    await emit(socket, "room:create", { nickname: "Host" }); // mode defaults to "casual"

    const res = await emit(socket, "loadout:set", { skillIds: [1] });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.match(res.error, /standard/i);
    assert.equal(res.code, "ROOM_MODE_UNAVAILABLE");
  });
});

test("loadout:set is rejected without a linked wallet", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();
    await emit(socket, "room:create", { nickname: "Host", mode: "standard" });

    const res = await emit(socket, "loadout:set", { skillIds: [1] });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.match(res.error, /wallet/i);
    assert.equal(res.code, "WALLET_NOT_LINKED");
  });
});

test("loadout:set is rejected with more than 2 skillIds", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(socket, account);
    await emit(socket, "room:create", { nickname: "Host", mode: "standard" });

    const res = await emit(socket, "loadout:set", { skillIds: [1, 2, 3] });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.match(res.error, /at most 2/i);
    assert.equal(res.code, "INVALID_PAYLOAD");
  });
});

test("loadout:set surfaces the chain verifier's rejection reason", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({
    valid: false,
    code: "LOADOUT_NOT_OWNED",
    reason: "Skill 9 is not owned by this address",
  });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(socket, account);
    await emit(socket, "room:create", { nickname: "Host", mode: "standard" });

    const res = await emit(socket, "loadout:set", { skillIds: [9] });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.equal(res.error, "Skill 9 is not owned by this address");
    assert.equal(res.code, "LOADOUT_NOT_OWNED");
  });
});

// The verifier's `reason` is a developer diagnostic, never something the
// server parses: the ack's code has to come from the verifier's own `code`
// even when the wording carries no recognizable keyword at all. This is the
// regression test for the old `/is not owned by/i` sniffing, which would
// have downgraded this to LOADOUT_INVALID.
test("loadout:set takes its code from the verifier, not from the wording of its reason", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({
    valid: false,
    code: "LOADOUT_NOT_OWNED",
    reason: "arbitrary text with no keywords",
  });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const socket = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(socket, account);
    await emit(socket, "room:create", { nickname: "Host", mode: "standard" });

    const res = await emit(socket, "loadout:set", { skillIds: [9] });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.equal(res.error, "arbitrary text with no keywords");
    assert.equal(res.code, "LOADOUT_NOT_OWNED");
  });
});

test("loadout:set is rejected once the match has started (playing phase)", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(host, account);

    const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const code = created.code as string;
    await emit(guest, "room:join", { code, nickname: "Guest" });

    await emit(host, "loadout:set", { skillIds: [1] });
    await emit(host, "draft:start", {});
    await emit(host, "draft:submit", { numbers: identityBoard() });
    await emit(guest, "draft:submit", { numbers: shiftedBoard() });

    const res = await emit(host, "loadout:set", { skillIds: [2] });
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.match(res.error, /phase/i);
    assert.equal(res.code, "WRONG_PHASE");
  });
});

test("loadout:set re-checks the phase after the chain answers: a match that started meanwhile rejects it", async () => {
  let entered!: () => void;
  let release!: () => void;
  const verifierEntered = new Promise<void>((resolve) => (entered = resolve));
  const gate = new Promise<void>((resolve) => (release = resolve));
  const verifyLoadout: LoadoutVerifier = async () => {
    entered();
    await gate; // a slow RPC
    return { valid: true };
  };
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    await linkWallet(host, privateKeyToAccount(generatePrivateKey()));

    const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    await emit(guest, "room:join", { code: created.code as string, nickname: "Guest" });
    await emit(host, "draft:start", {});

    const pendingSet = emit(host, "loadout:set", { skillIds: [1] });
    await verifierEntered;
    await emit(host, "draft:submit", { numbers: identityBoard() });
    const guestSubmit = await emit(guest, "draft:submit", { numbers: shiftedBoard() });
    assert.equal(guestSubmit.ok, true);
    if (!guestSubmit.ok) throw new Error("unreachable");
    assert.equal((guestSubmit.view as { phase: string }).phase, "playing");

    release();
    const res = await pendingSet;
    assert.equal(res.ok, false, "the ack must not claim a loadout was saved after the match started");
    if (res.ok) throw new Error("unreachable");
    assert.equal(res.code, "WRONG_PHASE");
  });
});

test("a player without a loadout can still draft and play a full match in a standard room", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(host, account);

    const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    const code = created.code as string;
    await emit(guest, "room:join", { code, nickname: "Guest" }); // guest: no wallet, no loadout

    await emit(host, "loadout:set", { skillIds: [1] });
    await emit(host, "draft:start", {});
    const hostSubmit = await emit(host, "draft:submit", { numbers: identityBoard() });
    assert.equal(hostSubmit.ok, true);
    const guestSubmit = await emit(guest, "draft:submit", { numbers: shiftedBoard() });
    assert.equal(guestSubmit.ok, true, "player without a loadout must still be able to submit a board and play");

    const callRes = await emit(host, "match:call", { number: 1 });
    assert.equal(callRes.ok, true);
  });
});

// -- skills (in-match) ------------------------------------------------------
//
// A "standard" room with a mock resolveLoadout (skillId -> SkillInstance,
// see rooms.ts's submitBoard/SubmitBoardOptions and CLAUDE.md step 1) so a
// match actually starts with real skill charges attached, then drives
// skill:use/skill:respond over the socket the same way a browser client
// would. skillId 1 -> WILD_DAUB, 2 -> NULLIFY, 3 -> DOUBLE_CALL, 4 -> GHOST_CALL,
// 5 -> CELL_SWAP.

const SKILL_CATALOG: Record<number, SkillInstance> = {
  1: { effectType: WILD_DAUB, chargesLeft: 2 },
  2: { effectType: NULLIFY, chargesLeft: 1 },
  3: { effectType: DOUBLE_CALL, chargesLeft: 1 },
  4: { effectType: GHOST_CALL, chargesLeft: 1 },
  5: { effectType: CELL_SWAP, chargesLeft: 1 },
};

const mockResolveLoadout: LoadoutResolver = async (_wallet, skillIds) => skillIds.map((id) => SKILL_CATALOG[id]!);

interface SkillMatchSetup {
  readonly host: ClientSocket;
  readonly guest: ClientSocket;
  readonly hostId: string;
  readonly guestId: string;
}

/**
 * A "standard" mode 2-player match already through draft: host holds
 * `hostSkillIds`, guest holds `guestSkillIds` (both resolved through
 * mockResolveLoadout above). Boards are identityBoard (host) / shiftedBoard
 * (guest) - same as setupTwoPlayerMatch, so calling 1..20 alternately
 * (host on odds, guest on evens) leaves both players just short of 5 lines,
 * same math the win-via-skill test below relies on.
 */
async function setupStandardSkillMatch(
  connect: () => Promise<ClientSocket>,
  hostSkillIds: readonly number[],
  guestSkillIds: readonly number[],
): Promise<SkillMatchSetup> {
  const host = await connect();
  const guest = await connect();

  await linkWallet(host, privateKeyToAccount(generatePrivateKey()));
  await linkWallet(guest, privateKeyToAccount(generatePrivateKey()));

  const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;
  const hostId = created.playerId as string;

  const joined = await emit(guest, "room:join", { code, nickname: "Guest" });
  assert.equal(joined.ok, true);
  if (!joined.ok) throw new Error("unreachable");
  const guestId = joined.playerId as string;

  if (hostSkillIds.length > 0) {
    const res = await emit(host, "loadout:set", { skillIds: hostSkillIds });
    assert.equal(res.ok, true, `host loadout:set should succeed: ${JSON.stringify(res)}`);
  }
  if (guestSkillIds.length > 0) {
    const res = await emit(guest, "loadout:set", { skillIds: guestSkillIds });
    assert.equal(res.ok, true, `guest loadout:set should succeed: ${JSON.stringify(res)}`);
  }

  await emit(host, "draft:start", {});
  const hostSubmit = await emit(host, "draft:submit", { numbers: identityBoard() });
  assert.equal(hostSubmit.ok, true);
  const guestSubmit = await emit(guest, "draft:submit", { numbers: shiftedBoard() });
  assert.equal(guestSubmit.ok, true);

  return { host, guest, hostId, guestId };
}

test("match start hands each seat's linked wallet to resolveLoadout", async () => {
  const seen: (string | undefined)[] = [];
  const resolveLoadout: LoadoutResolver = async (wallet, skillIds) => {
    seen.push(wallet);
    return mockResolveLoadout(wallet, skillIds);
  };
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    const account = privateKeyToAccount(generatePrivateKey());
    await linkWallet(host, account);

    const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    await emit(guest, "room:join", { code: created.code as string, nickname: "Guest" });
    await emit(host, "loadout:set", { skillIds: [1] });
    await emit(host, "draft:start", {});
    await emit(host, "draft:submit", { numbers: identityBoard() });
    await emit(guest, "draft:submit", { numbers: shiftedBoard() });

    assert.deepEqual(seen, [account.address.toLowerCase()]);
  });
});

test("with the chain unreachable at match start, the match still starts - without skills", async () => {
  const skills = createSkillService({
    client: {
      readContract: async () => {
        throw new Error("HTTP request failed: 503");
      },
    },
    addresses: {
      registryAddress: "0x1111111111111111111111111111111111111111",
      collectionAddress: "0x2222222222222222222222222222222222222222",
    },
    log: () => {},
  });
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: skills.resolveLoadout }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    await linkWallet(host, privateKeyToAccount(generatePrivateKey()));

    const created = await emit(host, "room:create", { nickname: "Host", mode: "standard" });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("unreachable");
    await emit(guest, "room:join", { code: created.code as string, nickname: "Guest" });
    await emit(host, "loadout:set", { skillIds: [1] });
    await emit(host, "draft:start", {});

    const hostState = waitForEvent<{ loadout?: unknown[] }>(host, "match:state");
    await emit(host, "draft:submit", { numbers: identityBoard() });
    const guestSubmit = await emit(guest, "draft:submit", { numbers: shiftedBoard() });
    assert.equal(guestSubmit.ok, true, `match start must not fail: ${JSON.stringify(guestSubmit)}`);
    if (!guestSubmit.ok) throw new Error("unreachable");
    assert.equal((guestSubmit.view as { phase: string }).phase, "playing");
    assert.deepEqual((await hostState).loadout ?? [], []);
  });
});

test("skill:use WILD_DAUB resolves immediately when no opponent holds NULLIFY, and never leaks into the opponent's match:state", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId } = await setupStandardSkillMatch(connect, [1], []); // guest: no loadout at all

    // Attached before triggering skill:use, so it can't miss the broadcast - see setupTwoPlayerMatch's comment.
    const guestMatchState = waitForEvent<{ daubedCells?: number[]; players: Record<string, unknown>[] }>(
      guest,
      "match:state",
    );
    const resolvedPromise = waitForEvent<{ playerId: string; effectType: string; nullified: boolean }>(
      host,
      "skill:resolved",
    );

    const useRes = await emit(host, "skill:use", { effectType: WILD_DAUB, args: {} });
    assert.equal(useRes.ok, true, `expected success, got: ${JSON.stringify(useRes)}`);
    if (!useRes.ok) throw new Error("unreachable");
    const hostView = useRes.view as { daubedCells?: number[]; pendingSkill?: unknown };
    assert.deepEqual(hostView.daubedCells, [6], "Wild Daub marks its card number, 7 (index 6)");
    assert.equal(hostView.pendingSkill, undefined, "no Nullify-capable opponent - resolves immediately");

    const resolved = await resolvedPromise;
    assert.deepEqual(resolved, { playerId: hostId, effectType: WILD_DAUB, nullified: false });

    const guestView = await guestMatchState;
    assert.ok(
      guestView.daubedCells === undefined || guestView.daubedCells.length === 0,
      "guest's OWN daubedCells is empty - they never used Wild Daub",
    );
    for (const player of guestView.players) {
      assert.equal("daubedCells" in player, false, "opponents' daubedCells must never appear in players[]");
      assert.equal("ghostNumbers" in player, false, "opponents' ghostNumbers must never appear in players[]");
    }
  });
});

test("skill:use opens a Nullify window when an opponent holds NULLIFY; skill:respond nullify:true cancels it", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId, guestId } = await setupStandardSkillMatch(connect, [1], [2]);

    // Persistent (not `.once`) collector attached before skill:use, so it
    // can't race against that first broadcast (pendingSkill set) still
    // being in flight when we'd otherwise attach a fresh listener right
    // before skill:respond - see the timeout test's comment for the same
    // hazard. Reading the LAST entry once skill:resolved has fired always
    // reflects skill:respond's own resolution, not the earlier one.
    const hostMatchStates: { daubedCells?: number[]; pendingSkill?: unknown }[] = [];
    host.on("match:state", (view: { daubedCells?: number[]; pendingSkill?: unknown }) => hostMatchStates.push(view));
    const pendingPromise = waitForEvent<{ playerId: string; effectType: string; awaiting: string[] }>(
      guest,
      "skill:pending",
    );

    const useRes = await emit(host, "skill:use", { effectType: WILD_DAUB, args: {} });
    assert.equal(useRes.ok, true);
    if (!useRes.ok) throw new Error("unreachable");
    const hostViewAfterUse = useRes.view as {
      pendingSkill?: { playerId: string; effectType: string; awaiting: string[] };
      turnDeadline?: number;
    };
    assert.deepEqual(hostViewAfterUse.pendingSkill, { playerId: hostId, effectType: WILD_DAUB, awaiting: [guestId] });
    assert.equal(hostViewAfterUse.turnDeadline, undefined, "the ack shows the clock paused, like the broadcast");

    const pending = await pendingPromise;
    assert.deepEqual(pending, { playerId: hostId, effectType: WILD_DAUB, awaiting: [guestId] });

    const resolvedPromise = waitForEvent<{
      playerId: string;
      effectType: string;
      nullified: boolean;
      nullifiedBy?: string;
    }>(host, "skill:resolved");
    const respondRes = await emit(guest, "skill:respond", { nullify: true });
    assert.equal(respondRes.ok, true, `expected success, got: ${JSON.stringify(respondRes)}`);

    const resolved = await resolvedPromise;
    assert.deepEqual(resolved, { playerId: hostId, effectType: WILD_DAUB, nullified: true, nullifiedBy: guestId });

    const lastHostState = hostMatchStates.at(-1);
    assert.ok(lastHostState, "host should have received at least one match:state broadcast");
    assert.equal(lastHostState!.pendingSkill, undefined);
    assert.ok(
      lastHostState!.daubedCells === undefined || lastHostState!.daubedCells.length === 0,
      "the daub never applied",
    );
  });
});

interface SkillView {
  calledNumbers: number[];
  currentTurnPlayerId?: string;
  board?: number[];
  ghostNumbers?: number[];
  pendingSkill?: unknown;
  lockedNumbers?: number[];
}

test("skill:use DOUBLE_CALL over the socket: 22 is called for everyone and the caster keeps the turn", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId, guestId } = await setupStandardSkillMatch(connect, [3], []);

    const useRes = await emit(host, "skill:use", { effectType: DOUBLE_CALL, args: {} });
    assert.equal(useRes.ok, true, JSON.stringify(useRes));
    if (!useRes.ok) throw new Error("unreachable");
    assert.deepEqual((useRes.view as SkillView).calledNumbers, [22]);
    assert.equal((useRes.view as SkillView).currentTurnPlayerId, hostId, "still the caster's turn");

    const guestEarly = await emit(guest, "match:call", { number: 2 });
    assert.equal(guestEarly.ok, false, "the rival cannot call before the caster's normal call");

    const call = await emit(host, "match:call", { number: 1 });
    assert.equal(call.ok, true);
    if (!call.ok) throw new Error("unreachable");
    const view = call.view as SkillView;
    assert.deepEqual(view.calledNumbers, [22, 1]);
    assert.equal(view.currentTurnPlayerId, guestId, "turn passes after the normal call");
  });
});

test("skill:use DOUBLE_CALL Nullified over the socket: the caster gets one normal call", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, guestId } = await setupStandardSkillMatch(connect, [3], [2]);

    const resolved = waitForEvent<{ nullified: boolean }>(host, "skill:resolved");
    const useRes = await emit(host, "skill:use", { effectType: DOUBLE_CALL, args: {} });
    assert.equal(useRes.ok, true);
    const respond = await emit(guest, "skill:respond", { nullify: true });
    assert.equal(respond.ok, true);
    assert.equal((await resolved).nullified, true);

    const call = await emit(host, "match:call", { number: 1 });
    assert.equal(call.ok, true);
    if (!call.ok) throw new Error("unreachable");
    assert.equal((call.view as SkillView).currentTurnPlayerId, guestId, "no bonus call after a Nullify");
  });
});

test("skill:use GHOST_CALL over the socket: 13 marks only the caster and nobody can call it afterwards", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId } = await setupStandardSkillMatch(connect, [4], []);

    // Persistent collector: a `.once` listener could catch an earlier broadcast (see setupTwoPlayerMatch's comment).
    const guestStates: SkillView[] = [];
    guest.on("match:state", (view: SkillView) => guestStates.push(view));
    const useRes = await emit(host, "skill:use", { effectType: GHOST_CALL, args: {} });
    assert.equal(useRes.ok, true, JSON.stringify(useRes));
    if (!useRes.ok) throw new Error("unreachable");
    const hostView = useRes.view as SkillView;
    assert.deepEqual(hostView.ghostNumbers, [13]);
    assert.deepEqual(hostView.calledNumbers, [], "a ghost call never reaches the shared called list");
    assert.equal(hostView.currentTurnPlayerId, hostId, "the caster still makes their normal call");

    assert.equal((await emit(host, "match:call", { number: 1 })).ok, true);
    const guestCall = await emit(guest, "match:call", { number: 13 });
    assert.equal(guestCall.ok, false, "the rival can never call 13");

    // Same-connection ordering: the guest's ack arrives after every broadcast before it.
    const guestView = guestStates.at(-1)!;
    assert.deepEqual(guestView.calledNumbers, [1]);
    assert.ok(!guestView.ghostNumbers?.includes(13), "13 is not marked for the rival");
    assert.deepEqual(guestView.lockedNumbers, [13], "everyone sees 13 is taken");
  });
});

test("skill:use CELL_SWAP over the socket resolves at once, even against a Nullify holder", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host } = await setupStandardSkillMatch(connect, [5], [2]);
    const before = identityBoard();

    const useRes = await emit(host, "skill:use", { effectType: CELL_SWAP, args: { cellIndex: 0 } });
    assert.equal(useRes.ok, true, JSON.stringify(useRes));
    if (!useRes.ok) throw new Error("unreachable");
    const view = useRes.view as SkillView;
    assert.equal(view.pendingSkill, undefined, "Cell Swap has no Nullify window");
    assert.equal(view.board![0], 12, "12 moved to the picked cell");
    assert.equal(view.board![11], before[0]);
  });
});

test("skill:respond nullify:false (pass) resolves the pending skill normally once every awaiting opponent has answered", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId } = await setupStandardSkillMatch(connect, [1], [2]);

    // Same persistent-collector reasoning as the test above. skill:resolved
    // is awaited on `host` too (not `guest`) so it's on the SAME connection
    // as the match:state collector - events on one connection are strictly
    // ordered, so by the time host sees skill:resolved it has necessarily
    // already seen the match:state that preceded it. Awaiting it via guest's
    // connection instead would have no such guarantee (different socket,
    // no cross-connection ordering) and could read a stale hostMatchStates
    // entry.
    const hostMatchStates: { daubedCells?: number[]; pendingSkill?: unknown }[] = [];
    host.on("match:state", (view: { daubedCells?: number[]; pendingSkill?: unknown }) => hostMatchStates.push(view));

    const useRes = await emit(host, "skill:use", { effectType: WILD_DAUB, args: {} });
    assert.equal(useRes.ok, true);
    if (!useRes.ok) throw new Error("unreachable");
    assert.ok((useRes.view as { pendingSkill?: unknown }).pendingSkill, "expected a Nullify window to open");

    const resolvedPromise = waitForEvent<{ playerId: string; effectType: string; nullified: boolean }>(
      host,
      "skill:resolved",
    );
    const respondRes = await emit(guest, "skill:respond", { nullify: false });
    assert.equal(respondRes.ok, true, `expected success, got: ${JSON.stringify(respondRes)}`);

    const resolved = await resolvedPromise;
    assert.deepEqual(resolved, { playerId: hostId, effectType: WILD_DAUB, nullified: false });

    const lastHostState = hostMatchStates.at(-1);
    assert.ok(lastHostState, "host should have received at least one match:state broadcast");
    assert.equal(lastHostState!.pendingSkill, undefined);
    assert.deepEqual(lastHostState!.daubedCells, [6], "passing let the daub through");
  });
});

test("an unanswered Nullify window auto-passes once nullifyTimeoutMs elapses, resolving the skill without the awaiting opponent ever responding", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout, nullifyTimeoutMs: 50 }, async ({ connect }) => {
    const { host, hostId } = await setupStandardSkillMatch(connect, [1], [2]);

    // Persistent (not `.once`) collectors, attached before triggering
    // skill:use - skill:use itself already causes one match:state
    // broadcast (pendingSkill set, not yet resolved) before the timeout's
    // own one arrives, so a `.once` listener attached only after the ack
    // could race and grab the wrong one (see setupTwoPlayerMatch's
    // comment on this exact hazard). Collecting everything and reading
    // the LAST entry once skill:resolved has fired sidesteps the race -
    // skill:resolved is awaited on `host` (same connection as the
    // collector) rather than `guest`, since only same-connection delivery
    // order is guaranteed (see the "pass" test's identical comment).
    const hostMatchStates: { daubedCells?: number[]; pendingSkill?: unknown }[] = [];
    host.on("match:state", (view: { daubedCells?: number[]; pendingSkill?: unknown }) => hostMatchStates.push(view));
    const resolvedPromise = waitForEvent<{ playerId: string; effectType: string; nullified: boolean }>(
      host,
      "skill:resolved",
    );

    const useRes = await emit(host, "skill:use", { effectType: WILD_DAUB, args: {} });
    assert.equal(useRes.ok, true);
    if (!useRes.ok) throw new Error("unreachable");
    assert.ok((useRes.view as { pendingSkill?: unknown }).pendingSkill, "expected a Nullify window to open");

    // guest deliberately never calls skill:respond - only the server-side timer should resolve this.
    const resolved = await resolvedPromise;
    assert.deepEqual(resolved, { playerId: hostId, effectType: WILD_DAUB, nullified: false });

    const lastHostState = hostMatchStates.at(-1);
    assert.ok(lastHostState, "host should have received at least one match:state broadcast");
    assert.equal(lastHostState!.pendingSkill, undefined);
    assert.deepEqual(lastHostState!.daubedCells, [6]);
  });
});

test("winning via a skill (Wild Daub completing the 5th line) still emits match:ended and the daily_win_1_match quest event", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId } = await setupStandardSkillMatch(connect, [1], []);
    const dailyWinQuest = exampleQuests.find((q) => q.id === "daily_win_1_match");
    assert.ok(dailyWinQuest, "exampleQuests must define daily_win_1_match");

    // identityBoard (host) vs shiftedBoard (guest): these 20 alternating
    // calls leave host on exactly 4 lines and back on their own turn - Wild
    // Daub's 7 completes the 5th without 7 ever being called.
    const calls = [3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 23, 24, 25];
    for (const [i, n] of calls.entries()) {
      const result = await emit(i % 2 === 0 ? host : guest, "match:call", { number: n });
      assert.equal(result.ok, true, `call ${n} should succeed`);
    }

    const questsCompleted: QuestCompletedPayload[] = [];
    host.on("quest:completed", (payload: QuestCompletedPayload) => questsCompleted.push(payload));

    const matchEnded = waitForEvent<{ winnerId: string | null }>(host, "match:ended");
    const useRes = await emit(host, "skill:use", { effectType: WILD_DAUB, args: {} });
    assert.equal(useRes.ok, true, `expected success, got: ${JSON.stringify(useRes)}`);
    if (!useRes.ok) throw new Error("unreachable");
    const finalView = useRes.view as { status: string; winnerId?: string };
    assert.equal(finalView.status, "finished");
    assert.equal(finalView.winnerId, hostId);

    const endedPayload = await matchEnded;
    assert.equal(endedPayload.winnerId, hostId);

    const winQuestPayload = questsCompleted.find((q) => q.questId === dailyWinQuest!.id);
    assert.ok(
      winQuestPayload,
      `expected a quest:completed for ${dailyWinQuest!.id}, got: ${JSON.stringify(questsCompleted)}`,
    );
    assert.deepEqual(winQuestPayload.title, dailyWinQuest!.title);
    assert.ok(winQuestPayload.title.en.length > 0, "en title present");
    assert.ok(winQuestPayload.title.ko.length > 0, "ko title present");
  });
});

test("a Nullify whose own number finishes the responder's 5th line ends the match like any win: match:ended, the record, the win quest", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  const identity = createIdentityStore(undefined);
  const { points, records } = recordingPoints(identity);
  await withServer(
    { verifyLoadout, resolveLoadout: mockResolveLoadout, identity, pointsStore: points },
    async ({ connect }) => {
      // Host holds Nullify (25) on identityBoard, guest holds Wild Daub (7) on shiftedBoard.
      const { host, guest, hostId } = await setupStandardSkillMatch(connect, [2], [1]);
      // The host ends on 4 lines with 5-10-15-20 waiting on 25; the guest stays under 4 and is on turn.
      const calls = [1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 17, 19, 20, 21, 24];
      for (const [i, n] of calls.entries()) {
        assert.equal((await emit(i % 2 === 0 ? host : guest, "match:call", { number: n })).ok, true, `call ${n}`);
      }

      const quests: string[] = [];
      host.on("quest:completed", (payload: QuestCompletedPayload) => quests.push(payload.questId));
      const ended = waitForEvent<{ winnerId: string | null }>(host, "match:ended");
      const pending = waitForEvent(host, "skill:pending");
      assert.equal((await emit(guest, "skill:use", { effectType: WILD_DAUB, args: {} })).ok, true);
      await pending;
      const respond = await emit(host, "skill:respond", { nullify: true });
      assert.equal(respond.ok, true, JSON.stringify(respond));
      if (!respond.ok) throw new Error("unreachable");
      assert.equal((respond.view as { winnerId?: string }).winnerId, hostId);

      assert.deepEqual(await within(ended, "match:ended after the winning Nullify"), { winnerId: hostId });
      assert.equal(records.length, 1, "the match is recorded");
      assert.equal(records[0]!.record.endReason, "bingo");
      assert.ok(quests.includes("daily_win_1_match"), `the win counts for quests: ${JSON.stringify(quests)}`);
      const late = await emit(guest, "match:call", { number: 6 });
      assert.equal(late.ok, false);
      if (!late.ok) assert.equal(late.code, "MATCH_FINISHED");
    },
  );
});

test("when the awaited Nullify holder leaves mid-window, the skill resolves with skill:resolved like every other pass", async () => {
  const verifyLoadout: LoadoutVerifier = async () => ({ valid: true });
  await withServer({ verifyLoadout, resolveLoadout: mockResolveLoadout }, async ({ connect }) => {
    const { host, guest, hostId } = await setupStandardSkillMatch(connect, [1], [2]);
    const pending = waitForEvent(host, "skill:pending");
    const resolved = waitForEvent(host, "skill:resolved");
    assert.equal((await emit(host, "skill:use", { effectType: WILD_DAUB, args: {} })).ok, true);
    await pending;
    assert.equal((await emit(guest, "room:leave", {})).ok, true);
    assert.deepEqual(await within(resolved, "skill:resolved"), {
      playerId: hostId,
      effectType: WILD_DAUB,
      nullified: false,
    });
  });
});

// -- plaza (global chat, docs/social-growth.mdx) -------------------------------
//
// Global and unauthenticated (guest play works, CLAUDE.md) - no room:create
// or wallet:link needed, unlike everything above. Pure validation/rate-limit
// logic is unit tested directly in plaza/plaza.test.ts; this section only
// exercises the transport: broadcast fan-out, ack shape, boundary rejects.

test("plaza:send broadcasts plaza:message to every socket with the Clubhouse open, including the sender", async () => {
  const a = await connectClient();
  const b = await connectClient();
  // Opening the Clubhouse (plaza:history) is what subscribes a socket to its broadcasts.
  assert.equal((await emit(a, "plaza:history", {})).ok, true);
  assert.equal((await emit(b, "plaza:history", {})).ok, true);

  const aMsg = waitForEvent<Record<string, unknown>>(a, "plaza:message");
  const bMsg = waitForEvent<Record<string, unknown>>(b, "plaza:message");

  const res = await emit(a, "plaza:send", { nickname: "Alice", text: "gm plaza" });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error("unreachable");
  const sentMessage = res.message as { nickname: string; text: string; id: string };
  assert.equal(sentMessage.nickname, "Alice");
  assert.equal(sentMessage.text, "gm plaza");
  assert.equal(typeof sentMessage.id, "string");

  assert.deepEqual(await aMsg, sentMessage);
  assert.deepEqual(await bMsg, sentMessage);
});

test("plaza:send shows a skill card only from a linked wallet that owns it", async () => {
  const verifyLoadout: LoadoutVerifier = async (_owner, skillIds) =>
    skillIds.every((id) => id === 3)
      ? { valid: true }
      : { valid: false, code: "LOADOUT_INVALID", reason: `Skill ${skillIds.join()} is not owned` };
  await withServer({ verifyLoadout }, async ({ connect }) => {
    const guest = await connect();
    const refused = await emit(guest, "plaza:send", { nickname: "Alice", text: "check my skill", skillId: 3 });
    assert.equal(!refused.ok && refused.code, "INVALID_ATTACHMENT", "a guest owns no skill cards");

    const [owner, other] = [await connect(), await connect()];
    assert.equal((await linkWallet(owner, privateKeyToAccount(generatePrivateKey()))).ok, true);
    assert.equal((await linkWallet(other, privateKeyToAccount(generatePrivateKey()))).ok, true);
    const res = await emit(owner, "plaza:send", { nickname: "Alice", text: "check my skill", skillId: 3 });
    assert.equal(res.ok, true, JSON.stringify(res));
    if (!res.ok) throw new Error("unreachable");
    assert.equal((res.message as { skillId?: number }).skillId, 3);

    const fake = await emit(other, "plaza:send", {
      nickname: "Bob",
      text: "rare card",
      attachment: { kind: "skill", skillId: 424242 },
    });
    assert.equal(!fake.ok && fake.code, "INVALID_ATTACHMENT", "a skill the wallet doesn't own (or that doesn't exist)");
  });
});

test("plaza:history returns messages already sent, oldest -> newest", async () => {
  const a = await connectClient();
  const b = await connectClient(); // separate socket - avoids the 2s rate limit for the second send

  const firstRes = await emit(a, "plaza:send", { nickname: "Alice", text: "first" });
  const secondRes = await emit(b, "plaza:send", { nickname: "Bob", text: "second" });
  assert.equal(firstRes.ok, true);
  assert.equal(secondRes.ok, true);

  const historyRes = await emit(a, "plaza:history", {});
  assert.equal(historyRes.ok, true);
  if (!historyRes.ok) throw new Error("unreachable");
  const texts = (historyRes.messages as { text: string }[]).map((m) => m.text);
  assert.deepEqual(texts, ["first", "second"]);
});

test("plaza:send rejects an empty text", async () => {
  const a = await connectClient();
  const res = await emit(a, "plaza:send", { nickname: "Alice", text: "" });
  assert.equal(res.ok, false);
  if (res.ok) throw new Error("unreachable");
  assert.equal(res.code, "MESSAGE_EMPTY");
});

test("plaza:send rejects text longer than 280 characters", async () => {
  const a = await connectClient();
  const res = await emit(a, "plaza:send", { nickname: "Alice", text: "x".repeat(281) });
  assert.equal(res.ok, false);
  if (res.ok) throw new Error("unreachable");
  assert.equal(res.code, "MESSAGE_TOO_LONG");
});

test("plaza:send rejects a nickname longer than 24 characters", async () => {
  const a = await connectClient();
  const res = await emit(a, "plaza:send", { nickname: "x".repeat(25), text: "hi" });
  assert.equal(res.ok, false);
  if (res.ok) throw new Error("unreachable");
  assert.equal(res.code, "INVALID_NICKNAME");
});

test("plaza:send rejects an invalid skillId", async () => {
  const a = await connectClient();
  const res = await emit(a, "plaza:send", { nickname: "Alice", text: "hi", skillId: -1 });
  assert.equal(res.ok, false);
  if (res.ok) throw new Error("unreachable");
  assert.equal(res.code, "INVALID_ATTACHMENT");
});

test("plaza:send is rate limited to 1 message per 2s per socket", async () => {
  const a = await connectClient();
  const first = await emit(a, "plaza:send", { nickname: "Alice", text: "one" });
  assert.equal(first.ok, true);

  const second = await emit(a, "plaza:send", { nickname: "Alice", text: "two" });
  assert.equal(second.ok, false);
  if (second.ok) throw new Error("unreachable");
  assert.equal(second.code, "RATE_LIMITED");
});

test("plaza:send rate limit is per socket, not global", async () => {
  const a = await connectClient();
  const b = await connectClient();
  const first = await emit(a, "plaza:send", { nickname: "Alice", text: "one" });
  const fromOther = await emit(b, "plaza:send", { nickname: "Bob", text: "hi" });
  assert.equal(first.ok, true);
  assert.equal(fromOther.ok, true);
});

// -- plaza replies (comments, max depth 1) -------------------------------
//
// Pure validation/rate-limit logic for replyTo is unit tested directly in
// plaza/plaza.test.ts; this section only exercises the transport: ack
// shape, ack errors round-tripping through safeHandler, and broadcast.

test("plaza:send accepts a replyTo pointing at an existing message, broadcast carries it", async () => {
  const a = await connectClient();
  const b = await connectClient(); // separate socket - avoids the 2s rate limit for the second send
  assert.equal((await emit(b, "plaza:history", {})).ok, true); // b has the Clubhouse open

  // Register + drain the PARENT's own broadcast on b first - otherwise the
  // listener registered below could race with it (b receives plaza:message
  // for the parent too, being connected before it's sent) and capture the
  // wrong message.
  const parentBroadcastOnB = waitForEvent<Record<string, unknown>>(b, "plaza:message");
  const parentRes = await emit(a, "plaza:send", { nickname: "Alice", text: "top-level" });
  assert.equal(parentRes.ok, true);
  if (!parentRes.ok) throw new Error("unreachable");
  const parentId = (parentRes.message as { id: string }).id;
  await parentBroadcastOnB;

  const replyBroadcastOnB = waitForEvent<Record<string, unknown>>(b, "plaza:message");
  const replyRes = await emit(b, "plaza:send", { nickname: "Bob", text: "a reply", replyTo: parentId });
  assert.equal(replyRes.ok, true);
  if (!replyRes.ok) throw new Error("unreachable");
  assert.equal((replyRes.message as { replyTo?: string }).replyTo, parentId);

  const broadcast = await replyBroadcastOnB;
  assert.equal(broadcast.replyTo, parentId);
});

test("plaza:send rejects a replyTo pointing at a message id that does not exist", async () => {
  const a = await connectClient();
  const res = await emit(a, "plaza:send", { nickname: "Alice", text: "orphan reply", replyTo: "no-such-id" });
  assert.equal(res.ok, false);
  if (res.ok) throw new Error("unreachable");
  assert.match(res.error, /parent message not found/i);
  assert.equal(res.code, "REPLY_TARGET_NOT_FOUND");
});

test("plaza:send rejects replying to a message that is itself a reply (max depth 1)", async () => {
  const a = await connectClient();
  const b = await connectClient();
  const c = await connectClient();

  const parentRes = await emit(a, "plaza:send", { nickname: "Alice", text: "top-level" });
  assert.equal(parentRes.ok, true);
  if (!parentRes.ok) throw new Error("unreachable");
  const parentId = (parentRes.message as { id: string }).id;

  const replyRes = await emit(b, "plaza:send", { nickname: "Bob", text: "first-level reply", replyTo: parentId });
  assert.equal(replyRes.ok, true);
  if (!replyRes.ok) throw new Error("unreachable");
  const replyId = (replyRes.message as { id: string }).id;

  const nestedRes = await emit(c, "plaza:send", { nickname: "Carol", text: "nested reply", replyTo: replyId });
  assert.equal(nestedRes.ok, false);
  if (nestedRes.ok) throw new Error("unreachable");
  assert.match(nestedRes.error, /max thread depth is 1/i);
  assert.equal(nestedRes.code, "REPLY_DEPTH_EXCEEDED");
});

test("plaza:history returns posts and replies together, flat and chronological", async () => {
  const a = await connectClient();
  const b = await connectClient();
  const c = await connectClient();

  const postRes = await emit(a, "plaza:send", { nickname: "Alice", text: "post 1" });
  assert.equal(postRes.ok, true);
  if (!postRes.ok) throw new Error("unreachable");
  const postId = (postRes.message as { id: string }).id;

  const replyRes = await emit(b, "plaza:send", { nickname: "Bob", text: "reply to post 1", replyTo: postId });
  assert.equal(replyRes.ok, true);

  const post2Res = await emit(c, "plaza:send", { nickname: "Carol", text: "post 2" });
  assert.equal(post2Res.ok, true);

  const historyRes = await emit(a, "plaza:history", {});
  assert.equal(historyRes.ok, true);
  if (!historyRes.ok) throw new Error("unreachable");
  const messages = historyRes.messages as { id: string; text: string; replyTo?: string }[];
  assert.deepEqual(
    messages.map((m) => m.text),
    ["post 1", "reply to post 1", "post 2"],
  );
  assert.equal(messages[0]!.replyTo, undefined);
  assert.equal(messages[1]!.replyTo, postId);
  assert.equal(messages[2]!.replyTo, undefined);
});

test("plaza:send rate limit applies to replies just like top-level posts", async () => {
  const a = await connectClient();
  const b = await connectClient();

  const parentRes = await emit(a, "plaza:send", { nickname: "Alice", text: "top-level" });
  assert.equal(parentRes.ok, true);
  if (!parentRes.ok) throw new Error("unreachable");
  const parentId = (parentRes.message as { id: string }).id;

  const firstReply = await emit(b, "plaza:send", { nickname: "Bob", text: "reply one", replyTo: parentId });
  assert.equal(firstReply.ok, true);

  const secondReply = await emit(b, "plaza:send", { nickname: "Bob", text: "reply two", replyTo: parentId });
  assert.equal(secondReply.ok, false);
  if (secondReply.ok) throw new Error("unreachable");
  assert.equal(secondReply.code, "RATE_LIMITED");
});

// -- match lifecycle: reconnect grace, forfeit, clocks, one seat per account --

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function hello(socket: ClientSocket, token?: string): Promise<{ accountId: string; token: string }> {
  const res = await emit(socket, "identity:hello", token ? { token } : {});
  if (!res.ok) throw new Error(`identity:hello failed: ${res.error}`);
  return { accountId: res.playerId as string, token: res.token as string };
}

/** Two identified players in a started casual match (host calls first). */
async function startedMatch(connect: () => Promise<ClientSocket>) {
  const host = await connect();
  const guest = await connect();
  const hostAccount = await hello(host);
  const guestAccount = await hello(guest);
  const created = await emit(host, "room:create", { nickname: "Host" });
  if (!created.ok) throw new Error("unreachable");
  const code = created.code as string;
  const joined = await emit(guest, "room:join", { code, nickname: "Guest" });
  if (!joined.ok) throw new Error("unreachable");
  await emit(host, "draft:start", {});
  await emit(host, "draft:submit", { numbers: identityBoard() });
  const started = waitForEvent<Record<string, unknown>>(guest, "match:state");
  await emit(guest, "draft:submit", { numbers: shiftedBoard() });
  await started;
  return {
    host,
    guest,
    code,
    hostId: created.playerId as string,
    guestId: joined.playerId as string,
    hostAccount,
    guestAccount,
  };
}

/** Plays 1..minCalls alternately (host first): enough for the match to count, nobody near 5 lines. */
async function playMinCalls(host: ClientSocket, guest: ClientSocket): Promise<void> {
  for (let n = 1; n <= POINTS_CONFIG.minCalls; n++) {
    assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true, `call ${n}`);
  }
}

test("room:leave mid-match forfeits: the other player wins and the leaver gets a played loss", async () => {
  await withServer({}, async ({ connect }) => {
    const { host, guest, guestId, hostAccount, guestAccount } = await startedMatch(connect);
    await playMinCalls(host, guest);
    const ended = waitForEvent<{ winnerId: string | null; reason?: string }>(guest, "match:ended");
    assert.equal((await emit(host, "room:leave", {})).ok, true);
    assert.deepEqual(await ended, { winnerId: guestId, reason: "forfeit" });

    await sleep(20);
    const progression = await getProgression(hostAccount.accountId);
    assert.equal(progression.matchesPlayed, 1);
    assert.equal(progression.wins, 0);
    assert.equal((await getProgression(guestAccount.accountId)).wins, 1);
  });
});

test("a forfeit before minCalls calls counts for nothing: no played/won tally, XP, quest or PLAY_FIRST pass", async () => {
  await withServer({ plazaMinMatches: 1 }, async ({ connect }) => {
    const { host, guest, hostId, hostAccount, guestAccount } = await startedMatch(connect);
    const quests: string[] = [];
    host.on("quest:completed", (payload: QuestCompletedPayload) => quests.push(payload.questId));
    const ended = waitForEvent<{ winnerId: string | null }>(host, "match:ended");
    assert.equal((await emit(guest, "room:leave", {})).ok, true);
    assert.equal((await ended).winnerId, hostId, "the host still wins the match itself");

    for (const account of [hostAccount, guestAccount]) {
      assert.deepEqual(await getProgression(account.accountId), EMPTY_PROGRESSION);
    }
    assert.deepEqual(quests, [], "no win, play or invite-a-friend quest moves");
    const post = await emit(host, "plaza:send", { nickname: "Host", text: "gg" });
    assert.equal(post.ok, false);
    if (!post.ok) assert.equal(post.code, "PLAY_FIRST");
  });
});

test("the last seat standing wins while still inside its own grace, and resumes to the result", async () => {
  const identity = createIdentityStore(undefined);
  const { points, records } = recordingPoints(identity);
  await withServer({ identity, pointsStore: points, reconnectGraceMs: 5_000 }, async ({ connect }) => {
    const { host, guest, code, hostAccount } = await startedMatch(connect);
    await playMinCalls(host, guest);
    host.disconnect(); // inside the grace: the seat is still the host's
    await sleep(30);
    assert.equal((await emit(guest, "room:leave", {})).ok, true);
    await sleep(30);

    assert.equal(records.length, 1);
    assert.deepEqual(
      records[0]!.record.participants.map((p) => [p.accountId === hostAccount.accountId, p.won]),
      [
        [true, true],
        [false, false],
      ],
    );
    assert.equal((await getProgression(hostAccount.accountId)).wins, 1);

    const back = await connect();
    await hello(back, hostAccount.token);
    const resumed = await emit(back, "room:resume", { code });
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    if (resumed.ok) assert.equal((resumed.view as { phase: string }).phase, "finished");
  });
});

test("once every human has dropped, the last seat standing still inside its grace gets the win", async () => {
  const identity = createIdentityStore(undefined);
  const { points, records } = recordingPoints(identity);
  await withServer({ identity, pointsStore: points, reconnectGraceMs: 60 }, async ({ connect }) => {
    const { host, guest, hostAccount } = await startedMatch(connect);
    await playMinCalls(host, guest);
    guest.disconnect();
    await sleep(15);
    host.disconnect(); // the guest's grace runs out first, while the host's still runs
    await sleep(200);

    assert.equal(records.length, 1);
    assert.equal(records[0]!.record.participants.find((p) => p.accountId === hostAccount.accountId)?.won, true);
    const progression = await getProgression(hostAccount.accountId);
    assert.equal(progression.wins, 1);
    assert.equal(progression.matchesPlayed, 1);
  });
});

test("a socket that loses its seat to another tab is told why (SEAT_MOVED)", async () => {
  await withServer({ reconnectGraceMs: 5_000 }, async ({ connect }) => {
    const { host, hostAccount } = await startedMatch(connect);
    const notice = waitForEvent<{ code: string }>(host, "session:notice");
    const other = await connect();
    await hello(other, hostAccount.token);
    assert.equal((await emit(other, "room:resume", {})).ok, true);
    assert.deepEqual(await notice, { code: "SEAT_MOVED" });
  });
});

test("after a restart a Plaza post still carries the account's own name, not the payload's", async () => {
  const identity = createIdentityStore(undefined);
  const token = await withServer({ identity }, async ({ connect }) => {
    const socket = await connect();
    const { token } = await hello(socket);
    assert.equal((await emit(socket, "room:create", { nickname: "Alice" })).ok, true);
    assert.equal((await emit(socket, "room:leave", {})).ok, true);
    return token;
  });
  // A new server process: its seat names start empty, the identity store persists.
  await withServer({ identity }, async ({ connect }) => {
    const socket = await connect();
    await hello(socket, token);
    const sent = await emit(socket, "plaza:send", { nickname: "Mallory", text: "hi after the deploy" });
    assert.equal(sent.ok, true, JSON.stringify(sent));
    if (sent.ok) assert.equal((sent.message as { nickname: string }).nickname, "Alice");
  });
});

test("the draft clock starts no match once every player has dropped; a resumed seat is still drafting", async () => {
  await withServer({ draftTimeoutMs: 150, reconnectGraceMs: 5_000 }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    const { token } = await hello(host);
    await hello(guest);
    const created = await emit(host, "room:create", { nickname: "Host" });
    if (!created.ok) throw new Error("unreachable");
    await emit(guest, "room:join", { code: created.code, nickname: "Guest" });
    assert.equal((await emit(host, "draft:start", {})).ok, true);
    host.disconnect();
    guest.disconnect();
    await sleep(300);

    const back = await connect();
    await hello(back, token);
    const resumed = await emit(back, "room:resume", {});
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    if (resumed.ok) assert.equal((resumed.view as { phase: string }).phase, "draft");
  });
});

test("a disconnected player can resume their seat within the grace period", async () => {
  await withServer({ reconnectGraceMs: 2_000 }, async ({ connect }) => {
    const { host, guest, hostAccount } = await startedMatch(connect);
    assert.equal((await emit(host, "match:call", { number: 1 })).ok, true);
    host.disconnect();
    await sleep(30);

    const back = await connect();
    await hello(back, hostAccount.token);
    const state = waitForEvent<{ calledNumbers: number[] }>(back, "match:state");
    const resumed = await emit(back, "room:resume", {});
    assert.equal(resumed.ok, true);
    assert.deepEqual((await state).calledNumbers, [1]);

    // The match carries on with the resumed socket.
    assert.equal((await emit(guest, "match:call", { number: 2 })).ok, true);
    assert.equal((await emit(back, "match:call", { number: 3 })).ok, true);
  });
});

test("an expired reconnect grace forfeits the seat", async () => {
  await withServer({ reconnectGraceMs: 30 }, async ({ connect }) => {
    const { host, guest, guestId } = await startedMatch(connect);
    const ended = waitForEvent<{ winnerId: string | null; reason?: string }>(guest, "match:ended");
    host.disconnect();
    assert.deepEqual(await ended, { winnerId: guestId, reason: "forfeit" });
  });
});

test("room:resume without a held seat is NOT_IN_ROOM", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    await hello(socket);
    const res = await emit(socket, "room:resume", {});
    assert.equal(res.ok, false);
    if (res.ok) throw new Error("unreachable");
    assert.equal(res.code, "NOT_IN_ROOM");
  });
});

test("one account can't take a second seat, in the same room or another", async () => {
  await withServer({}, async ({ connect }) => {
    const first = await connect();
    const second = await connect();
    const { token } = await hello(first);
    await hello(second, token);

    const created = await emit(first, "room:create", { nickname: "Me" });
    if (!created.ok) throw new Error("unreachable");
    const selfJoin = await emit(second, "room:join", { code: created.code, nickname: "Me again" });
    assert.equal(selfJoin.ok, false);
    if (selfJoin.ok) throw new Error("unreachable");
    assert.equal(selfJoin.code, "ALREADY_IN_ROOM");

    const botRoom = await emit(second, "room:createBot", { nickname: "Me", level: 1 });
    assert.equal(botRoom.ok, false);
    if (botRoom.ok) throw new Error("unreachable");
    assert.equal(botRoom.code, "ALREADY_IN_ROOM");
  });
});

test("a socket can't open a second bot room while its first is unfinished", async () => {
  await withServer({}, async ({ connect }) => {
    const socket = await connect();
    assert.equal((await emit(socket, "room:createBot", { nickname: "Me", level: 1 })).ok, true);
    const again = await emit(socket, "room:createBot", { nickname: "Me", level: 1 });
    assert.equal(again.ok, false);
    if (again.ok) throw new Error("unreachable");
    assert.equal(again.code, "ALREADY_IN_ROOM");
  });
});

test("an idle turn auto-calls, and three idle turns in a row forfeit", async () => {
  await withServer({ turnTimeoutMs: 40 }, async ({ connect }) => {
    const { guest, guestId } = await startedMatch(connect);
    const states = eventQueue<{ calledNumbers: number[]; currentTurnPlayerId?: string; turnDeadline?: number }>(
      guest,
      "match:state",
    );
    const ended = waitForEvent<{ winnerId: string | null; reason?: string }>(guest, "match:ended");

    // Host idles: the clock calls for them and hands the turn over.
    const first = await states();
    assert.equal(first.calledNumbers.length, 1);
    assert.equal(first.currentTurnPlayerId, guestId);
    assert.ok(typeof first.turnDeadline === "number");

    // Guest keeps playing, host keeps idling until the third strike.
    for (let n = 0; n < 2; n++) {
      const free = Array.from({ length: 25 }, (_, i) => i + 1).find(
        (x) => !(first.calledNumbers as number[]).includes(x) && x > 20 + n,
      )!;
      await emit(guest, "match:call", { number: free });
      await states();
      await states();
    }
    assert.deepEqual(await ended, { winnerId: guestId, reason: "forfeit" });
  });
});

test("the draft clock auto-arranges missing boards and starts the match", async () => {
  await withServer({ draftTimeoutMs: 40 }, async ({ connect }) => {
    const host = await connect();
    const guest = await connect();
    const created = await emit(host, "room:create", { nickname: "Host" });
    if (!created.ok) throw new Error("unreachable");
    await emit(guest, "room:join", { code: created.code, nickname: "Guest" });
    const lobby = new Promise<{ phase: string; draftDeadline?: number }>((resolve) => {
      const onState = (view: { phase: string; draftDeadline?: number }) => {
        if (view.phase !== "draft") return;
        guest.off("room:state", onState);
        resolve(view);
      };
      guest.on("room:state", onState);
    });
    await emit(host, "draft:start", {});
    assert.ok(typeof (await lobby).draftDeadline === "number");

    const started = waitForEvent<{ status: string; board?: number[] }>(guest, "match:state");
    const state = await started;
    assert.equal(state.status, "in_progress");
    assert.equal(state.board?.length, 25);
  });
});

test("a draft leave that leaves every remaining seat ready starts the match", async () => {
  await withServer({}, async ({ connect }) => {
    const [a, b, c] = [await connect(), await connect(), await connect()];
    const created = await emit(a, "room:create", { nickname: "A" });
    if (!created.ok) throw new Error("unreachable");
    await emit(b, "room:join", { code: created.code, nickname: "B" });
    await emit(c, "room:join", { code: created.code, nickname: "C" });
    await emit(a, "draft:start", {});
    await emit(a, "draft:submit", { numbers: identityBoard() });
    await emit(b, "draft:submit", { numbers: shiftedBoard() });

    const started = waitForEvent<{ status: string; players: unknown[] }>(a, "match:state");
    assert.equal((await emit(c, "room:leave", {})).ok, true);
    const state = await started;
    assert.equal(state.status, "in_progress");
    assert.equal(state.players.length, 2);
  });
});

test("events past the per-socket rate limit are refused with RATE_LIMITED", async () => {
  await withServer({ rateLimit: { burst: 3, perSecond: 0 } }, async ({ connect }) => {
    const socket = await connect();
    for (let i = 0; i < 3; i++) assert.equal((await emit(socket, "room:list", {})).ok, true);
    const limited = await emit(socket, "room:list", {});
    assert.equal(limited.ok, false);
    if (limited.ok) throw new Error("unreachable");
    assert.equal(limited.code, "RATE_LIMITED");
  });
});

test("a finished room is released automatically when the socket starts another one", async () => {
  await withServer({}, async ({ connect }) => {
    const { host } = await startedMatch(connect);
    const guestLeft = await emit(host, "room:leave", {});
    assert.equal(guestLeft.ok, true);
    // The host forfeited and left; a fresh room must be allowed right away.
    assert.equal((await emit(host, "room:createBot", { nickname: "Host", level: 1 })).ok, true);
  });
});

// -- Bingo Points: match recording, awards, bans ------------------------------

/** A points store sharing `identity`, which also keeps every recordMatch call for the test to read. */
function recordingPoints(identity: IdentityStore, opts: PointsStoreOptions = {}) {
  const store = createPointsStore(identity, undefined, opts);
  const records: { record: MatchRecord; result: MatchRecordResult }[] = [];
  const points: PointsStore = {
    ...store,
    async recordMatch(record) {
      const result = await store.recordMatch(record);
      records.push({ record, result });
      return result;
    },
  };
  return { points, records };
}

/** Plays one VS Bot match to the end, the human always calling its lowest open number. */
async function playBotMatch(human: ClientSocket, level: number): Promise<void> {
  const created = await emit(human, "room:createBot", { nickname: "Farmer", level });
  if (!created.ok) throw new Error(`room:createBot failed: ${created.error}`);
  const humanId = created.playerId as string;
  const nextState = eventQueue<Record<string, unknown>>(human, "match:state");
  const ended = waitForEvent(human, "match:ended");
  assert.equal((await emit(human, "draft:submit", { numbers: identityBoard() })).ok, true);

  let state = await nextState();
  const called = new Set<number>();
  for (let guard = 0; state.status !== "finished" && guard < 30; guard++) {
    if (state.currentTurnPlayerId === humanId) {
      let n = 1;
      while (called.has(n)) n++;
      called.add(n);
      assert.equal((await emit(human, "match:call", { number: n })).ok, true);
    }
    state = await nextState();
    for (const n of state.calledNumbers as number[]) called.add(n);
  }
  await ended;
}

test("Bingo Points: a PvP win pays the wallet-linked winner; the guest opponent earns none", async () => {
  const identity = createIdentityStore(undefined);
  const { points, records } = recordingPoints(identity);
  await withServer({ identity, pointsStore: points }, async ({ connect }) => {
    const { host, guest, hostAccount, guestAccount } = await startedMatch(connect);
    assert.equal((await linkWallet(host, privateKeyToAccount(generatePrivateKey()))).ok, true);
    let questBp = 0;
    host.on("quest:completed", (payload: QuestCompletedPayload) => {
      questBp += exampleQuests.find((q) => q.id === payload.questId)!.reward.seasonPoints;
    });

    // Same script as the full 2-player game above: the host wins on call 21.
    for (let n = 1; n <= 20; n++) {
      assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true);
    }
    const ended = waitForEvent(host, "match:ended");
    assert.equal((await emit(host, "match:call", { number: 21 })).ok, true);
    await ended;

    assert.equal(records.length, 1, "recorded exactly once");
    const { record, result } = records[0]!;
    assert.equal(record.endReason, "bingo");
    assert.equal(record.calls, 21);
    assert.equal(record.botLevel, null);
    assert.deepEqual(
      record.participants.map((p) => [p.accountId, p.nickname, p.won, p.forfeited]),
      [
        [hostAccount.accountId, "Host", true, false],
        [guestAccount.accountId, "Guest", false, false],
      ],
    );
    assert.deepEqual(result.awards, [
      { accountId: hostAccount.accountId, kind: "match_played", delta: 2 },
      { accountId: hostAccount.accountId, kind: "match_won", delta: 10 },
    ]);
    // Quests completed along the way pay their seasonPoints as BP too.
    assert.equal((await points.summary(hostAccount.accountId)).balance, 12 + questBp);
    const guestSummary = await points.summary(guestAccount.accountId);
    assert.equal(guestSummary.balance, 0);
    assert.equal(guestSummary.eligible, false);
  });
});

/** A started code-room match between two identified sockets: host on identityBoard calls first, guest on shiftedBoard. */
async function startMatchBetween(host: ClientSocket, guest: ClientSocket): Promise<void> {
  const created = await emit(host, "room:create", { nickname: "Host" });
  if (!created.ok) throw new Error(created.error);
  assert.equal((await emit(guest, "room:join", { code: created.code, nickname: "Guest" })).ok, true);
  assert.equal((await emit(host, "draft:start", {})).ok, true);
  assert.equal((await emit(host, "draft:submit", { numbers: identityBoard() })).ok, true);
  const started = waitForEvent(guest, "match:state");
  assert.equal((await emit(guest, "draft:submit", { numbers: shiftedBoard() })).ok, true);
  await started;
}

test("BIN-68: a win over no established opponent credits no win BP, win quest or club win; the played match counts", async () => {
  const base = createIdentityStore(undefined);
  /** Accounts made to look established: a day old, with 3 qualifying matches. */
  const aged = new Set<string>();
  const identity: IdentityStore = {
    ...base,
    createdAt: async (id) => (aged.has(id) ? new Date(0) : base.createdAt(id)),
    establishedMatches: async (id) => (aged.has(id) ? 3 : base.establishedMatches(id)),
  };
  const { points, records } = recordingPoints(identity);
  const clubs = createClubStore(null);
  // The real rule, not TEST_DEFAULTS' "everyone is established".
  await withServer(
    { identity, pointsStore: points, clubStore: clubs, isEstablished: undefined },
    async ({ connect }) => {
      const host = await connect();
      const hostAccount = await hello(host);
      assert.equal((await linkWallet(host, privateKeyToAccount(generatePrivateKey()))).ok, true);
      const club = await clubs.create({ accountId: hostAccount.accountId, nickname: "Host" }, "Hosts", "HST");
      const wins: string[] = [];
      host.on("quest:completed", (payload: QuestCompletedPayload) => wins.push(payload.questId));

      /** One BINGO for the host on call 21 against a new guest account. */
      async function winAgainst(established: boolean) {
        const guest = await connect();
        const { accountId } = await hello(guest);
        if (established) aged.add(accountId);
        await emit(host, "room:leave", {});
        await startMatchBetween(host, guest);
        const ended = waitForEvent(host, "match:ended");
        for (let n = 1; n <= 21; n++) {
          assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true);
        }
        assert.notEqual(((await ended) as { winnerId: string | null }).winnerId, null, "the match still has a winner");
        await sleep(30); // the club win lands after match:ended
        return records.at(-1)!;
      }
      const week = periodKeyFor("weekly", new Date().toISOString().slice(0, 10));
      const clubWins = async () => (await clubs.detail(club, week, undefined))!.goal.progress;

      const farmed = await winAgainst(false);
      assert.equal(farmed.record.participants[0]!.winCounted, false);
      assert.deepEqual(
        farmed.result.awards.map((a) => a.kind),
        ["match_played"],
        "played BP only",
      );
      const progression = await getProgression(hostAccount.accountId);
      assert.deepEqual([progression.wins, progression.matchesPlayed], [0, 1]);
      assert.ok(!wins.includes("daily_win_1_match"), "no win quest");
      assert.equal(await clubWins(), 0, "no Club Battle win");

      const fair = await winAgainst(true);
      assert.equal(fair.record.participants[0]!.winCounted, undefined);
      assert.deepEqual(
        fair.result.awards.map((a) => a.kind),
        ["match_played", "match_won"],
      );
      assert.equal((await getProgression(hostAccount.accountId)).wins, 1);
      assert.ok(wins.includes("daily_win_1_match"));
      assert.equal(await clubWins(), 1);
    },
  );
});

test("BIN-96: only counted matches against an established human or Bot Lv5+ move an account toward established", async () => {
  const base = createIdentityStore(undefined);
  /** Accounts made to look established. */
  const veterans = new Set<string>();
  const identity: IdentityStore = {
    ...base,
    createdAt: async (id) => (veterans.has(id) ? new Date(0) : base.createdAt(id)),
    establishedMatches: async (id) => (veterans.has(id) ? 3 : base.establishedMatches(id)),
  };
  await withServer({ identity, isEstablished: undefined, botDelayMs: 0 }, async ({ connect }) => {
    const farmer = await connect();
    const { accountId: farmerId } = await hello(farmer);
    assert.equal((await linkWallet(farmer, privateKeyToAccount(generatePrivateKey()))).ok, true);
    for (let i = 0; i < 3; i++) await playBotMatch(farmer, 1);
    assert.equal(await base.establishedMatches(farmerId), 0, "low bot levels don't qualify");
    await playBotMatch(farmer, 5);
    assert.equal(await base.establishedMatches(farmerId), 1, "Bot Lv5+ does");

    /** The host wins on call 21 against `guest`. */
    async function play(host: ClientSocket, guest: ClientSocket) {
      await startMatchBetween(host, guest);
      const ended = waitForEvent(host, "match:ended");
      for (let n = 1; n <= 21; n++) {
        assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true);
      }
      await ended;
      await emit(host, "room:leave", {});
      await emit(guest, "room:leave", {});
    }
    const [a, b] = [await connect(), await connect()];
    const [{ accountId: aId }, { accountId: bId }] = [await hello(a), await hello(b)];
    await play(a, b);
    assert.deepEqual(
      [await base.establishedMatches(aId), await base.establishedMatches(bId)],
      [0, 0],
      "guest vs guest",
    );

    const veteran = await connect();
    const { accountId: veteranId } = await hello(veteran);
    veterans.add(veteranId);
    await play(veteran, a);
    assert.equal(await base.establishedMatches(aId), 1, "a match against an established human qualifies");
    assert.equal(await base.establishedMatches(veteranId), 0, "a match against a new guest doesn't");
  });
});

test("BIN-96: a referral qualifies only once the referred account is established; a linked wallet isn't enough", async () => {
  const referrals = createReferralStore(null);
  const established = new Set<string>();
  await withServer(
    { referralStore: referrals, isEstablished: async (id) => established.has(id), botDelayMs: 0 },
    async ({ connect }) => {
      const referrer = await connect();
      const { accountId: referrerId } = await hello(referrer);
      const { code } = await referrals.view(referrerId);
      const friend = await connect();
      const { accountId: friendId } = await hello(friend);
      assert.deepEqual(await emit(friend, "referral:claim", { code }), { ok: true, result: "claimed" });
      assert.equal((await linkWallet(friend, privateKeyToAccount(generatePrivateKey()))).ok, true);
      await playBotMatch(friend, 1);
      assert.equal((await referrals.view(referrerId)).qualified, 0, "wallet-linked but not established");
      established.add(friendId);
      await playBotMatch(friend, 1);
      assert.equal((await referrals.view(referrerId)).qualified, 1);
    },
  );
});

test("BIN-68: stamps need a finished match, like posting", async () => {
  await withServer({ plazaMinMatches: 1 }, async ({ connect }) => {
    const fresh = await connect();
    await hello(fresh);
    const stamp = await emit(fresh, "feed:react", { eventId: "00000000-0000-4000-8000-000000000000", stamp: "gg" });
    assert.equal(stamp.ok, false);
    if (!stamp.ok) assert.equal(stamp.code, "PLAY_FIRST");
  });
});

test("Bingo Points: farming bots stops paying at the bot cap", async () => {
  const identity = createIdentityStore(undefined);
  const { points, records } = recordingPoints(identity, { config: { ...POINTS_CONFIG, botDailyCap: 5 } });
  await withServer({ identity, pointsStore: points, botDelayMs: 0 }, async ({ connect }) => {
    const human = await connect();
    await hello(human);
    assert.equal((await linkWallet(human, privateKeyToAccount(generatePrivateKey()))).ok, true);
    // Every finished bot match pays at least match_played (2) until the cap, so 3 always reach 5.
    for (let i = 0; i < 3; i++) await playBotMatch(human, 10);

    assert.equal(records.length, 3);
    assert.ok(records.every(({ record }) => record.botLevel === 10 && record.participants.length === 1));
    const botBp = records.flatMap(({ result }) => result.awards).reduce((sum, award) => sum + award.delta, 0);
    assert.equal(botBp, 5);
  });
});

test("Bingo Points: a forfeit-ended match is recorded once, with the leaver marked forfeited", async () => {
  const identity = createIdentityStore(undefined);
  const { points, records } = recordingPoints(identity);
  await withServer({ identity, pointsStore: points }, async ({ connect }) => {
    const { host, guest, code, hostAccount, guestAccount } = await startedMatch(connect);
    const ended = waitForEvent(guest, "match:ended");
    assert.equal((await emit(host, "room:leave", {})).ok, true);
    await ended;

    assert.equal(records.length, 1);
    const { record, result } = records[0]!;
    assert.equal(record.endReason, "forfeit");
    assert.equal(record.roomCode, code);
    assert.equal(record.calls, 0);
    assert.ok(record.startedAt <= record.endedAt);
    assert.deepEqual(
      record.participants.map((p) => [p.accountId, p.won, p.forfeited]),
      [
        [hostAccount.accountId, false, true],
        [guestAccount.accountId, true, false],
      ],
    );
    assert.deepEqual(result.awards, [], "a match under 8 calls pays nothing");
  });
});

test("a banned account can still say hello, but can't take a seat, resume, or chat (BANNED)", async () => {
  const base = createIdentityStore(undefined);
  const banned = new Set<string>();
  const identity: IdentityStore = { ...base, isBanned: async (id) => banned.has(id) };
  await withServer({ identity }, async ({ connect }) => {
    const socket = await connect();
    const { accountId, token } = await hello(socket);
    banned.add(accountId);
    assert.equal((await emit(socket, "identity:hello", { token })).ok, true);

    const refused: [string, unknown][] = [
      ["room:create", { nickname: "X" }],
      ["room:join", { code: "ABCDEFGH", nickname: "X" }],
      ["room:quick", { nickname: "X", size: 2 }],
      ["room:createBot", { nickname: "X", level: 1 }],
      ["room:resume", {}],
      ["plaza:send", { nickname: "X", text: "hello" }],
    ];
    for (const [event, payload] of refused) {
      const res = await emit(socket, event, payload);
      assert.equal(res.ok, false, event);
      if (!res.ok) assert.equal(res.code, "BANNED", event);
    }
  });
});
