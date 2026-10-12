/**
 * The back office HTTP API (contract: @thebingofi/protocol admin.ts) plus the
 * public GET /announcement. Mounted by ../api/http.ts after CORS; answers with
 * the same `{ ok, data }` / `{ ok, error, code }` envelope. Postgres only:
 * without DATABASE_URL every /admin route is 503 and the announcement is null.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import type {
  AdminMeResponse,
  AdminNonceResponse,
  AdminRole,
  AdminSessionResponse,
  AnnouncementResponse,
  ErrorCode,
} from "@thebingofi/protocol";

import { createChainClient, loadChainConfig } from "../chain/config.ts";
import { pool as defaultPool } from "../db/pool.ts";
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
import { matchRoute, type MatchedRoute } from "./routes.ts";
import { createAdminStore, type AdminStore } from "./store.ts";
import {
  AdminHttpError,
  decodeSerialCursor,
  decodeTimeCursor,
  invalid,
  requireObject,
  requireSeasonId,
  requireSerialId,
  requireUuid,
  requireWallet,
  validateAdminAdd,
  validateAnnouncement,
  validatePointsConfig,
  validateQuestSave,
  validateSkillMeta,
  requireSkillId,
  validateFlagResolve,
  validateFlagStatusFilter,
  validateLogin,
  validateNickname,
  validatePointsAdjust,
  validateQuery,
  validateReason,
  validateSeasonCreate,
} from "./validate.ts";

const MAX_BODY_BYTES = 10 * 1024;
const BEARER_RE = /^Bearer\s+(\S+)$/i;
const ANNOUNCEMENT_CACHE_CONTROL = "public, max-age=60";

export interface AdminHandlerOptions {
  /** Browser origins a sign-in message may name (the SIWE domain). */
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
}

interface Session {
  readonly wallet: string;
  readonly role: AdminRole;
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

/** The request body as JSON, capped at MAX_BODY_BYTES; `undefined` when empty. */
function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      // Keep draining past the cap so the 400 reaches the client.
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > MAX_BODY_BYTES) return reject(invalid(`Request body exceeds ${MAX_BODY_BYTES} bytes`));
      if (chunks.length === 0) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(invalid("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

export function createAdminHandler(opts: AdminHandlerOptions): AdminHandler {
  const pool = "pool" in opts ? opts.pool : defaultPool;
  const clock = opts.now ?? (() => new Date());
  const store: AdminStore | undefined = pool ? createAdminStore(pool, clock) : undefined;
  const envOwners = parseAdminWallets(opts.adminWallets ?? process.env.ADMIN_WALLETS);
  /** Env owners have no row; their createdAt reads as the server start. */
  const envSince = clock();
  const liveStats = opts.liveRoomStats ?? defaultLiveRoomStats;
  let verifier = opts.signatureVerifier;
  const challenges = createAdminChallenges(() => (verifier ??= createChainClient(loadChainConfig())), {
    now: () => clock().getTime(),
  });

  async function roleOf(db: AdminStore, wallet: string): Promise<AdminRole | null> {
    return envOwners.has(wallet) ? "owner" : db.roleOf(wallet);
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
    const wallet = await db.findSessionWallet(hashSessionToken(token));
    // A removed admin loses the session with the role.
    const role = wallet === null ? null : await roleOf(db, wallet);
    if (wallet === null || role === null) {
      throw new AdminHttpError(401, "Session expired or unknown - sign in again", "UNAUTHORIZED");
    }
    return { wallet, role };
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
        const address = requireWallet(requireObject(await readJsonBody(req)).address, "address");
        return { message: challenges.issue(address, origin) } satisfies AdminNonceResponse;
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
        return db.ban(admin, id, validateReason(requireObject(await readJsonBody(req)).reason));
      }
      case "players.unban":
        return db.unban(admin, requireUuid(params[0]!, "player id"));
      case "players.points": {
        const id = requireUuid(params[0]!, "player id");
        const { delta, reason } = validatePointsAdjust(await readJsonBody(req));
        return db.adjustPoints(admin, id, delta, reason);
      }
      case "players.rename": {
        const id = requireUuid(params[0]!, "player id");
        return db.rename(admin, id, validateNickname(requireObject(await readJsonBody(req)).nickname));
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
      case "plaza.delete":
        return db.deletePlaza(admin, requireUuid(params[0]!, "message id"));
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
      case "settings.get":
        return db.getSettings();
      case "referrals.list":
        return db.listReferrals();
      case "skills.meta.list":
        return db.listSkillMeta();
      case "skills.meta.save": {
        const saved = await db.saveSkillMeta(
          admin,
          requireSkillId(params[0]!),
          validateSkillMeta(await readJsonBody(req)),
        );
        await reloadLiveOps(pool);
        return saved;
      }
      case "points.overview":
        return db.pointsOverview();
      case "settings.points": {
        const settings = await db.setPointsConfig(admin, validatePointsConfig(await readJsonBody(req)));
        await reloadLiveOps(pool);
        return settings;
      }
    }
  }

  return async (req, res, url) => {
    const method = req.method ?? "GET";
    const pathname = url.pathname;
    try {
      if (pathname === "/announcement") {
        if (method !== "GET") return fail(res, 404, `Not found: ${method} ${pathname}`);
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
      if (!matched) return fail(res, 404, `Not found: ${method} ${pathname}`);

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
