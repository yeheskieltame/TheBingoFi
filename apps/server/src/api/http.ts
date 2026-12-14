/**
 * Manual HTTP JSON API: no framework, a router simple enough not to need
 * one (11 endpoints). Mounted on the same node:http server as Socket.IO
 * (see index.ts: `createServer(createHttpHandler())` then socket.io
 * attaches to that same httpServer).
 *
 * Every response is JSON `{ ok: true, data }` / `{ ok: false, error }`
 * EXCEPT `GET /metadata/:id.json`, which returns the raw ERC-1155 metadata
 * object directly (see below). CORS: the metadata route is public (`*`);
 * every other route reflects only an allowlisted Origin and answers any
 * other Origin 403 - see applyCors. OPTIONS requests get a bare preflight
 * response.
 *
 * Daily anti-cheat: the server's UTC date is the only date, writes need the
 * caller's identity token, and the call sequence (./dailySequence.ts) never
 * leaves this process - responses carry only the result card's fields.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

import type { SkillDef } from "../chain/reader.ts";
import { EngineError } from "@thebingofi/engine";
import { sharedLeaderboardStore, type LeaderboardStore } from "./dailyLeaderboard.ts";
import { resolveDailySalt } from "./dailySequence.ts";
import type { ErrorCode } from "@thebingofi/protocol";
import { IP_HEADER, clientNetwork } from "../clientIp.ts";
import { createAdminHandler, isAdminPath, type AdminHandler, type AdminHandlerOptions } from "../admin/handler.ts";
import type { Faucet } from "../faucet/faucet.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { isAllowedOrigin, loadAdminOrigins, loadAllowedOrigins } from "../origins.ts";
import { createPlazaStore, type PlazaStore } from "../plaza/plaza.ts";
import type { ActivityStore } from "../social/activityStore.ts";
import { createPointsStore, type PointsStore } from "../points/pointsStore.ts";
import { createReferralStore, type ReferralStore } from "../referral/referralStore.ts";
import { createGuestPlayCap, DAILY_GUEST_PLAYS_PER_NETWORK, dailyRoutes } from "./dailyRoutes.ts";
import { type DailyDeps, fail, HttpError, ok, type RouteContext } from "./httpCommon.ts";
import { type CachedMetadata, metadataRoutes } from "./metadataRoutes.ts";
import { playerRoutes } from "./playerRoutes.ts";

export { DAILY_GUEST_PLAYS_PER_NETWORK } from "./dailyRoutes.ts";

/**
 * Sets the request's CORS headers (writeHead merges them in later). Token
 * metadata is public - wallets and explorers fetch it from anywhere. Every
 * other route only serves an allowlisted Origin; a request without one is
 * not a cross-origin browser request. Returns false after answering 403.
 */
function applyCors(req: IncomingMessage, res: ServerResponse, allowedOrigins: readonly string[]): boolean {
  let pathname = "";
  try {
    pathname = new URL(req.url ?? "/", "http://internal").pathname;
  } catch {
    // Unparseable: not the metadata route; the router answers it.
  }
  if (pathname.startsWith("/metadata/")) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return true;
  }
  // The answer depends on Origin even when there is none, so a shared cache keeps the variants apart.
  res.setHeader("Vary", "Origin");
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (!isAllowedOrigin(origin, allowedOrigins)) {
    fail(res, 403, "Origin not allowed", "ORIGIN_NOT_ALLOWED");
    return false;
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  return true;
}

/** How long a browser may reuse a preflight answer (seconds); Chromium caps it at 2 hours. */
const PREFLIGHT_MAX_AGE_S = 7200;
/** Faucet status reads one network may make per minute (each reads two balances from the chain). */
const FAUCET_VIEWS_PER_MINUTE = 30;

/**
 * node:http's shouldUpgradeCallback (index.ts): only Socket.IO's path may
 * switch protocols. Anything else carrying an Upgrade header (curl --http2's
 * h2c offer) is answered as the plain request it also is, instead of being
 * handed to the WebSocket layer, which would drop it without a reply.
 */
export function shouldUpgrade(req: IncomingMessage): boolean {
  return (req.url ?? "").startsWith("/socket.io/");
}

