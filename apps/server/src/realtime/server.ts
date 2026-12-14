/**
 * Socket.IO wiring: the only place that talks to the network. Every
 * client request goes through the ack-callback pattern
 * `(payload, cb) => cb({ ok: true, ...data } | { ok: false, error })` so
 * the client always gets a definite answer instead of guessing from side
 * effects. Room/match *logic* lives in rooms.ts and views.ts; the handlers
 * (handlers/*.ts) only: (1) validate raw payload shape at the boundary
 * (validate.ts), (2) call into that logic, (3) turn the result into an ack +
 * broadcasts. This file builds the stores and the per-server context and
 * wires the handler groups onto each connection.
 *
 * Server is authoritative, client is never trusted: nothing here ever
 * accepts board contents, turn order, or win state from the client beyond
 * "here's the number I'm calling" - the engine (via rooms.ts) re-validates
 * everything.
 */

import type { Server as NodeHttpServer } from "node:http";
import { Server } from "socket.io";

import { getProgression } from "../api/progressionStore.ts";
import { createChainClient, loadChainConfig } from "../chain/config.ts";
import { serverError } from "../errors.ts";
import { isEstablished } from "../identity/established.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { createSiweChallenges } from "../identity/siwe.ts";
import { isAllowedOrigin, loadAllowedOrigins } from "../origins.ts";
import { createPlazaStore } from "../plaza/plaza.ts";
import { createPointsStore } from "../points/pointsStore.ts";
import { createReferralStore } from "../referral/referralStore.ts";
import { createActivityStore } from "../social/activityStore.ts";
import { createClubStore } from "../social/clubStore.ts";
import { identityHandlers } from "./handlers/identity.ts";
import { matchHandlers } from "./handlers/match.ts";
import { roomHandlers } from "./handlers/rooms.ts";
import { socialHandlers } from "./handlers/social.ts";
import { createRoomLifecycle } from "./lifecycle.ts";
import { clubsByServer, referralQualifiersByServer } from "./matchEnd.ts";
import { botConfigByServer, DEFAULT_BOT_DELAY_MS, DEFAULT_NULLIFY_TIMEOUT_MS, logTimerError } from "./matchFlow.ts";
import { activityByServer, emitQuestEventWithCards, establishedCheckByServer, pointsByServer } from "./progress.ts";
import { sweepRooms } from "./rooms.ts";
import { CLUBHOUSE_CHANNEL, clientIp, mintGuardsByServer } from "./sockets.ts";
import type { RealtimeContext, RealtimeServer, RealtimeServerOptions } from "./types.ts";

export type { LoadoutResolver, LoadoutVerifier, RealtimeServerOptions } from "./types.ts";
export { CLUBHOUSE_CHANNEL } from "./sockets.ts";
export { withFriendInvites } from "./progress.ts";

/** A turn auto-calls a random number after this long. */
const DEFAULT_TURN_TIMEOUT_MS = 25_000;
/** Missing boards are auto-arranged after this long in draft. */
const DEFAULT_DRAFT_TIMEOUT_MS = 60_000;
/** A disconnected seat can be resumed for this long before it forfeits (playing) or is dropped (draft). */
const DEFAULT_RECONNECT_GRACE_MS = 60_000;
const SWEEP_INTERVAL_MS = 60_000;
/** Per-socket token bucket over every client event. */
const RATE_BUCKET_SIZE = 30;
const RATE_REFILL_PER_SEC = 10;
/** Fresh guest accounts per client network: a burst, then one every refillMs (a person mints one, a script thousands). */
const DEFAULT_MINT_LIMIT = { burst: 30, refillMs: 6_000 };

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

  /**
   * The name each account last took a seat under. Plaza posts and club
   * rosters use it instead of the payload's nickname, so one account can't
   * post as another player (identity.nicknameFor still puts a pinned back
   * office name first). Per process: after a restart (or once the map forgot
   * the account) the account's stored name stands in until it sits down again.
   */
  const seatNames = new Map<string, string>();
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

  const lifecycle = createRoomLifecycle(io, {
    identity,
    startOpts,
    rng,
    botDelayMs,
    turnTimeoutMs,
    draftTimeoutMs,
    reconnectGraceMs,
  });
  const { clearRoomClocks, handleExit } = lifecycle;
  const ctx: RealtimeContext = {
    io,
    identity,
    plaza,
    points,
    referrals,
    activity,
    clubs,
    challenges,
    allowedOrigins,
    verifyLoadout,
    startOpts,
    nullifyTimeoutMs,
    botDelayMs,
    plazaMinMatches,
    seatNames,
    lifecycle,
    established,
    assertNotBanned,
    claimReferral,
  };
  const handlerGroups = [identityHandlers(ctx), roomHandlers(ctx), matchHandlers(ctx), socialHandlers(ctx)];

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

    for (const register of handlerGroups) register(socket);

    socket.on("disconnect", () => {
      const { roomCode, playerId } = socket.data;
      if (!roomCode || !playerId) return;
      void handleExit(roomCode, playerId, "disconnect").catch(logTimerError);
    });
  });

  return io;
}
