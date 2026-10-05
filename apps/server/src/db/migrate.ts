/**
 * Versioned migrations: `migrations/NNN_name.sql`, applied once each in
 * filename order and recorded in `schema_migrations`. Runs at boot (see
 * ../index.ts) before the server listens. An advisory lock keeps two booting
 * containers from migrating at once; each file runs in its own transaction,
 * so a failure leaves neither a partial schema nor a version row.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";

const DEFAULT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");
const FILE_NAME = /^(\d{3})_[a-z0-9_]+\.sql$/;
const LOCK_KEY = 0x6b16f0; // arbitrary, constant: TheBingoFi's migration lock

export interface Migration {
  readonly version: string;
  readonly file: string;
}

/** The `.sql` files not yet in `applied`, sorted by version. Throws on a misnamed or duplicate-version file. */
export function pendingMigrations(files: readonly string[], applied: ReadonlySet<string>): Migration[] {
  const all = files
    .filter((file) => file.endsWith(".sql"))
    .map((file) => {
      const version = FILE_NAME.exec(file)?.[1];
      if (!version) throw new Error(`migration file "${file}" must be named NNN_name.sql`);
      return { version, file };
    })
    .sort((a, b) => a.version.localeCompare(b.version));
  for (let i = 1; i < all.length; i++) {
    if (all[i]!.version === all[i - 1]!.version) throw new Error(`duplicate migration version ${all[i]!.version}`);
  }
  return all.filter((m) => !applied.has(m.version));
}

/** No-op when `pool` is undefined (in-memory mode - see pool.ts). */
export async function migrate(pool: Pool | undefined, dir: string = DEFAULT_DIR): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const { rows } = await client.query<{ version: string }>("SELECT version FROM schema_migrations");
    for (const m of pendingMigrations(readdirSync(dir), new Set(rows.map((r) => r.version)))) {
      await client.query("BEGIN");
      try {
        await client.query(readFileSync(path.join(dir, m.file), "utf8"));
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [m.version]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`migration ${m.file} failed`, { cause: err });
      }
      console.log(`migration ${m.file} applied`);
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    client.release();
  }
}