export interface HttpHandlerOptions {
  /**
   * Resolves a skillId to its on-chain SkillDef for GET /metadata/:id.json;
   * undefined resolves to "not registered" (404). Absent (default) means
   * chain isn't wired in for this handler - the route responds 503 rather
   * than touching a real client. Production default is built in index.ts
   * via chain/defaultVerifier.ts's createDefaultSkillService (this
   * file never builds a real chain client itself - same DI boundary as
   * realtime/server.ts's `verifyLoadout`). Tests inject a mock/stub here
   * instead (see http.test.ts).
   */
  readonly resolveSkill?: (skillId: number) => Promise<SkillDef | undefined>;
  /**
   * Plaza store instance for GET /plaza/recent. When injected (production
   * index.ts), shared with the realtime layer so both see the same messages.
   * When absent (default), a fresh PlazaStore is created for this handler.
   * Tests can inject a specific store for isolation or sharing as needed.
   */
  readonly plazaStore?: PlazaStore;
  /** Clubhouse feed: a first Daily play and a streak milestone each post a card (social/activityStore.ts). */
  readonly activityStore?: ActivityStore;
  /** Finished matches an account needs before its Daily play posts a feed card - the realtime Plaza gate. Default 1. */
  readonly plazaMinMatches?: number;
  /**
   * Stable identity store (../identity/identity.ts) for GET
   * /wallet/:address. When injected (production index.ts), it is the SAME
   * instance the realtime layer uses, so the probe sees a wallet the very
   * moment `wallet:link` records it - with the in-memory backend two
   * separate stores would never agree (Postgres shares the database, so
   * there it only matters in dev). When absent (default), a fresh store is
   * created; tests inject a stub.
   */
  readonly identityStore?: IdentityStore;
  /** Secret behind the daily call sequence. Default: resolveDailySalt(), which throws in production without DAILY_SALT. */
  readonly dailySalt?: string;
  /** The server clock the daily routes read "today" (UTC) from - tests pin it. */
  readonly now?: () => Date;
  /** Default: the process-wide store (./dailyLeaderboard.ts); tests inject a fresh one. */
  readonly leaderboardStore?: LeaderboardStore;
  /** Guest Daily plays per network and UTC day; default DAILY_GUEST_PLAYS_PER_NETWORK, 0 disables the cap. */
  readonly dailyGuestPlaysPerNetwork?: number;
  /** Browser origins served (see applyCors). Defaults to ALLOWED_ORIGINS - see ../origins.ts. */
  readonly allowedOrigins?: readonly string[];
  /** Back office overrides (../admin/handler.ts): pool, signature verifier, owner wallets, clock. */
  readonly admin?: Omit<AdminHandlerOptions, "allowedOrigins">;
  /**
   * Bingo Points (../points/pointsStore.ts) for /points/*, /progression's
   * seasonPoints and the daily award. Same "inject the shared instance in
   * production" rule as plazaStore; defaults to one backed by identityStore.
   */
  readonly pointsStore?: PointsStore;
  /** Referrals for GET /referral/me; share the realtime layer's instance (it writes claims). */
  readonly referralStore?: ReferralStore;
  /** The test-ETH faucet behind /faucet/*; absent means "disabled" (no FAUCET_PRIVATE_KEY). */
  readonly faucet?: Faucet;
}

// -- router ---------------------------------------------------------

/**
 * Builds the node:http request listener for the whole JSON API. Every
 * route's logic is wrapped so a thrown HttpError becomes its status/message
 * and any other thrown/rejected error becomes a 400 - nothing here ever
 * lets an exception escape and crash the process (see createHttpHandler's
 * own top-level catch as the last line of defense).
 */
async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  resolveSkill: ((skillId: number) => Promise<SkillDef | undefined>) | undefined,
  metadataCache: Map<number, CachedMetadata>,
  plazaStore: PlazaStore,
  identityStore: IdentityStore,
  daily: DailyDeps,
  admin: AdminHandler,
  points: PointsStore,
  referrals: ReferralStore,
  activity: ActivityStore | undefined,
  faucet: Faucet | undefined,
  limitFaucetView: (req: IncomingMessage) => void,
): Promise<void> {
  // HEAD is a GET whose body node:http leaves out.
  const method = req.method === "HEAD" ? "GET" : (req.method ?? "GET");
  let url: URL;
  try {
    url = new URL(req.url ?? "/", "http://internal");
  } catch {
    // An absolute-form target that isn't a URL ("http://[/").
    fail(res, 400, "Malformed request target", "INVALID_PAYLOAD");
    return;
  }
  const pathname = url.pathname;

  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": String(PREFLIGHT_MAX_AGE_S),
    });
    res.end();
    return;
  }

  // The back office and the public announcement answer for themselves.
  if (isAdminPath(pathname)) return admin(req, res, url);

  try {
    if (method === "GET" && pathname === "/health") {
      ok(res, { status: "ok" });
      return;
    }

    const ctx: RouteContext = {
      req,
      res,
      url,
      method,
      pathname,
      resolveSkill,
      metadataCache,
      plazaStore,
      identityStore,
      daily,
      points,
      referrals,
      activity,
      faucet,
      limitFaucetView,
    };
    for (const routes of [dailyRoutes, playerRoutes, metadataRoutes]) {
      if (await routes(ctx)) return;
    }

    fail(res, 404, `Not found: ${method} ${pathname}`);
  } catch (err) {
    if (err instanceof HttpError) {
      fail(res, err.status, err.message, err.code);
      return;
    }
    // An EngineError that got this far is still an intentional, client-facing
    // failure (a caller mistake) carrying a stable code - same deal as
    // realtime/sockets.ts's safeHandler, so keep both and map it to 400.
    if (err instanceof EngineError) {
      fail(res, 400, err.message, err.code as ErrorCode);
      return;
    }
    // Anything else is a bug on our side. Echoing `err.message` here handed
    // the caller whatever the failure happened to say - connection strings,
    // file paths, library internals - for the price of one crafted request.
    // The client gets INTERNAL and nothing else; the operator gets the log.
    console.error("[http] unhandled error:", err);
    fail(res, 500, "Internal server error", "INTERNAL");
  }
}

