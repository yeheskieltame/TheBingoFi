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
import { decodeEffectType } from "../chain/effectType.ts";
import { challengeNumber, playChallenge, streakFromDates } from "@thebingofi/engine/daily";
import {
  BOARD_SIZE,
  CELL_SWAP,
  DEFAULT_SKILL_NUMBERS,
  DOUBLE_CALL,
  EngineError,
  GHOST_CALL,
  NULLIFY,
  WILD_DAUB,
  type Board,
} from "@thebingofi/engine";
import { levelForXp } from "@thebingofi/engine/progression";
import { sharedLeaderboardStore, type DailyPlay, type LeaderboardStore } from "./dailyLeaderboard.ts";
import { dailyCallSequence, resolveDailySalt } from "./dailySequence.ts";
import type {
  DailyLeaderboardResponse,
  DailyPlayResponse,
  DailyStreakResponse,
  DailyTodayResponse,
  ErrorCode,
  FaucetView,
  PointsLeaderboardResponse,
  PointsSummaryResponse,
  ReferralView,
  ProgressionView,
  PublicProfileResponse,
  PlazaRecentItem,
  SkillMetadataResponse,
  WalletLinkedResponse,
} from "@thebingofi/protocol";
import { getProgress } from "./questStore.ts";
import { getProgression } from "./progressionStore.ts";
import { listCosmetics } from "./cosmeticStore.ts";
import { getActiveQuests, getSkillMeta, liveOpsVersion } from "../liveops/liveOps.ts";
import { createAdminHandler, isAdminPath, type AdminHandler, type AdminHandlerOptions } from "../admin/handler.ts";
import { clientNetwork } from "../clientIp.ts";
import type { Faucet } from "../faucet/faucet.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { isAllowedOrigin, loadAdminOrigins, loadAllowedOrigins } from "../origins.ts";
import { createPlazaStore, type PlazaStore } from "../plaza/plaza.ts";
import { validateNickname } from "../social/nickname.ts";
import type { ActivityStore } from "../social/activityStore.ts";
import { createPointsStore, type PointsStore } from "../points/pointsStore.ts";
import { createReferralStore, type ReferralStore } from "../referral/referralStore.ts";

const MAX_BODY_BYTES = 10 * 1024;
const BEARER_RE = /^Bearer\s+(\S+)$/i;

/** Every :playerId route keys stores by the uuid accountId (players.id) - reject garbage before it can 500 the Postgres path (uuid column comparison). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requirePlayerId(pathname: string, prefix: string): string {
  let playerId: string;
  try {
    playerId = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    throw new HttpError(400, "playerId must be a UUID", "INVALID_PAYLOAD");
  }
  if (!UUID_RE.test(playerId)) throw new HttpError(400, "playerId must be a UUID", "INVALID_PAYLOAD");
  return playerId;
}

/** Same address shape realtime/server.ts's `validateWalletAddress` enforces - a 0x-prefixed 20-byte hex address. */
const WALLET_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const INVALID_ADDRESS_MESSAGE = "address must be a 0x-prefixed 20-byte hex address";

/** Parses GET /wallet/:address's segment, returning it LOWERCASED - `players.wallet` only ever holds lowercase (see identity/identity.ts). */
function requireWalletAddress(pathname: string, prefix: string): string {
  let address: string;
  try {
    address = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    throw new HttpError(400, INVALID_ADDRESS_MESSAGE, "INVALID_PAYLOAD");
  }
  if (!WALLET_ADDRESS_RE.test(address)) throw new HttpError(400, INVALID_ADDRESS_MESSAGE, "INVALID_PAYLOAD");
  return address.toLowerCase();
}

// -- metadata (GET /metadata/:id.json) -----------------------------------

/**
 * Where skill artwork lives: the web app's /public (docs/skill-system.mdx's "A
 * premium identity per skill" slots). Override with ASSET_BASE_URL when the
 * web app moves to another domain - the on-chain metadataURI never has to
 * change.
 */
const METADATA_ASSET_BASE_URL = process.env.ASSET_BASE_URL ?? "https://thebingofi.vercel.app/assets/skills";
const METADATA_CACHE_TTL_MS = 5 * 60 * 1000;
const METADATA_CACHE_CONTROL = "public, max-age=300";
/** 64 lowercase hex digits, zero-padded - the ERC-1155 metadata URI {id} substitution convention. */
const HEX_METADATA_ID_RE = /^[0-9a-f]{64}$/;
const DECIMAL_METADATA_ID_RE = /^[0-9]+$/;

