import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pendingMigrations } from "./migrate.ts";
import { shouldUseSsl } from "./pool.ts";

test("pendingMigrations sorts by version and skips applied ones", () => {
  const files = ["003_c.sql", "001_a.sql", "002_b.sql", ".DS_Store"];
  assert.deepEqual(pendingMigrations(files, new Set(["001"])), [
    { version: "002", file: "002_b.sql" },
    { version: "003", file: "003_c.sql" },
  ]);
});

test("pendingMigrations rejects a misnamed file and a duplicate version", () => {
  assert.throws(() => pendingMigrations(["1_a.sql"], new Set()), /NNN_name\.sql/);
  assert.throws(() => pendingMigrations(["001_A.sql"], new Set()), /NNN_name\.sql/);
  assert.throws(() => pendingMigrations(["001_a.sql", "001_b.sql"], new Set()), /duplicate migration version 001/);
});

test("every committed migration file is well-named", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");
  const files = readdirSync(dir);
  assert.ok(files.includes("001_baseline.sql"));
  assert.equal(pendingMigrations(files, new Set()).length, files.length);
});

test("shouldUseSsl: plain for localhost and Compose service names, TLS for public hosts", () => {
  assert.equal(shouldUseSsl("postgres://u:p@localhost:5432/db"), false);
  assert.equal(shouldUseSsl("postgres://u:p@127.0.0.1:5432/db"), false);
  assert.equal(shouldUseSsl("postgres://u:p@postgres:5432/db"), false);
  assert.equal(shouldUseSsl("postgres://u:p@db.example.com:5432/db"), true);
  assert.equal(shouldUseSsl("not a url"), false);
});
