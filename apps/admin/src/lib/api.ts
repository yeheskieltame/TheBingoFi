/**
 * Typed client for the back office HTTP API (packages/protocol/src/admin.ts).
 * Every call resolves to the envelope's `data` or throws an AdminApiError
 * carrying the stable `code`; `error` text is a developer diagnostic only.
 */

import type {
  AdminAdminAddRequest,
  AdminAdminListResponse,
  AdminAnnouncementRequest,
  AdminAuditListResponse,
  AdminClubListResponse,
  AdminClubRenameRequest,
  AdminExclusionAddRequest,
  AdminExclusionAddResponse,
  AdminExclusionListResponse,
  AdminFlagListResponse,
  AdminFlagResolveRequest,
  AdminFlagStatus,
  AdminMatchListResponse,
  AdminMeResponse,
  AdminMetricsDays,
  AdminMetricsResponse,
  AdminNonceResponse,
  AdminOverviewResponse,
  AdminPlayerDetailResponse,
  AdminPlayerListResponse,
  AdminPlazaListResponse,
  AdminPointsAdjustRequest,
  AdminPointsSettingsRequest,
  AdminQuestListResponse,
  AdminQuestSaveRequest,
  AdminPointsOverviewResponse,
  AdminSkillMetaListResponse,
  AdminSkillMetaSaveRequest,
  AdminReferralsResponse,
  AdminSettingsResponse,
  AdminSeasonCreateRequest,
  AdminSeasonListResponse,
  AdminSessionResponse,
  AnnouncementResponse,
  ErrorCode,
} from "@thebingofi/protocol";

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

/** A failed call. `status` is the HTTP status, or 0 when the server was never reached. */
export class AdminApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status: number) {
    super(message);
    this.name = "AdminApiError";
    this.code = code;
    this.status = status;
  }
}

/** Fallback code when a failing response carries none. */
export function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "INVALID_PAYLOAD";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 429:
      return "RATE_LIMITED";
    default:
      return "INTERNAL";
  }
}

/** Retry only what might succeed on a second try: network failures and 5xx. */
export function isRetryable(err: unknown): boolean {
  if (!(err instanceof AdminApiError)) return false;
  return err.status === 0 || err.status >= 500;
}

/** Appends the non-empty params as a query string. */
export function withQuery(path: string, params: Readonly<Record<string, string | null | undefined>>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") qs.set(key, value);
  }
  const s = qs.toString();
  return s === "" ? path : `${path}?${s}`;
}

type Envelope = { ok: true; data: unknown } | { ok: false; error?: unknown; code?: ErrorCode };

function isEnvelope(body: unknown): body is Envelope {
  return typeof body === "object" && body !== null && typeof (body as { ok?: unknown }).ok === "boolean";
}

export interface AdminApiOptions {
  readonly baseUrl: string;
  /** Current bearer token, read per call. */
  readonly getToken: () => string | null;
  /** Called when an authenticated call comes back 401. */
  readonly onUnauthorized?: () => void;
  readonly fetch?: typeof fetch;
}

interface RequestOptions {
  readonly body?: unknown;
  /** Send the bearer token (default true). Auth and public routes pass false. */
  readonly auth?: boolean;
}

export interface PageQuery {
  readonly cursor?: string | null;
}

const seg = encodeURIComponent;