/** One sentence per effectType (CLAUDE.md/docs/skill-system.mdx's 5 starter skills) - English, no fallback data available on-chain to derive this from. */
const EFFECT_DESCRIPTIONS: Readonly<Record<string, string>> = {
  [WILD_DAUB]: "The number on this card is marked on your board right away.",
  [DOUBLE_CALL]: "Calls the number on this card for everyone, then you still make your normal call.",
  [GHOST_CALL]: "The number on this card marks only your board, and nobody can call it after that.",
  [CELL_SWAP]: "Moves the number on this card to any cell you pick on your board.",
  [NULLIFY]: "Cancels an opponent's skill and marks the number on this card on your board.",
};

/** "WILD_DAUB" -> "Wild Daub" - generic, so any future effectType still gets a sensible name without a lookup table. */
function humanizeEffectType(effectType: string): string {
  return effectType
    .toLowerCase()
    .split("_")
    .filter((word) => word.length > 0)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
}

/** "WILD_DAUB" -> "wild-daub", for the placeholder asset URLs below. */
function slugifyEffectType(effectType: string): string {
  return effectType.toLowerCase().replace(/_/g, "-");
}

/** Builds the ERC-1155 metadata JSON for one skill (docs/skill-system.mdx's "A premium identity per skill" metadata slots). */
function skillMetadata(skillId: number, def: SkillDef): SkillMetadataResponse {
  const effectType = decodeEffectType(def.effectType);
  const slug = slugifyEffectType(effectType);
  // The back office's presentation for this token id wins field by field (liveops/liveOps.ts).
  const override = getSkillMeta(skillId);
  const featured = override?.featuredNumber ?? DEFAULT_SKILL_NUMBERS[effectType];
  return {
    name: override?.name ?? humanizeEffectType(effectType),
    description:
      override?.description ?? EFFECT_DESCRIPTIONS[effectType] ?? "A special skill effect used during a match.",
    // No video asset yet: animation_url is deliberately omitted rather than
    // pointing to a file that 404s in third-party wallets/marketplaces.
    image: override?.image ?? `${METADATA_ASSET_BASE_URL}/${slug}.png`,
    attributes: [
      { trait_type: "Effect", value: effectType },
      ...(featured === undefined ? [] : [{ trait_type: "Featured Number", value: featured }]),
      { trait_type: "Kind", value: def.kind === 0 ? "Skill" : "Skin" },
      { trait_type: "Rarity", value: def.rarity },
      { trait_type: "Charges", value: def.charges },
      { trait_type: "Max Per Loadout", value: def.maxPerLoadout },
    ],
  };
}

/**
 * Parses a GET /metadata/:id.json path segment (with the ".json" suffix
 * already stripped): either a plain decimal skillId ("1") or a 64-hex-digit
 * lowercase zero-padded id like the ERC-1155 metadata URI {id} substitution
 * ("000...0001") - both resolve to the same skillId. undefined for anything
 * else, or a non-positive/unsafe result.
 */
function parseMetadataId(raw: string): number | undefined {
  let value: number;
  if (HEX_METADATA_ID_RE.test(raw)) {
    value = Number(BigInt(`0x${raw}`));
  } else if (DECIMAL_METADATA_ID_RE.test(raw)) {
    value = Number(raw);
  } else {
    return undefined;
  }
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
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
class HttpError extends Error {
  readonly status: number;
  readonly code?: ErrorCode;

  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The calling account, from `Authorization: Bearer <identity token>` - a read-only lookup that never mints an account. */
async function requireAccount(req: IncomingMessage, identityStore: IdentityStore): Promise<string> {
  const accountId = await optionalAccount(req, identityStore);
  if (!accountId) {
    throw new HttpError(401, "A valid identity token is required (Authorization: Bearer <token>)", "UNAUTHORIZED");
  }
  return accountId;
}

/** Like requireAccount, but no token or a dead one is just an anonymous caller. */
async function optionalAccount(req: IncomingMessage, identityStore: IdentityStore): Promise<string | undefined> {
  const token = BEARER_RE.exec(req.headers.authorization ?? "")?.[1];
  return token === undefined ? undefined : (await identityStore.resolveToken(token))?.playerId;
}

/** A repeat play's response: rebuilt from the stored first play, never from the new board. */
function storedResult(play: DailyPlay, date: string, sequence: readonly number[]) {
  if (play.board !== null) return playChallenge(play.board, date, sequence);
  // Pre-002 rows carry no board, so the grid can't be rebuilt.
  return {
    number: challengeNumber(date),
    score: play.score,
    callsToBingo: play.callsToBingo,
    markedAtBingo: new Array<boolean>(BOARD_SIZE).fill(false),
  };
}

function validateBoardNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) throw new HttpError(400, "board must be an array", "INVALID_BOARD");
  const numbers: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number") throw new HttpError(400, "board must contain only numbers", "INVALID_BOARD");
    numbers.push(entry);
  }
  return numbers;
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
function readJsonBody(req: IncomingMessage): Promise<unknown> {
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

function sendJson(res: ServerResponse, status: number, body: unknown, cacheControl?: string): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...(cacheControl === undefined ? {} : { "Cache-Control": cacheControl }),
  });
  res.end(payload);
}

