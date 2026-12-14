/**
 * The back office HTTP API (contract: @thebingofi/protocol admin.ts) plus the
 * public GET /announcement. Mounted by ../api/http.ts after CORS; answers with
 * the same `{ ok, data }` / `{ ok, error, code }` envelope. Postgres only:
 * without DATABASE_URL every /admin route is 503 and the announcement is null.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { EngineError } from "@thebingofi/engine";
import type {
  AdminMeResponse,
  AdminNonceResponse,
  AdminRole,
  AdminSessionResponse,
  AnnouncementResponse,
  ErrorCode,
} from "@thebingofi/protocol";

import { createDefaultActivityScanner, type ActivityScanner } from "../chain/activity.ts";
import { createChainClient, loadChainConfig } from "../chain/config.ts";
import { ipGroup } from "../clientIp.ts";
import { pool as defaultPool } from "../db/pool.ts";
import { forgetBan } from "../identity/identity.ts";
import type { SignatureVerifier } from "../identity/siwe.ts";
import { isAllowedOrigin } from "../origins.ts";
import { liveRoomStats as defaultLiveRoomStats } from "../realtime/rooms.ts";
import {
  ADMIN_SESSION_TTL_MS,
  createAdminChallenges,
  hashSessionToken,
  hasRole,
  newSessionToken,
  parseAdminWallets,
} from "./auth.ts";
import { reloadLiveOps } from "../liveops/liveOps.ts";
import { allowedMethods, matchRoute, type MatchedRoute } from "./routes.ts";
import { createAdminStore, type AdminStore } from "./store.ts";
import {
  AdminHttpError,
  decodeSerialCursor,
  decodeTimeCursor,
  invalid,
  requireObject,
  requireQuestId,
  requireSeasonId,
  requireSerialId,
  requireUuid,
  requireWallet,
  validateAdminAdd,
  validateAnnouncement,
  validateClubRename,
  validatePointsConfig,
  validateQuestSave,
  validateSkillMeta,
  requireSkillId,
  validateFlagResolve,
  validateFlagStatusFilter,
  validateExclusionAdd,
  validateLogin,
  validateMetricsDays,
  validateNickname,
  validatePointsAdjust,
  validateQuery,
  validateReason,
  validateSeasonCreate,
} from "./validate.ts";

const MAX_BODY_BYTES = 10 * 1024;
/** A roster import (POST /admin/metrics/exclusions): up to 500 entries. */
const MAX_IMPORT_BODY_BYTES = 128 * 1024;
const BEARER_RE = /^Bearer\s+(\S+)$/i;
const ANNOUNCEMENT_CACHE_CONTROL = "public, max-age=60";

export interface AdminHandlerOptions {
  /** Browser origins a sign-in message may name (the SIWE domain): the back office's only (../origins.ts loadAdminOrigins). */
  readonly allowedOrigins: readonly string[];
  /** Default: the process pool (../db/pool.ts). `undefined` = no database. */
  readonly pool?: Pool | undefined;
  /** Default: a viem client on the configured RPC, built on first login. Tests inject one. */
  readonly signatureVerifier?: SignatureVerifier;
  /** Owner wallets, comma-separated. Default: ADMIN_WALLETS. */
  readonly adminWallets?: string;
  readonly now?: () => Date;
  /** Default: ../realtime/rooms.ts's live counts. */
  readonly liveRoomStats?: () => { rooms: number; players: number };
  /** Called with the ids a Plaza delete removed, so open screens drop them (index.ts emits plaza:hidden). */
  readonly onPlazaRemoved?: (messageIds: readonly string[]) => void;
  /** The on-chain catalog (api/http.ts's resolveSkill): skill meta is only saved for a registered token id. */
  readonly resolveSkill?: (skillId: number) => Promise<unknown>;
  /**
   * The Metrics page's chain scan. Default: the committed deployment on
   * RPC_URL (../chain/activity.ts), which reaches the RPC only when the page
   * is read. null leaves the on-chain section out.
   */
  readonly onchain?: ActivityScanner | null;
}

interface Session {
  readonly wallet: string;
  readonly role: AdminRole;
  readonly tokenHash: string;
}

/** Handles `/admin/*` and `/announcement`; the caller has already applied CORS. */
export type AdminHandler = (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>;

export function isAdminPath(pathname: string): boolean {
  return pathname === "/announcement" || pathname === "/admin" || pathname.startsWith("/admin/");
}

function sendJson(res: ServerResponse, status: number, body: unknown, cacheControl: string): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": cacheControl,
  });
  res.end(payload);
}

