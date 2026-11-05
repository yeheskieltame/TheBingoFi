/**
 * The back office route table: method, path, and the minimum role. Reads
 * need any role; player, flag, plaza, club, announcement, quest and metrics
 * exclusion writes need admin; admins, seasons and BP settings writes need
 * owner. Nonce and login are public.
 */
import type { AdminRole } from "@thebingofi/protocol";

export type AdminRouteName =
  | "auth.nonce"
  | "auth.login"
  | "auth.logout"
  | "me"
  | "overview"
  | "players.list"
  | "players.get"
  | "players.ban"
  | "players.unban"
  | "players.points"
  | "players.rename"
  | "matches.list"
  | "flags.list"
  | "flags.resolve"
  | "plaza.list"
  | "plaza.delete"
  | "plaza.unhide"
  | "clubs.list"
  | "clubs.rename"
  | "clubs.delete"
  | "seasons.list"
  | "seasons.create"
  | "seasons.close"
  | "audit.list"
  | "admins.list"
  | "admins.add"
  | "admins.remove"
  | "announcement.set"
  | "announcement.clear"
  | "quests.list"
  | "quests.save"
  | "quests.delete"
  | "settings.get"
  | "settings.points"
  | "referrals.list"
  | "skills.meta.list"
  | "skills.meta.save"
  | "points.overview"
  | "metrics.get"
  | "metrics.exclusions.list"
  | "metrics.exclusions.add"
  | "metrics.exclusions.remove";

export interface AdminRoute {
  readonly name: AdminRouteName;
  readonly method: "GET" | "POST" | "DELETE";
  /** Matched against the path after "/admin"; capture groups become params. */
  readonly pattern: RegExp;
  /** null: no session needed. */
  readonly role: AdminRole | null;
}

const SEGMENT = "([^/]+)";

export const ADMIN_ROUTES: readonly AdminRoute[] = [
  { name: "auth.nonce", method: "POST", pattern: /^\/auth\/nonce$/, role: null },
  { name: "auth.login", method: "POST", pattern: /^\/auth\/login$/, role: null },
  { name: "auth.logout", method: "POST", pattern: /^\/auth\/logout$/, role: "viewer" },
  { name: "me", method: "GET", pattern: /^\/me$/, role: "viewer" },
  { name: "overview", method: "GET", pattern: /^\/overview$/, role: "viewer" },
  { name: "players.list", method: "GET", pattern: /^\/players$/, role: "viewer" },
  { name: "players.get", method: "GET", pattern: new RegExp(`^/players/${SEGMENT}$`), role: "viewer" },
  { name: "players.ban", method: "POST", pattern: new RegExp(`^/players/${SEGMENT}/ban$`), role: "admin" },
  { name: "players.unban", method: "POST", pattern: new RegExp(`^/players/${SEGMENT}/unban$`), role: "admin" },
  { name: "players.points", method: "POST", pattern: new RegExp(`^/players/${SEGMENT}/points$`), role: "admin" },
  { name: "players.rename", method: "POST", pattern: new RegExp(`^/players/${SEGMENT}/rename$`), role: "admin" },
  { name: "matches.list", method: "GET", pattern: /^\/matches$/, role: "viewer" },
  { name: "flags.list", method: "GET", pattern: /^\/flags$/, role: "viewer" },
  { name: "flags.resolve", method: "POST", pattern: new RegExp(`^/flags/${SEGMENT}$`), role: "admin" },
  { name: "plaza.list", method: "GET", pattern: /^\/plaza$/, role: "viewer" },
  { name: "plaza.delete", method: "DELETE", pattern: new RegExp(`^/plaza/${SEGMENT}$`), role: "admin" },
  { name: "plaza.unhide", method: "POST", pattern: new RegExp(`^/plaza/${SEGMENT}/unhide$`), role: "admin" },
  { name: "clubs.list", method: "GET", pattern: /^\/clubs$/, role: "viewer" },
  { name: "clubs.rename", method: "POST", pattern: new RegExp(`^/clubs/${SEGMENT}/rename$`), role: "admin" },
  { name: "clubs.delete", method: "DELETE", pattern: new RegExp(`^/clubs/${SEGMENT}$`), role: "admin" },
  { name: "seasons.list", method: "GET", pattern: /^\/seasons$/, role: "viewer" },
  { name: "seasons.create", method: "POST", pattern: /^\/seasons$/, role: "owner" },
  { name: "seasons.close", method: "POST", pattern: new RegExp(`^/seasons/${SEGMENT}/close$`), role: "owner" },
  { name: "audit.list", method: "GET", pattern: /^\/audit$/, role: "viewer" },
  { name: "admins.list", method: "GET", pattern: /^\/admins$/, role: "viewer" },
  { name: "admins.add", method: "POST", pattern: /^\/admins$/, role: "owner" },
  { name: "admins.remove", method: "DELETE", pattern: new RegExp(`^/admins/${SEGMENT}$`), role: "owner" },
  { name: "announcement.set", method: "POST", pattern: /^\/announcement$/, role: "admin" },
  { name: "announcement.clear", method: "DELETE", pattern: /^\/announcement$/, role: "admin" },
  { name: "quests.list", method: "GET", pattern: /^\/quests$/, role: "viewer" },
  { name: "quests.save", method: "POST", pattern: /^\/quests$/, role: "admin" },
  { name: "quests.delete", method: "DELETE", pattern: new RegExp(`^/quests/${SEGMENT}$`), role: "admin" },
  { name: "settings.get", method: "GET", pattern: /^\/settings$/, role: "viewer" },
  { name: "settings.points", method: "POST", pattern: /^\/settings\/points$/, role: "owner" },
  { name: "referrals.list", method: "GET", pattern: /^\/referrals$/, role: "viewer" },
  { name: "skills.meta.list", method: "GET", pattern: /^\/skills\/meta$/, role: "viewer" },
  { name: "skills.meta.save", method: "POST", pattern: new RegExp(`^/skills/${SEGMENT}/meta$`), role: "admin" },
  { name: "points.overview", method: "GET", pattern: /^\/points$/, role: "viewer" },
  { name: "metrics.get", method: "GET", pattern: /^\/metrics$/, role: "viewer" },
  { name: "metrics.exclusions.list", method: "GET", pattern: /^\/metrics\/exclusions$/, role: "viewer" },
  { name: "metrics.exclusions.add", method: "POST", pattern: /^\/metrics\/exclusions$/, role: "admin" },
  {
    name: "metrics.exclusions.remove",
    method: "DELETE",
    pattern: new RegExp(`^/metrics/exclusions/${SEGMENT}$`),
    role: "admin",
  },
];

export interface MatchedRoute {
  readonly route: AdminRoute;
  /** Percent-decoded path params, in pattern order. */
  readonly params: readonly string[];
}

/**
 * Resolves `method` + `subpath` (the path after "/admin"). Undefined when
 * nothing matches; a path that exists under another method is still undefined.
 * Throws URIError on malformed percent-encoding.
 */
export function matchRoute(method: string, subpath: string): MatchedRoute | undefined {
  for (const route of ADMIN_ROUTES) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(subpath);
    if (match) return { route, params: match.slice(1).map((param) => decodeURIComponent(param)) };
  }
  return undefined;
}

/** The methods `subpath` answers to; empty for a path no route has. */
export function allowedMethods(subpath: string): string[] {
  return [...new Set(ADMIN_ROUTES.filter((route) => route.pattern.test(subpath)).map((route) => route.method))];
}