/** Node:http request listener for the whole JSON API - pass to `createServer`. */
export function createHttpHandler(opts: HttpHandlerOptions = {}): (req: IncomingMessage, res: ServerResponse) => void {
  const resolveSkill = opts.resolveSkill;
  // Per-handler (not module-level) so separate createHttpHandler() calls -
  // e.g. one per test - never share cached metadata across different
  // resolveSkill implementations.
  const metadataCache = new Map<number, CachedMetadata>();
  // Use the injected plaza store, or create a fresh one as a fallback.
  // Postgres shares the DB across stores, but the in-memory backend does
  // NOT share history - production must inject the single shared store
  // (see index.ts), or /plaza/recent would read an empty private buffer.
  const plazaStore = opts.plazaStore ?? createPlazaStore();
  // Same "inject the shared instance in production" rule as plazaStore
  // above - see HttpHandlerOptions.identityStore.
  const identityStore = opts.identityStore ?? createIdentityStore();
  // Resolved at construction, so index.ts's boot fails fast on a missing production salt.
  const now = opts.now ?? (() => new Date());
  const store = opts.leaderboardStore ?? sharedLeaderboardStore;
  const daily: DailyDeps = {
    salt: opts.dailySalt ?? resolveDailySalt(),
    now,
    today: () => now().toISOString().slice(0, 10),
    store,
    feedMinMatches: opts.plazaMinMatches ?? 1,
    reserveGuestPlay: createGuestPlayCap(opts.dailyGuestPlaysPerNetwork ?? DAILY_GUEST_PLAYS_PER_NETWORK, store),
  };

  const allowedOrigins = opts.allowedOrigins ?? loadAllowedOrigins();
  const admin = createAdminHandler({ resolveSkill, ...opts.admin, allowedOrigins: loadAdminOrigins(allowedOrigins) });
  const points = opts.pointsStore ?? createPointsStore(identityStore);
  const referrals = opts.referralStore ?? createReferralStore();
  /** Network -> faucet status reads in its current minute. Loopback (local dev) is never limited. */
  const faucetViews = new Map<string, { readonly start: number; count: number }>();
  const limitFaucetView = (req: IncomingMessage): void => {
    const network = clientNetwork(req.headers[IP_HEADER], req.socket.remoteAddress);
    if (network === undefined) return;
    const at = now().getTime();
    if (faucetViews.size >= 10_000) {
      for (const [key, window] of faucetViews) if (at - window.start >= 60_000) faucetViews.delete(key);
    }
    const window = faucetViews.get(network);
    if (!window || at - window.start >= 60_000) faucetViews.set(network, { start: at, count: 1 });
    else if (++window.count > FAUCET_VIEWS_PER_MINUTE) {
      throw new HttpError(429, "Too many faucet checks - wait a minute", "RATE_LIMITED");
    }
  };

  return (req, res) => {
    if (!applyCors(req, res, allowedOrigins)) return;
    handleRequest(
      req,
      res,
      resolveSkill,
      metadataCache,
      plazaStore,
      identityStore,
      daily,
      admin,
      points,
      referrals,
      opts.activityStore,
      opts.faucet,
      limitFaucetView,
    ).catch((err: unknown) => {
      try {
        console.error("[http] unhandled error:", err);
        if (!res.headersSent) {
          fail(res, 500, "Internal server error", "INTERNAL");
        } else {
          res.end();
        }
      } catch {
        // Response is already broken beyond repair; nothing more we can do
        // without crashing the process, which is the one thing we must not do.
      }
    });
  };
}
