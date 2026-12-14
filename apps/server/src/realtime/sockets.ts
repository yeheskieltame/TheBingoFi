/**
 * Socket plumbing shared by every handler group: the ack wrapper, channel
 * names, and a socket's account and room bookkeeping.
 */

import type { Ack, ErrorCode } from "@thebingofi/protocol";
import { EngineError } from "@thebingofi/engine";
import { IP_HEADER, clientNetwork } from "../clientIp.ts";
import { serverError } from "../errors.ts";
import type { IdentityStore } from "../identity/identity.ts";
import type { RealtimeServer, RealtimeSocket } from "./types.ts";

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
export function safeHandler<P, R>(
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

export function roomChannel(code: string): string {
  return `room:${code}`;
}

export function playerChannel(playerId: string): string {
  return `player:${playerId}`;
}

/** Delivery channel for a stable accountId (../identity/identity.ts) - quest:completed is targeted here (see emitQuestEvent), NOT playerChannel, since the ephemeral per-room playerId resets every match. */
export function accountChannel(accountId: string): string {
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
export async function ensureAccountId(socket: RealtimeSocket, identity: IdentityStore): Promise<string> {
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
export function challengeOwner(socket: RealtimeSocket): string {
  return socket.data.accountId ? `account:${socket.data.accountId}` : socket.id;
}

/** Every owner a challenge this socket redeems may have been issued to (before or after its hello). */
export function challengeOwners(socket: RealtimeSocket): string[] {
  return [socket.id, challengeOwner(socket)];
}

/** Per server: throws RATE_LIMITED when the socket's network minted too many guest accounts. */
export const mintGuardsByServer = new WeakMap<RealtimeServer, (socket: RealtimeSocket) => void>();

/** The client's network for per-network limits (an IPv4 address or an IPv6 /64), see ../clientIp.ts. */
export function clientIp(socket: RealtimeSocket): string | undefined {
  return clientNetwork(socket.handshake.headers[IP_HEADER], socket.handshake.address);
}

export function joinSocketToRoom(socket: RealtimeSocket, code: string, playerId: string): void {
  socket.data.roomCode = code;
  socket.data.playerId = playerId;
  socket.join(roomChannel(code));
  socket.join(playerChannel(playerId));
  // A seated socket is on a room screen, not the Clubhouse: stop its Clubhouse broadcasts.
  // The Clubhouse re-subscribes with feed:history/plaza:history when it opens again.
  socket.leave(CLUBHOUSE_CHANNEL);
}

export function clearSocketRoom(socket: RealtimeSocket): void {
  const { roomCode, playerId } = socket.data;
  if (roomCode) socket.leave(roomChannel(roomCode));
  if (playerId) socket.leave(playerChannel(playerId));
  socket.data.roomCode = undefined;
  socket.data.playerId = undefined;
}

export function requireSocketRoom(socket: RealtimeSocket): { roomCode: string; playerId: string } {
  const { roomCode, playerId } = socket.data;
  if (!roomCode || !playerId) throw serverError("NOT_IN_ROOM", "Not currently in a room");
  return { roomCode, playerId };
}
