/**
 * The back office mount without a database: /admin answers 503, the public
 * announcement is null, CORS lets the admin origin preflight DELETE with
 * Authorization. The Postgres paths are in admin.db.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { createHttpHandler } from "../api/http.ts";
import { createLeaderboardStore } from "../api/dailyLeaderboard.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { isAdminPath } from "./handler.ts";

const ADMIN_ORIGIN = "https://admin.thebingofi.xyz";

async function withServer(body: (baseUrl: string) => Promise<void>): Promise<void> {
  const server = createServer(
    createHttpHandler({
      identityStore: createIdentityStore(undefined),
      leaderboardStore: createLeaderboardStore(undefined),
      dailySalt: "admin-test-salt",
      allowedOrigins: ["https://app.thebingofi.xyz", ADMIN_ORIGIN],
      admin: { pool: undefined },
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    await body(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("isAdminPath covers /admin/* and /announcement only", () => {
  assert.equal(isAdminPath("/admin"), true);
  assert.equal(isAdminPath("/admin/players"), true);
  assert.equal(isAdminPath("/announcement"), true);
  assert.equal(isAdminPath("/administrator"), false);
  assert.equal(isAdminPath("/announcements"), false);
});

test("without Postgres every /admin route is 503 INTERNAL, auth routes included", async () => {
  await withServer(async (baseUrl) => {
    for (const [method, path] of [
      ["GET", "/admin/overview"],
      ["GET", "/admin/metrics"],
      ["POST", "/admin/auth/nonce"],
      ["DELETE", "/admin/announcement"],
      ["GET", "/admin/nope"],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, { method, headers: { origin: ADMIN_ORIGIN } });
      assert.equal(res.status, 503, `${method} ${path}`);
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.deepEqual(await res.json(), { ok: false, error: "The back office needs Postgres", code: "INTERNAL" });
    }
  });
});

test("without Postgres GET /announcement is null and cacheable for a minute", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/announcement`, { headers: { origin: "https://app.thebingofi.xyz" } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=60");
    assert.equal(res.headers.get("access-control-allow-origin"), "https://app.thebingofi.xyz");
    assert.deepEqual(await res.json(), { ok: true, data: { announcement: null } });

    const head = await fetch(`${baseUrl}/announcement`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");

    const post = await fetch(`${baseUrl}/announcement`, { method: "POST" });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET, HEAD");
  });
});

test("the admin origin's preflight allows GET, POST, DELETE with Authorization; others stay refused", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/admin/plaza/x`, {
      method: "OPTIONS",
      headers: {
        origin: ADMIN_ORIGIN,
        "access-control-request-method": "DELETE",
        "access-control-request-headers": "authorization",
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), ADMIN_ORIGIN);
    const methods = (res.headers.get("access-control-allow-methods") ?? "").split(/,\s*/);
    for (const method of ["GET", "POST", "DELETE"]) assert.ok(methods.includes(method), method);
    assert.match(res.headers.get("access-control-allow-headers") ?? "", /Authorization/);

    const evil = await fetch(`${baseUrl}/admin/overview`, { headers: { origin: "https://evil.example" } });
    assert.equal(evil.status, 403);
  });
});
