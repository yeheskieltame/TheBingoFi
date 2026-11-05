/**
 * Browser origins allowed to talk to this server (Socket.IO handshake, the
 * HTTP API's CORS, and the SIWE domain). `ALLOWED_ORIGINS` is
 * comma-separated; unset outside production it falls back to the local web
 * app, unset in production it allows no browser origin at all.
 * `ADMIN_ORIGINS` narrows which origins may be the back office's sign-in domain.
 */

const DEV_ORIGIN = "http://localhost:3000";
const DEV_ADMIN_ORIGIN = "http://localhost:3003";
/** admin.thebingofi.xyz, admin-staging.thebingofi.xyz, ... */
const ADMIN_HOST_RE = /^admin(-[a-z0-9-]+)?\./;

function parseOrigins(raw: string | undefined): string[] {
  // `new URL(...).origin` canonicalizes (trailing slash, case, default port) and throws on garbage at boot.
  return (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => new URL(entry).origin);
}

export function loadAllowedOrigins(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const listed = parseOrigins(env.ALLOWED_ORIGINS);
  if (listed.length > 0) return listed;
  return env.NODE_ENV === "production" ? [] : [DEV_ORIGIN];
}

/**
 * Origins the back office may name as its sign-in (SIWE) domain, so a page on
 * the game app can't collect a staff signature that opens the back office.
 * `ADMIN_ORIGINS` (comma-separated) when set; otherwise the `allowed` origins
 * on an admin host (admin.*, admin-*.*), plus the local back office outside
 * production. Each must also be in ALLOWED_ORIGINS for CORS.
 */
export function loadAdminOrigins(allowed: readonly string[], env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const listed = parseOrigins(env.ADMIN_ORIGINS);
  if (listed.length > 0) return listed;
  const admin = allowed.filter((origin) => ADMIN_HOST_RE.test(new URL(origin).hostname));
  return env.NODE_ENV === "production" || admin.includes(DEV_ADMIN_ORIGIN) ? admin : [...admin, DEV_ADMIN_ORIGIN];
}

export function isAllowedOrigin(origin: string | undefined, allowed: readonly string[]): origin is string {
  return origin !== undefined && allowed.includes(origin);
}