function fail(res: ServerResponse, status: number, error: string, code?: ErrorCode): void {
  sendJson(res, status, { ok: false, error, ...(code === undefined ? {} : { code }) }, "no-store");
}

/** 405 for a path that exists under other methods. */
function methodNotAllowed(res: ServerResponse, method: string, pathname: string, allowed: readonly string[]): void {
  res.setHeader("Allow", [...allowed, ...(allowed.includes("GET") ? ["HEAD"] : [])].join(", "));
  fail(res, 405, `Method ${method} is not allowed on ${pathname}`);
}

/** The request body as JSON, capped at `maxBytes`; `undefined` when empty. */
function readJsonBody(req: IncomingMessage, maxBytes: number = MAX_BODY_BYTES): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      // Keep draining past the cap so the 400 reaches the client.
      if (size <= maxBytes) chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > maxBytes) return reject(invalid(`Request body exceeds ${maxBytes} bytes`));
      if (chunks.length === 0) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(invalid("Invalid JSON body"));
      }
    });
    // The client hung up mid-body: nothing to answer and nothing to log.
    req.on("error", () => reject(invalid("Request body was not completed")));
  });
}

/** The catalog's answer for `skillId`; a chain outage is a 503, not a 500. */
async function resolveOrUnavailable(resolve: (skillId: number) => Promise<unknown>, skillId: number): Promise<unknown> {
  try {
    return await resolve(skillId);
  } catch (err) {
    if (err instanceof EngineError && err.code === "CHAIN_UNAVAILABLE") {
      throw new AdminHttpError(503, err.message, "CHAIN_UNAVAILABLE");
    }
    throw err;
  }
}

/** Sign-in challenges one client may request per minute. */
const NONCE_REQUESTS_PER_MINUTE = 20;
const RATE_WINDOW_MS = 60_000;

/**
 * The client's network: the last X-Forwarded-For hop is what our own proxy (Caddy) saw, and an
 * IPv6 address counts by its /64 (clientIp.ts), so rotating addresses inside one doesn't reset a limit.
 */
function clientAddress(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const last = (Array.isArray(forwarded) ? forwarded.join(",") : forwarded)?.split(",").at(-1)?.trim();
  return ipGroup(last || req.socket.remoteAddress || "unknown");
}