/** `cacheControl` is only passed by routes whose answer must never be reused from a cache (see GET /wallet/:address). */
/** Daily-streak lengths worth a feed card. */
const STREAK_MILESTONES = new Set([3, 7, 14, 30, 50, 100]);

/** The Daily score card, plus a streak card when today's play reached a milestone. */
async function postDailyCards(
  activity: ActivityStore,
  daily: DailyDeps,
  accountId: string,
  nickname: string,
  result: { readonly number: number; readonly score: number; readonly callsToBingo: number },
  date: string,
): Promise<void> {
  // Anyone may play, but only an account past the Plaza's PLAY_FIRST gate reaches the
  // shared feed: guests are free to mint, so a script could flood it otherwise.
  if ((await getProgression(accountId)).matchesPlayed < daily.feedMinMatches) return;
  const actor = { accountId, nickname };
  await activity.add({
    ...actor,
    data: { kind: "daily_played", number: result.number, score: result.score, callsToBingo: result.callsToBingo },
  });
  const { streak } = streakFromDates(await daily.store.getPlayedDates(accountId), date);
  if (STREAK_MILESTONES.has(streak)) await activity.add({ ...actor, data: { kind: "streak", days: streak } });
}

function ok(res: ServerResponse, data: unknown, cacheControl?: string): void {
  sendJson(res, 200, { ok: true, data }, cacheControl);
}

/** Writes the `{ ok: false, error, code? }` envelope - `code` is omitted entirely when the failure has none (see HttpError). */
function fail(res: ServerResponse, status: number, error: string, code?: ErrorCode): void {
  sendJson(res, status, { ok: false, error, ...(code === undefined ? {} : { code }) });
}

/** Like sendJson, but for GET /metadata/:id.json's raw (non-enveloped) ERC-1155 response, cacheable by clients/CDNs via Cache-Control. */
function sendMetadata(res: ServerResponse, body: unknown, cacheControl: string): void {
  const payload = JSON.stringify(body);
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": cacheControl,
  });
  res.end(payload);
}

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

/**
 * node:http's shouldUpgradeCallback (index.ts): only Socket.IO's path may
 * switch protocols. Anything else carrying an Upgrade header (curl --http2's
 * h2c offer) is answered as the plain request it also is, instead of being
 * handed to the WebSocket layer, which would drop it without a reply.
 */
export function shouldUpgrade(req: IncomingMessage): boolean {
  return (req.url ?? "").startsWith("/socket.io/");
}

