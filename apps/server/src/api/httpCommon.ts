/**
 * What every HTTP route group (dailyRoutes.ts, playerRoutes.ts,
 * metadataRoutes.ts) shares: path and token parsing, HttpError, the JSON body
 * reader, the response envelope, and the per-request RouteContext.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

import type { ErrorCode } from "@thebingofi/protocol";
import type { SkillDef } from "../chain/reader.ts";
import type { Faucet } from "../faucet/faucet.ts";
import type { IdentityStore } from "../identity/identity.ts";
import type { PlazaStore } from "../plaza/plaza.ts";
import type { PointsStore } from "../points/pointsStore.ts";
import type { ReferralStore } from "../referral/referralStore.ts";
import type { ActivityStore } from "../social/activityStore.ts";
import type { LeaderboardStore } from "./dailyLeaderboard.ts";
import type { CachedMetadata } from "./metadataRoutes.ts";

const MAX_BODY_BYTES = 10 * 1024;
const BEARER_RE = /^Bearer\s+(\S+)$/i;

/** Every :playerId route keys stores by the uuid accountId (players.id) - reject garbage before it can 500 the Postgres path (uuid column comparison). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requirePlayerId(pathname: string, prefix: string): string {
  let playerId: string;
  try {
    playerId = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    throw new HttpError(400, "playerId must be a UUID", "INVALID_PAYLOAD");
  }
  if (!UUID_RE.test(playerId)) throw new HttpError(400, "playerId must be a UUID", "INVALID_PAYLOAD");
  return playerId;
}

/** Same address shape realtime/validate.ts's `validateWalletAddress` enforces - a 0x-prefixed 20-byte hex address. */
const WALLET_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const INVALID_ADDRESS_MESSAGE = "address must be a 0x-prefixed 20-byte hex address";

/** Parses GET /wallet/:address's segment, returning it LOWERCASED - `players.wallet` only ever holds lowercase (see identity/identity.ts). */
export function requireWalletAddress(pathname: string, prefix: string): string {
  let address: string;
  try {
    address = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    throw new HttpError(400, INVALID_ADDRESS_MESSAGE, "INVALID_PAYLOAD");
  }
  if (!WALLET_ADDRESS_RE.test(address)) throw new HttpError(400, INVALID_ADDRESS_MESSAGE, "INVALID_PAYLOAD");
  return address.toLowerCase();
}

/**
 * An error with an HTTP status attached - thrown by validators, caught once
 * at the top of handleRequest. `code` is the stable, machine-readable
 * reason that goes out in the envelope next to `message` (see
 * @thebingofi/protocol's ErrorCode and `fail` below); it's optional because
 * a handful of failures genuinely have nothing a client would branch on
 * (an unknown route, an unregistered token id) - those stay code-less
 * rather than getting a made-up one.
 *
 * Fields are declared + assigned in the constructor body, not as parameter
 * properties: `erasableSyntaxOnly` is on for this package.
 */
export class HttpError extends Error {
  readonly status: number;
  readonly code?: ErrorCode;

  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The calling account, from `Authorization: Bearer <identity token>` - a read-only lookup that never mints an account. */
export async function requireAccount(req: IncomingMessage, identityStore: IdentityStore): Promise<string> {
  const accountId = await optionalAccount(req, identityStore);
  if (!accountId) {
    throw new HttpError(401, "A valid identity token is required (Authorization: Bearer <token>)", "UNAUTHORIZED");
  }
  return accountId;
}

/** Like requireAccount, but no token or a dead one is just an anonymous caller. */
export async function optionalAccount(req: IncomingMessage, identityStore: IdentityStore): Promise<string | undefined> {
  const token = BEARER_RE.exec(req.headers.authorization ?? "")?.[1];
  return token === undefined ? undefined : (await identityStore.resolveToken(token))?.playerId;
}

// -- body parsing -----------------------------------------------------------

/**
 * Reads and JSON-parses the request body, capped at MAX_BODY_BYTES so a
 * malicious/broken client can't exhaust memory. Resolves `undefined` for an
 * empty body; rejects (never throws synchronously) on oversize or invalid
 * JSON so callers can turn that into a clean 400 instead of a crash.
 *
 * Deliberately does NOT destroy the socket on oversize: it keeps draining
 * (without buffering past the cap) until the client finishes sending, then
 * rejects - destroying mid-request resets the TCP connection before our
 * 400 response can be written, which the client sees as a hard failure
 * rather than a clean HTTP error.
 */
export function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];

    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (tooLarge) {
        reject(new HttpError(400, `Request body exceeds ${MAX_BODY_BYTES} bytes`, "INVALID_PAYLOAD"));
        return;
      }
      if (chunks.length === 0) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "Invalid JSON body", "INVALID_PAYLOAD"));
      }
    });

    // The client hung up mid-body ("aborted"): an ordinary 400, never an unhandled error in the log.
    req.on("error", () => reject(new HttpError(400, "Request body was not completed", "INVALID_PAYLOAD")));
  });
}

// -- responses ----------------------------------------------------------

export function sendJson(res: ServerResponse, status: number, body: unknown, cacheControl?: string): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...(cacheControl === undefined ? {} : { "Cache-Control": cacheControl }),
  });
  res.end(payload);
}

/** `cacheControl` is only passed by routes whose answer must never be reused from a cache (see GET /wallet/:address). */
export function ok(res: ServerResponse, data: unknown, cacheControl?: string): void {
  sendJson(res, 200, { ok: true, data }, cacheControl);
}

/** Writes the `{ ok: false, error, code? }` envelope - `code` is omitted entirely when the failure has none (see HttpError). */
export function fail(res: ServerResponse, status: number, error: string, code?: ErrorCode): void {
  sendJson(res, status, { ok: false, error, ...(code === undefined ? {} : { code }) });
}

/** Everything the daily routes need, resolved once per handler. */
export interface DailyDeps {
  readonly salt: string;
  readonly now: () => Date;
  readonly today: () => string;
  readonly store: LeaderboardStore;
  readonly feedMinMatches: number;
  /**
   * Holds one of the caller's network's guest plays for `date` (throws 429
   * DAILY_GUEST_LIMIT past the cap). Returns the release for a play that
   * wasn't recorded, or undefined when nothing was held.
   */
  readonly reserveGuestPlay: (
    req: IncomingMessage,
    accountId: string,
    date: string,
  ) => Promise<(() => void) | undefined>;
}

/** One request plus everything a route group needs, built by http.ts's handleRequest. */
export interface RouteContext {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  /** HEAD is folded into GET. */
  readonly method: string;
  readonly pathname: string;
  readonly resolveSkill: ((skillId: number) => Promise<SkillDef | undefined>) | undefined;
  readonly metadataCache: Map<number, CachedMetadata>;
  readonly plazaStore: PlazaStore;
  readonly identityStore: IdentityStore;
  readonly daily: DailyDeps;
  readonly points: PointsStore;
  readonly referrals: ReferralStore;
  readonly activity: ActivityStore | undefined;
  readonly faucet: Faucet | undefined;
  /** Counts one faucet status read for the caller's network; throws 429 RATE_LIMITED past FAUCET_VIEWS_PER_MINUTE. */
  readonly limitFaucetView: (req: IncomingMessage) => void;
}
