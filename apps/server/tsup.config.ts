import { defineConfig } from "tsup";

/**
 * Production bundle. Workspace packages are inlined (they ship TypeScript
 * source, which Node refuses to type-strip under node_modules); third-party
 * dependencies stay external and are installed normally.
 *
 * `onSuccess` copies db/schema.sql next to the bundle: migrate.ts resolves it
 * relative to `import.meta.url`, which is `dist/` once bundled, so without the
 * copy a production boot with DATABASE_URL set (Railway injects one) would
 * crash on ENOENT before the server listens.
 */
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [/^@thebingofi\//],
  onSuccess: "cp src/db/schema.sql dist/schema.sql",
});
