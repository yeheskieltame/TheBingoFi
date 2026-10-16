import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AdminApiError, codeForStatus, createAdminApi, isRetryable, withQuery } from "./api.ts";

interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

/** An api whose fetch answers with `respond` and records every call. */
function setup(respond: () => Response | Promise<Response>, token: string | null = "tok") {
  const calls: Call[] = [];
  let unauthorized = 0;
  const api = createAdminApi({
    baseUrl: "http://api.test/",
    getToken: () => token,
    onUnauthorized: () => {
      unauthorized += 1;
    },
    fetch: async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      });
      return respond();
    },
  });
  return { api, calls, unauthorizedCount: () => unauthorized };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function rejection(promise: Promise<unknown>): Promise<AdminApiError> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof AdminApiError, `expected AdminApiError, got ${String(err)}`);
    return err;
  }
  assert.fail("expected a rejection");
}

describe("createAdminApi: success", () => {
  it("returns the envelope's data and sends the bearer token", async () => {
    const overview = { dau: 3 };
    const { api, calls } = setup(() => json({ ok: true, data: overview }));
    assert.deepEqual(await api.overview(), overview);
    assert.equal(calls[0]!.url, "http://api.test/admin/overview");
    assert.equal(calls[0]!.method, "GET");
    assert.equal(calls[0]!.headers.Authorization, "Bearer tok");
    assert.equal("Content-Type" in calls[0]!.headers, false);
  });

  it("sends JSON bodies on writes", async () => {
    const { api, calls } = setup(() => json({ ok: true, data: null }));
    await api.adjustPoints("p 1", { delta: -20, reason: "dup award" });
    assert.equal(calls[0]!.url, "http://api.test/admin/players/p%201/points");
    assert.equal(calls[0]!.method, "POST");
    assert.equal(calls[0]!.headers["Content-Type"], "application/json");
    assert.deepEqual(calls[0]!.body, { delta: -20, reason: "dup award" });
  });

  it("maps every route to the contract's method and path", async () => {
    const { api, calls } = setup(() => json({ ok: true, data: null }));
    await api.players({ q: " alice ", cursor: "c1" });
    await api.player("p1");
    await api.matches({ account: "p1" });
    await api.flags({ status: "open" });
    await api.plaza({ cursor: "c2" });
    await api.seasons();
    await api.audit();
    await api.admins();
    await api.me();
    await api.banPlayer("p1", "spam");
    await api.unbanPlayer("p1");
    await api.renamePlayer("p1", "Bob");
    await api.resolveFlag("7", "dismissed");
    await api.deletePlazaMessage("m1");
    await api.setAnnouncement({ textEn: "Hi", textKo: "안녕" });
    await api.clearAnnouncement();
    await api.createSeason({ id: "S2", name: "Season 2" });
    await api.addAdmin({ wallet: "0xabc", role: "viewer" });
    await api.removeAdmin("0xabc");
    await api.logout();
    await api.unhidePlazaMessage("m1");
    await api.clubs();
    await api.renameClub("c1", { name: "Kind", tag: "KND" });
    await api.deleteClub("c1");
    await api.metrics(30);
    await api.exclusions();
    await api.addExclusions({ entries: [{ wallet: "0xabc", label: "Seed" }] });
    await api.removeExclusion("12");
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url.replace("http://api.test", "")}`),
      [
        "GET /admin/players?q=alice&cursor=c1",
        "GET /admin/players/p1",
        "GET /admin/matches?account=p1",
        "GET /admin/flags?status=open",
        "GET /admin/plaza?cursor=c2",
        "GET /admin/seasons",
        "GET /admin/audit",
        "GET /admin/admins",
        "GET /admin/me",
        "POST /admin/players/p1/ban",
        "POST /admin/players/p1/unban",
        "POST /admin/players/p1/rename",
        "POST /admin/flags/7",
        "DELETE /admin/plaza/m1",
        "POST /admin/announcement",
        "DELETE /admin/announcement",
        "POST /admin/seasons",
        "POST /admin/admins",
        "DELETE /admin/admins/0xabc",
        "POST /admin/auth/logout",
        "POST /admin/plaza/m1/unhide",
        "GET /admin/clubs",
        "POST /admin/clubs/c1/rename",
        "DELETE /admin/clubs/c1",
        "GET /admin/metrics?days=30",
        "GET /admin/metrics/exclusions",
        "POST /admin/metrics/exclusions",
        "DELETE /admin/metrics/exclusions/12",
      ],
    );
    assert.deepEqual(calls[26]!.body, { entries: [{ wallet: "0xabc", label: "Seed" }] });
    assert.equal(calls[19]!.headers.Authorization, "Bearer tok", "sign-out sends the session it ends");
    assert.deepEqual(calls[22]!.body, { name: "Kind", tag: "KND" });
    assert.deepEqual(calls[9]!.body, { reason: "spam" });
    assert.deepEqual(calls[12]!.body, { status: "dismissed" });
    assert.deepEqual(calls[17]!.body, { wallet: "0xabc", role: "viewer" });
  });

  it("auth routes and the public announcement send no bearer", async () => {
    const { api, calls } = setup(() => json({ ok: true, data: { message: "m" } }));
    await api.nonce("0xabc");
    await api.login("m", "0xsig");
    await api.announcement();
    for (const call of calls) assert.equal("Authorization" in call.headers, false);
    assert.deepEqual(calls[0]!.body, { address: "0xabc" });
    assert.deepEqual(calls[1]!.body, { message: "m", signature: "0xsig" });
    assert.equal(calls[2]!.url, "http://api.test/announcement");
  });

  it("omits the header when there is no token", async () => {
    const { api, calls } = setup(() => json({ ok: true, data: {} }), null);
    await api.overview();
    assert.equal("Authorization" in calls[0]!.headers, false);
  });

  it("treats an empty 204 as success", async () => {
    const { api } = setup(() => new Response(null, { status: 204 }));
    assert.equal(await api.clearAnnouncement(), undefined);
  });
});

describe("createAdminApi: error mapping", () => {
  it("throws the envelope's code, message and status", async () => {
    const { api } = setup(() => json({ ok: false, error: "role admin required", code: "FORBIDDEN" }, 403));
    const err = await rejection(api.createSeason({ id: "S2", name: "x" }));
    assert.equal(err.code, "FORBIDDEN");
    assert.equal(err.message, "role admin required");
    assert.equal(err.status, 403);
  });

  it("falls back to a code from the status when the envelope has none", async () => {
    const { api } = setup(() => json({ ok: false, error: "nope" }, 404));
    assert.equal((await rejection(api.player("x"))).code, "NOT_FOUND");
  });

  it("maps a non-JSON failure from its status", async () => {
    const { api } = setup(() => new Response("<html>Bad gateway</html>", { status: 502 }));
    const err = await rejection(api.overview());
    assert.equal(err.code, "INTERNAL");
    assert.equal(err.status, 502);
  });

  it("rejects a 200 that is not an envelope", async () => {
    const { api } = setup(() => json([1, 2, 3]));
    assert.equal((await rejection(api.overview())).code, "INTERNAL");
  });

  it("an ok:false envelope fails even on HTTP 200", async () => {
    const { api } = setup(() => json({ ok: false, error: "bad", code: "INVALID_PAYLOAD" }));
    assert.equal((await rejection(api.overview())).code, "INVALID_PAYLOAD");
  });

  it("a network failure has status 0 and never signs out", async () => {
    const { api, unauthorizedCount } = setup(() => {
      throw new TypeError("fetch failed");
    });
    const err = await rejection(api.overview());
    assert.equal(err.status, 0);
    assert.equal(err.code, "INTERNAL");
    assert.equal(err.message, "fetch failed");
    assert.equal(unauthorizedCount(), 0);
  });

  it("a 401 on an authenticated call signs out", async () => {
    const { api, unauthorizedCount } = setup(() => json({ ok: false, error: "expired", code: "UNAUTHORIZED" }, 401));
    const err = await rejection(api.overview());
    assert.equal(err.code, "UNAUTHORIZED");
    assert.equal(unauthorizedCount(), 1);
  });

  it("a 401 without a body still signs out", async () => {
    const { api, unauthorizedCount } = setup(() => new Response("", { status: 401 }));
    assert.equal((await rejection(api.audit())).code, "UNAUTHORIZED");
    assert.equal(unauthorizedCount(), 1);
  });

  it("a 401 on login or a public route does not sign out", async () => {
    const { api, unauthorizedCount } = setup(() =>
      json({ ok: false, error: "not an admin", code: "UNAUTHORIZED" }, 401),
    );
    await rejection(api.login("m", "s"));
    await rejection(api.announcement());
    assert.equal(unauthorizedCount(), 0);
  });

  it("a 403 does not sign out", async () => {
    const { api, unauthorizedCount } = setup(() => json({ ok: false, error: "x", code: "FORBIDDEN" }, 403));
    await rejection(api.addAdmin({ wallet: "0x1", role: "admin" }));
    assert.equal(unauthorizedCount(), 0);
  });
});

describe("api helpers", () => {
  it("codeForStatus", () => {
    assert.equal(codeForStatus(400), "INVALID_PAYLOAD");
    assert.equal(codeForStatus(401), "UNAUTHORIZED");
    assert.equal(codeForStatus(403), "FORBIDDEN");
    assert.equal(codeForStatus(404), "NOT_FOUND");
    assert.equal(codeForStatus(429), "RATE_LIMITED");
    assert.equal(codeForStatus(500), "INTERNAL");
  });

  it("isRetryable: network and 5xx only", () => {
    assert.equal(isRetryable(new AdminApiError("INTERNAL", "x", 0)), true);
    assert.equal(isRetryable(new AdminApiError("INTERNAL", "x", 503)), true);
    assert.equal(isRetryable(new AdminApiError("UNAUTHORIZED", "x", 401)), false);
    assert.equal(isRetryable(new AdminApiError("FORBIDDEN", "x", 403)), false);
    assert.equal(isRetryable(new Error("wallet")), false);
  });

  it("withQuery drops empty params and encodes values", () => {
    assert.equal(withQuery("/a", {}), "/a");
    assert.equal(withQuery("/a", { q: "", cursor: null, x: undefined }), "/a");
    assert.equal(withQuery("/a", { q: "a b&c", cursor: "z" }), "/a?q=a+b%26c&cursor=z");
  });
});