interface CachedMetadata {
  readonly metadata: SkillMetadataResponse;
  readonly expiresAt: number;
  /** liveOpsVersion() it was built at: a back office edit rebuilds it at once. */
  readonly version: number;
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

/** Everything the daily routes need, resolved once per handler. */
interface DailyDeps {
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

/** Guest Daily plays per network (an IPv4 address or IPv6 /64) and UTC day; wallet-linked accounts are never capped. */
export const DAILY_GUEST_PLAYS_PER_NETWORK = 3;

/**
 * BIN-68: a network's free guests are free Daily probes (callsToBingo shows
 * how good a board was). A play is held before it is recorded, so a burst of
 * parallel requests can't slip past the cap; a repeat play (it only reads
 * back the stored result) is never refused. Loopback is never capped.
 * // ponytail: per process and in memory; a restart resets the day's counts.
 */
function createGuestPlayCap(limit: number, store: LeaderboardStore): DailyDeps["reserveGuestPlay"] {
  let day = "";
  const plays = new Map<string, number>();
  return async (req, accountId, date) => {
    const network = clientNetwork(req.headers["x-forwarded-for"], req.socket.remoteAddress);
    if (limit <= 0 || network === undefined) return undefined;
    if ((plays.get(network) ?? 0) >= limit && day === date) {
      if ((await store.getPlayedDates(accountId)).includes(date)) return undefined;
      throw new HttpError(429, "Too many guest Daily plays from this network today", "DAILY_GUEST_LIMIT");
    }
    if (day !== date) {
      day = date;
      plays.clear();
    }
    plays.set(network, (plays.get(network) ?? 0) + 1);
    return () => {
      if (day === date) plays.set(network, Math.max(0, (plays.get(network) ?? 0) - 1));
    };
  };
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

    // Every daily route reads the server's own UTC day; a client `date` (query or body) is ignored.
    if (method === "GET" && pathname === "/daily/today") {
      const date = daily.today();
      ok(res, { number: challengeNumber(date), date } satisfies DailyTodayResponse);
      return;
    }

    if (method === "POST" && pathname === "/daily/play") {
      const accountId = await requireAccount(req, identityStore);
      if (await identityStore.isBanned(accountId)) throw new HttpError(403, "This account is suspended", "BANNED");
      const body = await readJsonBody(req);
      if (typeof body !== "object" || body === null) {
        throw new HttpError(400, "Body must be a JSON object", "INVALID_PAYLOAD");
      }
      const record = body as Record<string, unknown>;

      // A back office rename pins the name the board and the feed card show.
      const nickname = await identityStore.nicknameFor(accountId, validateNickname(record.nickname));
      const board = validateBoardNumbers(record.board) as Board;
      const date = daily.today();
      const sequence = dailyCallSequence(daily.salt, date);

      let result;
      try {
        result = playChallenge(board, date, sequence);
      } catch (err) {
        // The code is the ENGINE's to choose, not ours to hardcode: it
        // throws INVALID_BOARD today, but a future validation split (say,
        // "board has duplicates" vs "board is the wrong size") must reach
        // the client unchanged. `code` is typed `string` on EngineError so
        // the server's wider union can reuse the class - narrowing back to
        // ErrorCode here mirrors realtime/server.ts's safeHandler.
        const code: ErrorCode = err instanceof EngineError ? (err.code as ErrorCode) : "INVALID_BOARD";
        throw new HttpError(400, err instanceof Error ? err.message : "Invalid board", code);
      }

      const wallet = (await identityStore.walletOf(accountId)) ?? undefined;
      const release = wallet ? undefined : await daily.reserveGuestPlay(req, accountId, date);
      let submitted;
      try {
        submitted = await daily.store.submitScore(date, {
          accountId,
          nickname,
          score: result.score,
          callsToBingo: result.callsToBingo,
          board,
          ...(wallet ? { wallet } : {}),
        });
      } catch (err) {
        release?.();
        throw err;
      }
      const { inserted, play } = submitted;
      if (!inserted) release?.();
      // The first play of the day is final: a repeat gets that play's result back.
      const counted = inserted ? result : storedResult(play, date, sequence);
      if (inserted) {
        // The play already counts; a ledger hiccup must not turn it into an error.
        await points
          .awardDaily({ accountId, date, score: result.score, nickname, at: daily.now() })
          .catch((err: unknown) => console.error(`[http] daily BP for ${accountId} failed:`, err));
        if (activity) {
          await postDailyCards(activity, daily, accountId, nickname, result, date).catch((err: unknown) =>
            console.error(`[http] daily feed card for ${accountId} failed:`, err),
          );
        }
      }

      // Fields picked one by one so nothing order-revealing can ride along, and markedAtBingo
      // holds only the complete lines' cells (engine daily/challenge.ts).
      // ponytail: callsToBingo itself still leaks. N throwaway guests are N tries at today's
      // board and the real account replays the best one (sim: ~19 calls after 10-30 probes vs
      // ~21-22 for one honest play; the line cells add about one call more). Bounded since
      // BIN-68: only wallet-linked plays are ranked and earn BP, and a network gets
      // DAILY_GUEST_PLAYS_PER_NETWORK guest plays a day. Next step if it is still farmed: hold
      // scores back until the UTC day ends.
      const response: DailyPlayResponse = {
        number: counted.number,
        score: counted.score,
        callsToBingo: counted.callsToBingo,
        markedAtBingo: counted.markedAtBingo,
        alreadyPlayed: !inserted,
      };
      ok(res, response);
      return;
    }

    if (method === "GET" && pathname === "/daily/leaderboard") {
      // Nicknames aren't unique, so the viewer's own row is tagged here, from their token.
      const viewer = await optionalAccount(req, identityStore);
      const entries: DailyLeaderboardResponse = await daily.store.getLeaderboard(daily.today(), viewer);
      ok(res, entries, "no-store");
      return;
    }

    if (method === "GET" && pathname.startsWith("/daily/streak/")) {
      // `:playerId` = the stable accountId, same convention as
      // /quests/progress/ and /progression/ below. An account that never
      // played is NOT a 404 - "no played dates" and "a brand-new player"
      // are the same thing, and both mean a zero streak.
      const playerId = requirePlayerId(pathname, "/daily/streak/");
      const dates = await daily.store.getPlayedDates(playerId);
      ok(res, streakFromDates(dates, daily.today()) satisfies DailyStreakResponse);
      return;
    }

    if (method === "GET" && pathname === "/quests") {
      ok(res, getActiveQuests());
      return;
    }

    if (method === "GET" && pathname.startsWith("/quests/progress/")) {
      // `:playerId` here means the stable accountId from identity:hello
      // (see server/API.md's "Identity" section) - kept in the URL/param
      // name for backward compatibility, but it is NOT realtime/rooms.ts's
      // ephemeral per-room playerId. Only the current day / ISO week /
      // season's rows come back, so a client can match rows by questId alone.
      const playerId = requirePlayerId(pathname, "/quests/progress/");
      ok(res, await getProgress(playerId, daily.today(), await points.currentSeasonId()));
      return;
    }

    if (method === "GET" && pathname.startsWith("/progression/")) {
      // `:playerId` = the stable accountId, same convention as
      // /quests/progress/ above. An account with nothing recorded yet is
      // NOT a 404 - it gets the zeroed level-1 view, since "no progression
      // rows" and "a brand-new player" are the same thing here.
      const playerId = requirePlayerId(pathname, "/progression/");
      const [state, seasonPoints] = await Promise.all([getProgression(playerId), points.seasonBalance(playerId)]);
      // Level fields are derived here, server-side, so every client renders
      // the same curve (see engine progression's levelForXp). Season points
      // are the account's Bingo Points balance in the current season.
      const view: ProgressionView = { ...state, ...levelForXp(state.xp), seasonPoints };
      ok(res, view);
      return;
    }

    if (method === "GET" && pathname.startsWith("/profile/")) {
      const address = requireWalletAddress(pathname, "/profile/");
      const account = await identityStore.accountByWallet(address);
      if (!account) throw new HttpError(404, `No player is linked to ${address}`, "NOT_FOUND");
      const [state, summary, dates, cosmetics] = await Promise.all([
        getProgression(account.playerId),
        points.summary(account.playerId, daily.now()),
        daily.store.getPlayedDates(account.playerId),
        listCosmetics(account.playerId),
      ]);
      const view: PublicProfileResponse = {
        ...state,
        ...levelForXp(state.xp),
        seasonPoints: summary.balance,
        nickname: account.nickname,
        ...(summary.rank === undefined ? {} : { seasonRank: summary.rank }),
        dailyStreak: streakFromDates(dates, daily.today()).streak,
        cosmetics,
      };
      ok(res, view, "no-store");
      return;
    }

    if (method === "GET" && pathname === "/points/me") {
      const accountId = await requireAccount(req, identityStore);
      ok(res, (await points.summary(accountId, daily.now())) satisfies PointsSummaryResponse, "no-store");
      return;
    }

    if (method === "GET" && pathname === "/referral/me") {
      const accountId = await requireAccount(req, identityStore);
      ok(res, (await referrals.view(accountId)) satisfies ReferralView, "no-store");
      return;
    }

    // The test-ETH drip goes only to the account's own linked wallet, never to an address the caller names.
    if (method === "GET" && pathname === "/faucet/me") {
      const accountId = await requireAccount(req, identityStore);
      const view: FaucetView = faucet
        ? await faucet.view(accountId, await identityStore.walletOf(accountId))
        : { status: "disabled", amountWei: "0", nextClaimAt: null };
      ok(res, view, "no-store");
      return;
    }

    if (method === "POST" && pathname === "/faucet/claim") {
      const accountId = await requireAccount(req, identityStore);
      if (await identityStore.isBanned(accountId)) throw new HttpError(403, "This account is suspended", "BANNED");
      if (!faucet) throw new HttpError(503, "The faucet is not configured", "FAUCET_UNAVAILABLE");
      ok(res, await faucet.claim(accountId, await identityStore.walletOf(accountId)), "no-store");
      return;
    }

    if (method === "GET" && pathname === "/points/leaderboard") {
      ok(res, (await points.leaderboard()) satisfies PointsLeaderboardResponse);
      return;
    }

    if (method === "GET" && pathname === "/plaza/recent") {
      const rawLimit = url.searchParams.get("limit");
      const parsed = rawLimit === null ? NaN : Number.parseInt(rawLimit, 10);
      const limit = Number.isNaN(parsed) ? 3 : Math.min(10, Math.max(1, parsed));
      const history = await plazaStore.getHistory();
      const items: PlazaRecentItem[] = history
        .filter((message) => message.replyTo === undefined)
        .slice(-limit)
        .reverse()
        .map((message) => ({
          id: message.id,
          nickname: message.nickname,
          text: message.text,
          at: message.at,
          hasAttachment: message.attachment !== undefined,
        }));
      ok(res, items);
      return;
    }

    if (method === "GET" && pathname.startsWith("/wallet/")) {
      // Whether ANY account is linked to this address, and nothing else -
      // it exists so a client can decide whether to offer `wallet:login`
      // WITHOUT prompting for a signature first (see server/API.md's
      // "Wallet login (sessions)"). Boolean-only on purpose: an accountId
      // here would let anyone enumerate accounts from public addresses.
      const address = requireWalletAddress(pathname, "/wallet/");
      const linked = await identityStore.isWalletLinked(address);
      // no-store: the answer flips the moment that wallet links or a fresh
      // account claims it, and a stale "false" would silently deny someone
      // their own account.
      ok(res, { linked } satisfies WalletLinkedResponse, "no-store");
      return;
    }

    if (method === "GET" && pathname.startsWith("/metadata/") && pathname.endsWith(".json")) {
      const idPart = pathname.slice("/metadata/".length, -".json".length);
      const skillId = parseMetadataId(idPart);
      if (skillId === undefined) throw new HttpError(400, `Invalid metadata id "${idPart}"`, "INVALID_PAYLOAD");
      if (!resolveSkill) throw new HttpError(503, "Chain not configured - metadata unavailable", "CHAIN_UNAVAILABLE");

      const now = Date.now();
      const cached = metadataCache.get(skillId);
      if (cached && cached.expiresAt > now && cached.version === liveOpsVersion()) {
        sendMetadata(res, cached.metadata, METADATA_CACHE_CONTROL);
        return;
      }

      // The production resolver is the shared catalog cache (chain/skillService.ts):
      // unknown ids are answered from a recent snapshot, an RPC failure is CHAIN_UNAVAILABLE.
      const def = await resolveSkill(skillId).catch((err: unknown) => {
        if (err instanceof EngineError && err.code === "CHAIN_UNAVAILABLE") {
          throw new HttpError(503, err.message, "CHAIN_UNAVAILABLE");
        }
        throw err;
      });
      if (!def) throw new HttpError(404, `Skill ${skillId} not found`);

      const metadata = skillMetadata(skillId, def);
      metadataCache.set(skillId, { metadata, expiresAt: now + METADATA_CACHE_TTL_MS, version: liveOpsVersion() });
      sendMetadata(res, metadata, METADATA_CACHE_CONTROL);
      return;
    }

    fail(res, 404, `Not found: ${method} ${pathname}`);
  } catch (err) {
    if (err instanceof HttpError) {
      fail(res, err.status, err.message, err.code);
      return;
    }
    // An EngineError that got this far is still an intentional, client-facing
    // failure (a caller mistake) carrying a stable code - same deal as
    // realtime/server.ts's safeHandler, so keep both and map it to 400.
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
