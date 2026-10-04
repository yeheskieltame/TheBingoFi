/**
 * Browser origins allowed to talk to this server (Socket.IO handshake, the
 * HTTP API's CORS, and the SIWE domain). `ALLOWED_ORIGINS` is
 * comma-separated; unset outside production it falls back to the local web
 * app, unset in production it allows no browser origin at all.
 */

const DEV_ORIGIN = "http://localhost:3000";

export function loadAllowedOrigins(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  // `new URL(...).origin` canonicalizes (trailing slash, case, default port) and throws on garbage at boot.
  const listed = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => new URL(entry).origin);
  if (listed.length > 0) return listed;
  return env.NODE_ENV === "production" ? [] : [DEV_ORIGIN];
}

export function isAllowedOrigin(origin: string | undefined, allowed: readonly string[]): origin is string {
  return origin !== undefined && allowed.includes(origin);
}