export function createAdminHandler(opts: AdminHandlerOptions): AdminHandler {
  const pool = "pool" in opts ? opts.pool : defaultPool;
  const clock = opts.now ?? (() => new Date());
  const onchain = "onchain" in opts ? (opts.onchain ?? null) : (createDefaultActivityScanner() ?? null);
  const store: AdminStore | undefined = pool ? createAdminStore(pool, clock, onchain) : undefined;
  const envOwners = parseAdminWallets(opts.adminWallets ?? process.env.ADMIN_WALLETS);
  /** Env owners have no row; their createdAt reads as the server start. */
  const envSince = clock();
  const liveStats = opts.liveRoomStats ?? defaultLiveRoomStats;
  let verifier = opts.signatureVerifier;
  const challenges = createAdminChallenges(() => (verifier ??= createChainClient(loadChainConfig())), {
    now: () => clock().getTime(),
  });
  /** Client address -> nonce requests in its current window. */
  const nonceWindows = new Map<string, { readonly start: number; count: number }>();

  async function roleOf(db: AdminStore, wallet: string): Promise<AdminRole | null> {
    return envOwners.has(wallet) ? "owner" : db.roleOf(wallet);
  }

  function limitNonceRequests(req: IncomingMessage): void {
    const at = clock().getTime();
    if (nonceWindows.size >= 10_000) {
      for (const [key, window] of nonceWindows) if (at - window.start >= RATE_WINDOW_MS) nonceWindows.delete(key);
    }
    const key = clientAddress(req);
    const window = nonceWindows.get(key);
    if (!window || at - window.start >= RATE_WINDOW_MS) {
      nonceWindows.set(key, { start: at, count: 1 });
      return;
    }
    if (++window.count > NONCE_REQUESTS_PER_MINUTE) {
      throw new AdminHttpError(429, "Too many sign-in requests - wait a minute", "RATE_LIMITED");
    }
  }

  async function authenticate(db: AdminStore, req: IncomingMessage): Promise<Session> {
    const token = BEARER_RE.exec(req.headers.authorization ?? "")?.[1];
    if (token === undefined) {
      throw new AdminHttpError(
        401,
        "A back office session is required (Authorization: Bearer <token>)",
        "UNAUTHORIZED",
      );
    }
    const tokenHash = hashSessionToken(token);
    const wallet = await db.findSessionWallet(tokenHash);
    // A removed admin loses the session with the role.
    const role = wallet === null ? null : await roleOf(db, wallet);
    if (wallet === null || role === null) {
      throw new AdminHttpError(401, "Session expired or unknown - sign in again", "UNAUTHORIZED");
    }
    return { wallet, role, tokenHash };
  }

  async function run(
    db: AdminStore,
    matched: MatchedRoute,
    session: Session | null,
    req: IncomingMessage,
    url: URL,
  ): Promise<unknown> {
    const { route, params } = matched;
    const query = (name: string): string | null => url.searchParams.get(name);
    const admin = session?.wallet ?? "";

    switch (route.name) {
      case "auth.nonce": {
        // The SIWE domain is the page the admin is on; only an allowlisted one may be named.
        const origin = req.headers.origin;
        if (!isAllowedOrigin(origin, opts.allowedOrigins)) {
          throw new AdminHttpError(403, "Back office sign-in needs an allowlisted Origin", "ORIGIN_NOT_ALLOWED");
        }
        limitNonceRequests(req);
        const address = requireWallet(requireObject(await readJsonBody(req)).address, "address");
        const staff = (await roleOf(db, address)) !== null;
        return { message: challenges.issue(address, origin, staff, clientAddress(req)) } satisfies AdminNonceResponse;
      }
      case "auth.login": {
        const { message, signature } = validateLogin(await readJsonBody(req));
        const wallet = await challenges.verify(message, signature);
        const role = await roleOf(db, wallet);
        if (role === null) throw new AdminHttpError(403, "This wallet has no back office access", "FORBIDDEN");
        const token = newSessionToken();
        const expiresAt = new Date(clock().getTime() + ADMIN_SESSION_TTL_MS);
        await db.createSession(wallet, role, hashSessionToken(token), expiresAt);
        return { token, wallet, role, expiresAt: expiresAt.toISOString() } satisfies AdminSessionResponse;
      }
      case "auth.logout":
        return db.endSession(admin, session!.tokenHash);
      case "me":
        return { wallet: admin, role: session!.role } satisfies AdminMeResponse;
      case "overview":
        return db.overview(liveStats());
      case "players.list":
        return db.listPlayers(validateQuery(query("q")), decodeTimeCursor(query("cursor")));
      case "players.get":
        return db.getPlayer(requireUuid(params[0]!, "player id"));
      case "players.ban": {
        const id = requireUuid(params[0]!, "player id");
        const row = await db.ban(admin, id, validateReason(requireObject(await readJsonBody(req)).reason));
        forgetBan(id);
        return row;
      }
      case "players.unban": {
        const id = requireUuid(params[0]!, "player id");
        const row = await db.unban(admin, id);
        forgetBan(id);
        return row;
      }
      case "players.points": {
        const id = requireUuid(params[0]!, "player id");
        const { delta, reason } = validatePointsAdjust(await readJsonBody(req));
        return db.adjustPoints(admin, id, delta, reason);
      }
      case "players.rename": {
        const id = requireUuid(params[0]!, "player id");
        const { nickname } = requireObject(await readJsonBody(req));
        return db.rename(admin, id, nickname === null ? null : validateNickname(nickname));
      }
      case "matches.list": {
        const account = query("account");
        return db.listMatches(
          account === null || account === "" ? null : requireUuid(account, "account"),
          decodeTimeCursor(query("cursor")),
        );
      }
      case "flags.list":
        return db.listFlags(validateFlagStatusFilter(query("status")), decodeSerialCursor(query("cursor")));
      case "flags.resolve": {
        const id = requireSerialId(params[0]!, "flag id");
        return db.resolveFlag(admin, id, validateFlagResolve(await readJsonBody(req)));
      }
      case "plaza.list":
        return db.listPlaza(decodeTimeCursor(query("cursor")));
      case "plaza.delete": {
        const { deleted, ids } = await db.deletePlaza(admin, requireUuid(params[0]!, "message id"));
        opts.onPlazaRemoved?.(ids);
        return { deleted };
      }
      case "plaza.unhide":
        return db.unhidePlaza(admin, requireUuid(params[0]!, "message id"));
      case "clubs.list":
        return db.listClubs();
      case "clubs.rename": {
        const id = requireUuid(params[0]!, "club id");
        const { name, tag } = validateClubRename(await readJsonBody(req));
        return db.renameClub(admin, id, name, tag);
      }
      case "clubs.delete":
        return db.deleteClub(admin, requireUuid(params[0]!, "club id"));
      case "seasons.list":
        return { seasons: await db.listSeasons() };
      case "seasons.create": {
        const { id, name } = validateSeasonCreate(await readJsonBody(req));
        return db.createSeason(admin, id, name);
      }
      case "seasons.close":
        return db.closeSeason(admin, requireSeasonId(params[0]!));
      case "audit.list":
        return db.listAudit(decodeSerialCursor(query("cursor")));
      case "admins.list":
        return { admins: await db.listAdmins(envOwners, envSince) };
      case "admins.add": {
        const { wallet, role } = validateAdminAdd(await readJsonBody(req));
        return db.addAdmin(admin, wallet, role, envOwners);
      }
      case "admins.remove":
        return db.removeAdmin(admin, requireWallet(params[0]!), envOwners);
      case "announcement.set": {
        const { textEn, textKo } = validateAnnouncement(await readJsonBody(req));
        return db.setAnnouncement(admin, textEn, textKo);
      }
      case "announcement.clear":
        return db.clearAnnouncement(admin);
      case "quests.list":
        return db.listQuests();
      case "quests.save": {
        const saved = await db.saveQuest(admin, validateQuestSave(await readJsonBody(req)));
        await reloadLiveOps(pool);
        return saved;
      }
      case "quests.delete": {
        await db.deleteQuest(admin, requireQuestId(params[0]!));
        await reloadLiveOps(pool);
        return null;
      }
      case "settings.get":
        return db.getSettings();
      case "referrals.list":
        return db.listReferrals();
      case "skills.meta.list":
        return db.listSkillMeta();
      case "skills.meta.save": {
        const skillId = requireSkillId(params[0]!);
        const input = validateSkillMeta(await readJsonBody(req));
        // Clearing is always allowed (a stray row for a gone id can be removed); a new override needs a real token.
        const clearing = Object.values(input).every((value) => value === null);
        if (!clearing && opts.resolveSkill && (await resolveOrUnavailable(opts.resolveSkill, skillId)) === undefined) {
          throw new AdminHttpError(404, `Skill ${skillId} is not in the on-chain catalog`, "NOT_FOUND");
        }
        const saved = await db.saveSkillMeta(admin, skillId, input);
        await reloadLiveOps(pool);
        return saved;
      }
      case "points.overview":
        return db.pointsOverview();
      case "metrics.get":
        return db.metrics(validateMetricsDays(query("days")));
      case "metrics.exclusions.list":
        return db.listExclusions();
      case "metrics.exclusions.add":
        return db.addExclusions(admin, validateExclusionAdd(await readJsonBody(req, MAX_IMPORT_BODY_BYTES)));
      case "metrics.exclusions.remove":
        return db.removeExclusion(admin, requireSerialId(params[0]!, "exclusion id"));
      case "settings.points": {
        const settings = await db.setPointsConfig(admin, validatePointsConfig(await readJsonBody(req)));
        await reloadLiveOps(pool);
        return settings;
      }
    }
  }

  return async (req, res, url) => {
    // HEAD is a GET whose body node:http leaves out.
    const method = req.method === "HEAD" ? "GET" : (req.method ?? "GET");
    const pathname = url.pathname;
    try {
      if (pathname === "/announcement") {
        if (method !== "GET") return methodNotAllowed(res, method, pathname, ["GET"]);
        const announcement = store ? await store.activeAnnouncement() : null;
        sendJson(
          res,
          200,
          { ok: true, data: { announcement } satisfies AnnouncementResponse },
          ANNOUNCEMENT_CACHE_CONTROL,
        );
        return;
      }
      if (!store) throw new AdminHttpError(503, "The back office needs Postgres", "INTERNAL");

      let matched: MatchedRoute | undefined;
      try {
        matched = matchRoute(method, pathname.slice("/admin".length));
      } catch {
        throw invalid("Malformed path");
      }
      if (!matched) {
        const allowed = allowedMethods(pathname.slice("/admin".length));
        if (allowed.length > 0) return methodNotAllowed(res, method, pathname, allowed);
        return fail(res, 404, `Not found: ${method} ${pathname}`);
      }

      let session: Session | null = null;
      const required = matched.route.role;
      if (required !== null) {
        session = await authenticate(store, req);
        if (!hasRole(session.role, required)) {
          throw new AdminHttpError(403, `This action needs the ${required} role`, "FORBIDDEN");
        }
      }
      sendJson(res, 200, { ok: true, data: await run(store, matched, session, req, url) }, "no-store");
    } catch (err) {
      if (err instanceof AdminHttpError) return fail(res, err.status, err.message, err.code);
      console.error("[admin] unhandled error:", err);
      fail(res, 500, "Internal server error", "INTERNAL");
    }
  };
}