export function createAdminApi(options: AdminApiOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function request<T>(method: string, path: string, { body, auth = true }: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth) {
      const token = options.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const fail = (code: ErrorCode, message: string, status: number): never => {
      if (auth && (status === 401 || code === "UNAUTHORIZED")) options.onUnauthorized?.();
      throw new AdminApiError(code, message, status);
    };

    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new AdminApiError("INTERNAL", err instanceof Error ? err.message : "Network error", 0);
    }

    let text = "";
    try {
      text = await res.text();
    } catch {
      // Treated as an empty body below.
    }
    let parsed: unknown;
    try {
      parsed = text === "" ? undefined : JSON.parse(text);
    } catch {
      parsed = undefined;
    }

    if (isEnvelope(parsed)) {
      if (parsed.ok) return parsed.data as T;
      const message = typeof parsed.error === "string" ? parsed.error : `HTTP ${res.status}`;
      return fail(parsed.code ?? codeForStatus(res.status), message, res.status);
    }
    if (res.ok && text === "") return undefined as T;
    return fail(
      res.ok ? "INTERNAL" : codeForStatus(res.status),
      `Unexpected response (HTTP ${res.status})`,
      res.status,
    );
  }

  const get = <T>(path: string) => request<T>("GET", path);
  const post = (path: string, body?: unknown) => request<unknown>("POST", path, { body: body ?? {} });
  const del = (path: string) => request<unknown>("DELETE", path);

  return {
    // -- auth (no bearer) --
    nonce: (address: string) =>
      request<AdminNonceResponse>("POST", "/admin/auth/nonce", { body: { address }, auth: false }),
    login: (message: string, signature: string) =>
      request<AdminSessionResponse>("POST", "/admin/auth/login", { body: { message, signature }, auth: false }),
    /** Ends this session on the server, so a copied token stops working too. */
    logout: () => post("/admin/auth/logout"),
    me: () => get<AdminMeResponse>("/admin/me"),

    // -- reads --
    overview: () => get<AdminOverviewResponse>("/admin/overview"),
    players: (q: { readonly q?: string } & PageQuery = {}) =>
      get<AdminPlayerListResponse>(withQuery("/admin/players", { q: q.q?.trim(), cursor: q.cursor })),
    player: (id: string) => get<AdminPlayerDetailResponse>(`/admin/players/${seg(id)}`),
    matches: (q: { readonly account?: string } & PageQuery = {}) =>
      get<AdminMatchListResponse>(withQuery("/admin/matches", { account: q.account?.trim(), cursor: q.cursor })),
    flags: (q: { readonly status?: AdminFlagStatus } & PageQuery = {}) =>
      get<AdminFlagListResponse>(withQuery("/admin/flags", { status: q.status, cursor: q.cursor })),
    plaza: (q: PageQuery = {}) => get<AdminPlazaListResponse>(withQuery("/admin/plaza", { cursor: q.cursor })),
    clubs: () => get<AdminClubListResponse>("/admin/clubs"),
    seasons: () => get<AdminSeasonListResponse>("/admin/seasons"),
    audit: (q: PageQuery = {}) => get<AdminAuditListResponse>(withQuery("/admin/audit", { cursor: q.cursor })),
    admins: () => get<AdminAdminListResponse>("/admin/admins"),
    quests: () => get<AdminQuestListResponse>("/admin/quests"),
    settings: () => get<AdminSettingsResponse>("/admin/settings"),
    referrals: () => get<AdminReferralsResponse>("/admin/referrals"),
    skillMeta: () => get<AdminSkillMetaListResponse>("/admin/skills/meta"),
    pointsOverview: () => get<AdminPointsOverviewResponse>("/admin/points"),
    metrics: (days: AdminMetricsDays) => get<AdminMetricsResponse>(`/admin/metrics?days=${days}`),
    exclusions: () => get<AdminExclusionListResponse>("/admin/metrics/exclusions"),
    /** The public game route: no bearer, so a 401 here never signs the operator out. */
    announcement: () => request<AnnouncementResponse>("GET", "/announcement", { auth: false }),

    // -- writes (admin) --
    banPlayer: (id: string, reason: string) => post(`/admin/players/${seg(id)}/ban`, { reason }),
    /** Not in the contract yet: DELETE mirrors the announcement's POST/DELETE pair. */
    unbanPlayer: (id: string) => post(`/admin/players/${seg(id)}/unban`),
    adjustPoints: (id: string, body: AdminPointsAdjustRequest) => post(`/admin/players/${seg(id)}/points`, body),
    /** `null` unpins a back office name: the player's own name takes over from their next match. */
    renamePlayer: (id: string, nickname: string | null) => post(`/admin/players/${seg(id)}/rename`, { nickname }),
    resolveFlag: (id: string, status: AdminFlagResolveRequest["status"]) =>
      post(`/admin/flags/${seg(id)}`, { status } satisfies AdminFlagResolveRequest),
    deletePlazaMessage: (id: string) => del(`/admin/plaza/${seg(id)}`),
    unhidePlazaMessage: (id: string) => post(`/admin/plaza/${seg(id)}/unhide`),
    renameClub: (id: string, body: AdminClubRenameRequest) => post(`/admin/clubs/${seg(id)}/rename`, body),
    deleteClub: (id: string) => del(`/admin/clubs/${seg(id)}`),
    setAnnouncement: (body: AdminAnnouncementRequest) => post("/admin/announcement", body),
    clearAnnouncement: () => del("/admin/announcement"),
    saveQuest: (body: AdminQuestSaveRequest) => post("/admin/quests", body),
    deleteQuest: (id: string) => del(`/admin/quests/${seg(id)}`),
    saveSkillMeta: (skillId: number, body: AdminSkillMetaSaveRequest) => post(`/admin/skills/${skillId}/meta`, body),
    addExclusions: (body: AdminExclusionAddRequest) =>
      request<AdminExclusionAddResponse>("POST", "/admin/metrics/exclusions", { body }),
    removeExclusion: (id: string) => del(`/admin/metrics/exclusions/${seg(id)}`),

    // -- writes (owner) --
    createSeason: (body: AdminSeasonCreateRequest) => post("/admin/seasons", body),
    addAdmin: (body: AdminAdminAddRequest) => post("/admin/admins", body),
    removeAdmin: (wallet: string) => del(`/admin/admins/${seg(wallet)}`),
    setPointsSettings: (body: AdminPointsSettingsRequest) => post("/admin/settings/points", body),
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
