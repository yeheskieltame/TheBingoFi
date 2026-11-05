import { test } from "node:test";
import assert from "node:assert/strict";

import { loadAdminOrigins } from "./origins.ts";

const ALLOWED = [
  "https://app.thebingofi.xyz",
  "https://admin.thebingofi.xyz",
  "https://app-staging.thebingofi.xyz",
  "https://admin-staging.thebingofi.xyz",
];

test("admin origins: derived from ALLOWED_ORIGINS, the game app never qualifies", () => {
  assert.deepEqual(loadAdminOrigins(ALLOWED, { NODE_ENV: "production" }), [
    "https://admin.thebingofi.xyz",
    "https://admin-staging.thebingofi.xyz",
  ]);
  assert.deepEqual(loadAdminOrigins(["https://app.thebingofi.xyz"], { NODE_ENV: "production" }), []);
});

test("admin origins: ADMIN_ORIGINS overrides, canonicalized", () => {
  const env = { NODE_ENV: "production", ADMIN_ORIGINS: " https://ops.example.com/ " };
  assert.deepEqual(loadAdminOrigins(ALLOWED, env), ["https://ops.example.com"]);
});

test("admin origins: outside production the local back office is included", () => {
  assert.deepEqual(loadAdminOrigins(["http://localhost:3000"], {}), ["http://localhost:3003"]);
  assert.deepEqual(loadAdminOrigins(["http://localhost:3003"], {}), ["http://localhost:3003"]);
});
