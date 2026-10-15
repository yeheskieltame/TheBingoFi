/**
 * Postgres connection pool - lazy, one `pg.Pool` per process, built once at
 * module load from `DATABASE_URL`. Every store that can persist
 * (identity/identity.ts, api/questStore.ts, api/dailyLeaderboard.ts,
 * plaza/plaza.ts) imports `pool` and picks its Postgres-backed
 * implementation when it's defined, falling back to an in-memory one
 * otherwise - see each store's `create*Store()` factory for the actual
 * selection.
 *
 * No ORM (CLAUDE.md-adjacent call for this task: 4 tables, hand-written SQL
 * via `pg` is enough - see migrate.ts). No framework migration
 * tool either, same reasoning.
 */
import { Pool } from "pg";

/**
 * No TLS for localhost or a dotless hostname (a Compose service such as
 * `postgres`, private to the Docker network). Anything else is a public
 * endpoint: TLS without CA verification, since managed Postgres certs are often
 * outside Node's default trust store.
 */
export function shouldUseSsl(databaseUrl: string): boolean {
  try {
    const { hostname } = new URL(databaseUrl);
    return hostname !== "localhost" && hostname !== "127.0.0.1" && hostname.includes(".");
  } catch {
    return false;
  }
}

const databaseUrl = process.env.DATABASE_URL;

/**
 * `undefined` when `DATABASE_URL` is unset/empty - the one switch every
 * store checks to decide in-memory vs Postgres. Never throws on a bad URL at
 * import time; `pg.Pool` only actually connects lazily, on first query.
 */
export const pool: Pool | undefined =
  databaseUrl && databaseUrl.length > 0
    ? new Pool({
        connectionString: databaseUrl,
        // pg's default of 10 was the first bottleneck at ~300 players in the load playtest (CPU <25%).
        max: Number(process.env.PG_POOL_MAX) || 20,
        ssl: shouldUseSsl(databaseUrl) ? { rejectUnauthorized: false } : undefined,
      })
    : undefined;

// An idle client dropped by Postgres (restart, failover) emits 'error' on the
// pool; unhandled, that crashes the process. The pool reconnects on the next query.
pool?.on("error", (err) => console.error("[db] idle client error:", err.message));
