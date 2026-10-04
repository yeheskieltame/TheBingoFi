/**
 * Integration tests for the HTTP JSON API: real requests (via global fetch)
 * against a real node:http server running createHttpHandler(), the same
 * way index.ts wires it. Engine/daily/quest correctness is already covered
 * by their own unit tests - this file is about routing, validation, CORS,
 * and the response envelope.
 */

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server as NodeHttpServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { SkillDef } from "../chain/reader.ts";
import { BOARD_SIZE, type Board } from "@thebingofi/engine";
import { playChallenge } from "@thebingofi/engine/daily";
import { createHttpHandler, type HttpHandlerOptions } from "./http.ts";
import { recordProgressionEvent } from "./progressionStore.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { createPlazaStore } from "../plaza/plaza.ts";

type Envelope = { ok: true; data: unknown } | { ok: false; error: string; code?: string };

let httpServer: NodeHttpServer;
let baseUrl: string;

beforeEach(async () => {
  httpServer = createServer(createHttpHandler());
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const port = (httpServer.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

async function get(path: string): Promise<{ status: number; body: Envelope; headers: Headers }> {
  const res = await fetch(`${baseUrl}${path}`);
  return { status: res.status, body: (await res.json()) as Envelope, headers: res.headers };
}

async function post(path: string, payload: unknown): Promise<{ status: number; body: Envelope; headers: Headers }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: (await res.json()) as Envelope, headers: res.headers };
}

/** 1..25 in row-major order - a valid board (see engine/board.test.ts for the same fixture). */
function identityBoard(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

// -- CORS --------------------------------------------------------------

/** The default allowlist outside production (see ../origins.ts). */
const APP_ORIGIN = "http://localhost:3000";

test("an allowlisted Origin is reflected (with Vary: Origin); no Origin gets no CORS header", async () => {
  const allowed = await fetch(`${baseUrl}/health`, { headers: { origin: APP_ORIGIN } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), APP_ORIGIN);
  assert.match(allowed.headers.get("vary") ?? "", /Origin/);

  const { status, headers } = await get("/health");
  assert.equal(status, 200, "a non-browser request (no Origin) is served");
  assert.equal(headers.get("access-control-allow-origin"), null);
});

test("a disallowed Origin is refused with 403 ORIGIN_NOT_ALLOWED, preflight included", async () => {
  for (const method of ["GET", "OPTIONS"]) {
    const res = await fetch(`${baseUrl}/wallet/0x${"a".repeat(40)}`, {
      method,
      headers: { origin: "https://evil.example" },
    });
    assert.equal(res.status, 403, method);
    assert.equal(res.headers.get("access-control-allow-origin"), null, method);
    const body = (await res.json()) as Envelope;
    assert.equal(body.ok, false);
    if (!body.ok) assert.equal(body.code, "ORIGIN_NOT_ALLOWED");
  }
});

test("an injected allowlist replaces the default one", async () => {
  await withHandler({ allowedOrigins: ["https://app.thebingofi.xyz"] }, async (url) => {
    const prod = await fetch(`${url}/health`, { headers: { origin: "https://app.thebingofi.xyz" } });
    assert.equal(prod.headers.get("access-control-allow-origin"), "https://app.thebingofi.xyz");
    assert.equal((await fetch(`${url}/health`, { headers: { origin: APP_ORIGIN } })).status, 403);
  });
});

test("OPTIONS preflight from an allowlisted Origin gets a 204 with CORS headers, no body route needed", async () => {
  const res = await fetch(`${baseUrl}/daily/play`, { method: "OPTIONS", headers: { origin: APP_ORIGIN } });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), APP_ORIGIN);
  assert.match(res.headers.get("access-control-allow-methods") ?? "", /POST/);
});

// -- GET /health --------------------------------------------------------

test("GET /health returns { status: 'ok' }", async () => {
  const { status, body } = await get("/health");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, { status: "ok" });
});

// -- GET /daily/today -----------------------------------------------------

test("GET /daily/today defaults to today (UTC) when no date is given", async () => {
  const { status, body } = await get("/daily/today");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  const data = body.data as { number: number; date: string };
  assert.equal(data.date, new Date().toISOString().slice(0, 10));
  assert.equal(typeof data.number, "number");
});

test("GET /daily/today?date=... echoes the requested date and never leaks a call sequence", async () => {
  const { status, body } = await get("/daily/today?date=2026-08-01");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  assert.deepEqual(body.data, { number: 1, date: "2026-08-01" });
  assert.equal("callSequence" in (body.data as object), false);
});

test("GET /daily/today?date=garbage is a 400", async () => {
  const { status, body } = await get("/daily/today?date=not-a-date");
  assert.equal(status, 400);
  assert.equal(body.ok, false);
});

// -- POST /daily/play -----------------------------------------------------

test("POST /daily/play with a valid board returns a full result and never leaks board numbers", async () => {
  const { status, body } = await post("/daily/play", {
    nickname: "Tester",
    board: identityBoard(),
    date: "2026-08-01",
  });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  const data = body.data as Record<string, unknown>;
  assert.equal(data.number, 1);
  assert.equal(typeof data.callsToBingo, "number");
  assert.ok(Array.isArray(data.linesPerCall));
  assert.equal(typeof data.score, "number");
  assert.ok(Array.isArray(data.markedAtBingo));
  // Share card rendering moved client-side (Phase 2 i18n Task 6): the
  // server response is the raw ChallengeResult only, see
  // apps/web/src/lib/dailyShare.ts.
  assert.equal(data.shareCard, undefined);
  assert.equal(data.shareCardEn, undefined);
});

test("POST /daily/play submits the score to the leaderboard for that date", async () => {
  await post("/daily/play", { nickname: "Alice", board: identityBoard(), date: "2026-08-02" });
  const { status, body } = await get("/daily/leaderboard?date=2026-08-02");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  const entries = body.data as { nickname: string; score: number; callsToBingo: number }[];
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.nickname, "Alice");
});

test("POST /daily/play keeps only the best score per nickname", async () => {
  // identityBoard finishes bingo fast against this date's call sequence;
  // a reversed board is still valid but (in general) a different score.
  // We just need two different scores from the SAME nickname and confirm
  // only the higher one survives.
  const boardA = identityBoard();
  const boardB = [...identityBoard()].reverse();

  const first = await post("/daily/play", { nickname: "Bob", board: boardA, date: "2026-08-03" });
  const second = await post("/daily/play", { nickname: "Bob", board: boardB, date: "2026-08-03" });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  if (!first.body.ok || !second.body.ok) throw new Error("unreachable");
  const scoreA = (first.body.data as { score: number }).score;
  const scoreB = (second.body.data as { score: number }).score;

  const { body } = await get("/daily/leaderboard?date=2026-08-03");
  if (!body.ok) throw new Error("unreachable");
  const entries = body.data as { nickname: string; score: number }[];
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.score, Math.max(scoreA, scoreB));
});

test("POST /daily/play rejects an invalid board with 400", async () => {
  const { status, body } = await post("/daily/play", { nickname: "Tester", board: [1, 2, 3] });
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_BOARD");
});

test("POST /daily/play rejects a missing nickname with 400", async () => {
  const { status, body } = await post("/daily/play", { board: identityBoard() });
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_NICKNAME");
});

test("POST /daily/play rejects a bad nickname with a stable code: INVALID_NICKNAME in the envelope", async () => {
  const { status, body } = await post("/daily/play", { nickname: "   ", board: identityBoard() });
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_NICKNAME");
  // `error` stays the same English diagnostic - `code` is additive.
  assert.match(body.error, /nickname/i);
});

test("POST /daily/play with invalid JSON body is a 400, not a crash", async () => {
  const res = await fetch(`${baseUrl}/daily/play`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(res.status, 400);
  const body = (await res.json()) as Envelope;
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_PAYLOAD");
});

test("a failure with nothing a client could branch on omits `code` entirely (unknown route)", async () => {
  const { status, body } = await get("/no-such-route");
  assert.equal(status, 404);
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, undefined);
  assert.equal("code" in body, false, "`code` must be omitted, not sent as null/undefined");
});

test("POST /daily/play with an oversized body is a 400, not a crash", async () => {
  const res = await fetch(`${baseUrl}/daily/play`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname: "Tester", board: identityBoard(), filler: "x".repeat(20_000) }),
  });
  assert.equal(res.status, 400);
});

// -- GET /daily/leaderboard -------------------------------------------------

test("GET /daily/leaderboard for a date with no plays returns an empty array", async () => {
  const { status, body } = await get("/daily/leaderboard?date=2099-01-01");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, []);
});

// -- GET /daily/streak/:playerId -------------------------------------------

/**
 * These use the route's optional `?date=` override (the same parseDateParam
 * `/daily/today` and `/daily/leaderboard` take) so the assertions do not
 * depend on the wall clock. Each test owns its own account uuid + date
 * window, because the leaderboard store is module-level and shared.
 */

test("GET /daily/streak/:playerId returns a zero streak for an account that never played", async () => {
  const { status, body } = await get("/daily/streak/550e8400-e29b-41d4-a716-4466554400a0");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, { playedToday: false, streak: 0 });
});

test("GET /daily/streak/:playerId counts the consecutive days recorded for that accountId", async () => {
  const accountId = "550e8400-e29b-41d4-a716-4466554400a1";
  await post("/daily/play", { nickname: "Streaky", board: identityBoard(), date: "2026-08-10", accountId });
  await post("/daily/play", { nickname: "Streaky", board: identityBoard(), date: "2026-08-11", accountId });
  const { status, body } = await get(`/daily/streak/${accountId}?date=2026-08-11`);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, { playedToday: true, streak: 2 });
});

test("GET /daily/streak/:playerId rejects a non-UUID playerId with 400 INVALID_PAYLOAD", async () => {
  const { status, body } = await get("/daily/streak/not-a-uuid");
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_PAYLOAD");
});

test("a guest POST /daily/play (no accountId) contributes no dates to any account's streak", async () => {
  const accountId = "550e8400-e29b-41d4-a716-4466554400a2";
  await post("/daily/play", { nickname: "Owner", board: identityBoard(), date: "2026-08-20", accountId });
  // Same nickname, no accountId: an anonymous submission belongs to nobody.
  await post("/daily/play", { nickname: "Owner", board: identityBoard(), date: "2026-08-21" });
  const { status, body } = await get(`/daily/streak/${accountId}?date=2026-08-21`);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  // Yesterday's own play keeps the streak alive at 1; today stays unplayed,
  // because the guest submission was NOT attributed to this account.
  if (body.ok) assert.deepEqual(body.data, { playedToday: false, streak: 1 });
});

// -- GET /quests + /quests/progress/:playerId --------------------------

test("GET /quests returns the example quest catalog", async () => {
  const { status, body } = await get("/quests");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  const quests = body.data as { id: string }[];
  assert.ok(quests.some((q) => q.id === "daily_win_1_match"));
});

test("GET /quests/progress/:playerId rejects non-UUID playerId with 400", async () => {
  const { status, body } = await get("/quests/progress/not-a-uuid");
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  assert.equal(body.code, "INVALID_PAYLOAD");
});

test("GET /quests/progress/%zz with malformed percent-encoding is 400 INVALID_PAYLOAD (not 500)", async () => {
  const { status, body } = await get("/quests/progress/%zz");
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  assert.equal(body.code, "INVALID_PAYLOAD");
});

test("GET /quests/progress/:playerId with valid UUID still returns 200", async () => {
  const validUuid = "550e8400-e29b-41d4-a716-446655440000";
  const { status, body } = await get(`/quests/progress/${validUuid}`);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, []);
});

test("GET /quests/progress/:playerId returns [] for a player with no recorded progress", async () => {
  const { status, body } = await get("/quests/progress/550e8400-e29b-41d4-a716-446655440002");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, []);
});

// -- GET /progression/:playerId ----------------------------------------
//
// Deliberately never a 404: an account with nothing recorded yet is
// indistinguishable from a brand-new player, so it gets the zeroed level-1
// view (see api/http.ts's route and api/progressionStore.ts). These write
// through the module-level store the realtime layer also uses, so each test
// uses its own player id rather than sharing one.

test("GET /progression/:playerId rejects non-UUID playerId with 400", async () => {
  const { status, body } = await get("/progression/not-a-uuid");
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  assert.equal(body.code, "INVALID_PAYLOAD");
});

test("GET /progression/%zz with malformed percent-encoding is 400 INVALID_PAYLOAD (not 500)", async () => {
  const { status, body } = await get("/progression/%zz");
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  assert.equal(body.code, "INVALID_PAYLOAD");
});

test("GET /progression/:playerId with valid UUID still returns 200", async () => {
  const validUuid = "550e8400-e29b-41d4-a716-446655440001";
  const { status, body } = await get(`/progression/${validUuid}`);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  assert.deepEqual(body.data, {
    xp: 0,
    level: 1,
    xpIntoLevel: 0,
    xpForNextLevel: 150,
    seasonPoints: 0,
    wins: 0,
    matchesPlayed: 0,
  });
});

test("GET /progression/:playerId returns a zeroed level-1 view for a player with no recorded events", async () => {
  const { status, body } = await get("/progression/550e8400-e29b-41d4-a716-446655440003");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  assert.deepEqual(body.data, {
    xp: 0,
    level: 1,
    xpIntoLevel: 0,
    xpForNextLevel: 150,
    seasonPoints: 0,
    wins: 0,
    matchesPlayed: 0,
  });
});

test("GET /progression/:playerId reflects a recorded match_won, with the level fields derived server-side", async () => {
  const playerId = "550e8400-e29b-41d4-a716-446655440004";
  await recordProgressionEvent({ type: "match_won", playerId }, []);

  const { status, body } = await get(`/progression/${playerId}`);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  assert.deepEqual(body.data, {
    xp: 60,
    level: 1,
    xpIntoLevel: 60,
    xpForNextLevel: 150,
    seasonPoints: 0,
    wins: 1,
    matchesPlayed: 0,
  });
});

// -- GET /plaza/recent -----------------------------------------------

test("GET /plaza/recent with an empty store returns an empty array", async () => {
  const store = createPlazaStore();
  await withHandler({ plazaStore: store }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/plaza/recent`);
    const body = (await res.json()) as Envelope;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    if (body.ok) assert.deepEqual(body.data, []);
  });
});

test("GET /plaza/recent returns only top-level posts, newest first, after adding a post and a reply", async () => {
  const store = createPlazaStore();
  // Add a top-level post
  const post = await store.addMessage("socket1", {
    nickname: "Alice",
    text: "Hello plaza",
  });
  // Add a reply to that post
  await store.addMessage("socket2", {
    nickname: "Bob",
    text: "Hi Alice",
    replyTo: post.id,
  });

  await withHandler({ plazaStore: store }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/plaza/recent`);
    const body = (await res.json()) as Envelope;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    if (!body.ok) return;
    const items = body.data as Record<string, unknown>[];
    assert.equal(items.length, 1, "should return only the top-level post, not the reply");
    assert.equal(items[0]!.id, post.id);
    assert.equal(items[0]!.nickname, "Alice");
    assert.equal(items[0]!.text, "Hello plaza");
  });
});

test("GET /plaza/recent?limit=1 returns 1 item", async () => {
  const store = createPlazaStore();
  await store.addMessage("socket1", { nickname: "Alice", text: "First" });
  await store.addMessage("socket2", { nickname: "Bob", text: "Second" });

  await withHandler({ plazaStore: store }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/plaza/recent?limit=1`);
    const body = (await res.json()) as Envelope;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    if (!body.ok) return;
    const items = body.data as Record<string, unknown>[];
    assert.equal(items.length, 1);
    assert.equal(items[0]!.text, "Second", "should return newest first");
  });
});

test("GET /plaza/recent?limit=99 clamps to 10", async () => {
  const store = createPlazaStore();
  for (let i = 0; i < 15; i++) {
    await store.addMessage(`socket${i}`, { nickname: `User${i}`, text: `Message ${i}` });
  }

  await withHandler({ plazaStore: store }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/plaza/recent?limit=99`);
    const body = (await res.json()) as Envelope;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    if (!body.ok) return;
    const items = body.data as Record<string, unknown>[];
    assert.equal(items.length, 10, "should clamp to 10");
  });
});

test("GET /plaza/recent items have exactly the 5 fields with correct hasAttachment", async () => {
  const store = createPlazaStore();
  const postWithoutAttachment = await store.addMessage("socket1", {
    nickname: "Alice",
    text: "No attachment",
  });
  const postWithAttachment = await store.addMessage("socket2", {
    nickname: "Bob",
    text: "With skill",
    attachment: { kind: "skill", skillId: 1 },
  });

  await withHandler({ plazaStore: store }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/plaza/recent`);
    const body = (await res.json()) as Envelope;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    if (!body.ok) return;
    const items = body.data as Record<string, unknown>[];
    assert.equal(items.length, 2);

    const withoutAttach = items.find((item) => item.id === postWithoutAttachment.id);
    assert.ok(withoutAttach);
    assert.deepEqual(Object.keys(withoutAttach).sort(), ["at", "hasAttachment", "id", "nickname", "text"].sort());
    assert.equal(withoutAttach.hasAttachment, false);

    const withAttach = items.find((item) => item.id === postWithAttachment.id);
    assert.ok(withAttach);
    assert.deepEqual(Object.keys(withAttach).sort(), ["at", "hasAttachment", "id", "nickname", "text"].sort());
    assert.equal(withAttach.hasAttachment, true);
  });
});

test("GET /plaza/recent regression: messages added via realtime layer are visible through HTTP (shared store)", async () => {
  // Regression test for the critical bug: two separate PlazaStore instances
  // (one in realtime, one in HTTP) were created with in-memory backends,
  // so they never saw each other's messages. Fix: ONE shared store passed
  // to both layers (index.ts). This test verifies that a message added via
  // a realtime-layer store is visible when fetched through an HTTP handler
  // that shares the same store instance.
  const sharedStore = createPlazaStore();

  // Simulate realtime layer: add a message via the store
  const realtimePost = await sharedStore.addMessage("socket1", {
    nickname: "RealtimeUser",
    text: "Posted from realtime layer",
  });

  // HTTP layer: fetch through the same store via GET /plaza/recent
  await withHandler({ plazaStore: sharedStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/plaza/recent`);
    const body = (await res.json()) as Envelope;
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    if (!body.ok) return;
    const items = body.data as Record<string, unknown>[];
    // The message added via realtime must appear in the HTTP response
    assert.equal(items.length, 1);
    assert.equal(items[0]!.id, realtimePost.id);
    assert.equal(items[0]!.nickname, "RealtimeUser");
    assert.equal(items[0]!.text, "Posted from realtime layer");
  });
});

// -- GET /wallet/:address --------------------------------------------------
//
// The linked-wallet probe (Phase 17): it exists so a client can decide
// whether to offer `wallet:login` at all WITHOUT prompting for a signature
// first. Boolean-only on purpose - see api/http.ts and server/API.md's
// "Wallet login (sessions)" section. These use withHandler so the handler
// shares one identity store with the test.

const PROBE_ADDRESS = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";

test("GET /wallet/:address answers { linked: false } for an address nobody linked", async () => {
  const identityStore = createIdentityStore(undefined);
  await withHandler({ identityStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/wallet/${PROBE_ADDRESS}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Envelope;
    assert.equal(body.ok, true);
    if (!body.ok) return;
    assert.deepEqual(body.data, { linked: false });
  });
});

test("GET /wallet/:address answers { linked: true } once an account linked it, and never leaks which account", async () => {
  const identityStore = createIdentityStore(undefined);
  const { playerId } = await identityStore.hello();
  await identityStore.linkWallet(playerId, PROBE_ADDRESS);

  await withHandler({ identityStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/wallet/${PROBE_ADDRESS}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Envelope;
    assert.equal(body.ok, true);
    if (!body.ok) return;
    assert.deepEqual(body.data, { linked: true }, "the probe answers a bare boolean, no accountId");
    assert.ok(!JSON.stringify(body).includes(playerId), "the accountId must never reach the response");
  });
});

test("GET /wallet/:address is case-insensitive: a checksummed address probes the same lowercase row", async () => {
  const identityStore = createIdentityStore(undefined);
  const { playerId } = await identityStore.hello();
  await identityStore.linkWallet(playerId, PROBE_ADDRESS);

  await withHandler({ identityStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/wallet/${PROBE_ADDRESS.toUpperCase().replace("0X", "0x")}`);
    const body = (await res.json()) as Envelope;
    assert.equal(body.ok, true);
    if (!body.ok) return;
    assert.deepEqual(body.data, { linked: true });
  });
});

test("GET /wallet/:address is never cached (Cache-Control: no-store)", async () => {
  const identityStore = createIdentityStore(undefined);
  await withHandler({ identityStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/wallet/${PROBE_ADDRESS}`, { headers: { origin: APP_ORIGIN } });
    await res.json();
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), APP_ORIGIN);
  });
});

test("GET /wallet/:address rejects anything that is not a 0x-prefixed 20-byte address with 400 INVALID_PAYLOAD", async () => {
  for (const bad of ["not-an-address", "0x1234", `${PROBE_ADDRESS}00`, "%zz"]) {
    const { status, body } = await get(`/wallet/${bad}`);
    assert.equal(status, 400, `expected 400 for "${bad}"`);
    assert.equal(body.ok, false);
    if (body.ok) return;
    assert.equal(body.code, "INVALID_PAYLOAD");
  }
});

// -- GET /metadata/:id.json ------------------------------------------------
//
// Uses its own server per test (via withHandler) rather than the shared
// beforeEach one above, since each test needs a different (mocked)
// resolveSkill - see api/http.ts's HttpHandlerOptions. The shared server
// (created with no opts, so resolveSkill is undefined) is reused for the
// "chain not configured" 503 case.

async function withHandler<T>(opts: HttpHandlerOptions, body: (baseUrl: string) => Promise<T>): Promise<T> {
  const server = createServer(createHttpHandler(opts));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    return await body(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function skillDefFixture(overrides: Partial<SkillDef> = {}): SkillDef {
  return {
    skillId: 1,
    effectType: "WILD_DAUB",
    charges: 1,
    cooldown: 0,
    maxPerLoadout: 1,
    rarity: 10,
    active: true,
    metadataURI: "ipfs://x",
    ...overrides,
  };
}

test("GET /metadata/:id.json returns ERC-1155 metadata directly, no {ok,data} envelope", async () => {
  await withHandler({ resolveSkill: async (id) => (id === 1 ? skillDefFixture() : undefined) }, async (baseUrl) => {
    // Public token metadata: explorers and wallets read it from any origin.
    const res = await fetch(`${baseUrl}/metadata/1.json`, { headers: { origin: "https://explorer.example" } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.name, "Wild Daub");
    assert.equal(typeof body.description, "string");
    assert.equal(body.image, "https://thebingofi.vercel.app/assets/skills/wild-daub.png");
    // No video asset: the field is deliberately absent rather than pointing to a 404 URL.
    assert.equal("animation_url" in body, false);
    assert.equal("ok" in body, false);
    assert.equal("data" in body, false);
  });
});

test("GET /metadata/:id.json decodes bytes32 hex effectType from the real chain reader", async () => {
  // On-chain effectType arrives as 0x-padded bytes32 hex, not "WILD_DAUB".
  const wildDaubHex = `0x${Buffer.from("WILD_DAUB").toString("hex").padEnd(64, "0")}`;
  await withHandler({ resolveSkill: async () => skillDefFixture({ effectType: wildDaubHex }) }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/metadata/1.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      name: string;
      image: string;
      attributes: { trait_type: string; value: unknown }[];
    };
    assert.equal(body.name, "Wild Daub");
    assert.equal(body.image, "https://thebingofi.vercel.app/assets/skills/wild-daub.png");
    assert.equal(body.attributes.find((a) => a.trait_type === "Effect")?.value, "WILD_DAUB");
  });
});

test("GET /metadata/:id.json attributes carry Effect/Rarity/Charges/Cooldown/Max Per Loadout", async () => {
  await withHandler(
    {
      resolveSkill: async () =>
        skillDefFixture({ effectType: "DOUBLE_CALL", rarity: 5, charges: 2, cooldown: 3, maxPerLoadout: 2 }),
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/metadata/2.json`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as { attributes: unknown };
      assert.deepEqual(body.attributes, [
        { trait_type: "Effect", value: "DOUBLE_CALL" },
        // The number that's the centerpiece of this skill's artwork; used by the
        // web app to display the art in the owner's same-numbered board cell.
        { trait_type: "Featured Number", value: 2 },
        { trait_type: "Rarity", value: 5 },
        { trait_type: "Charges", value: 2 },
        { trait_type: "Cooldown", value: 3 },
        { trait_type: "Max Per Loadout", value: 2 },
      ]);
    },
  );
});

test("GET /metadata/<64-hex-digit id>.json resolves the same skill as the decimal form", async () => {
  await withHandler({ resolveSkill: async (id) => (id === 1 ? skillDefFixture() : undefined) }, async (baseUrl) => {
    const hexId = "1".padStart(64, "0");
    const res = await fetch(`${baseUrl}/metadata/${hexId}.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { name: string };
    assert.equal(body.name, "Wild Daub");
  });
});

test("GET /metadata/:id.json for an unknown skill is a 404 JSON error", async () => {
  await withHandler({ resolveSkill: async () => undefined }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/metadata/999.json`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, false);
  });
});

test("GET /metadata/:id.json for a malformed id is a 400", async () => {
  await withHandler({ resolveSkill: async () => skillDefFixture() }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/metadata/not-an-id.json`);
    assert.equal(res.status, 400);
  });
});

test("GET /metadata/:id.json is a 503 when chain isn't configured", async () => {
  const { status, body } = await get("/metadata/1.json");
  assert.equal(status, 503);
  assert.equal(body.ok, false);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "CHAIN_UNAVAILABLE");
  assert.equal(body.error, "Chain not configured - metadata unavailable");
});

test("GET /metadata/:id.json caches per id within the TTL (resolveSkill called once)", async () => {
  let calls = 0;
  await withHandler(
    {
      resolveSkill: async () => {
        calls++;
        return skillDefFixture();
      },
    },
    async (baseUrl) => {
      const first = await fetch(`${baseUrl}/metadata/1.json`);
      const second = await fetch(`${baseUrl}/metadata/1.json`);
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);
      assert.equal(calls, 1);
    },
  );
});

// -- 404 + method handling ------------------------------------------------

test("an unknown path returns 404, not a crash", async () => {
  const { status, body } = await get("/nope");
  assert.equal(status, 404);
  assert.equal(body.ok, false);
});

test("GET on a POST-only route returns 404", async () => {
  const { status } = await get("/daily/play");
  assert.equal(status, 404);
});

// -- unexpected failures ---------------------------------------------------

test("an unexpected throw inside a handler is a 500 INTERNAL that leaks nothing", async () => {
  // Injected through resolveSkill (the one handler dependency a test can
  // control) - it stands in for any bug: a dropped DB connection, a library
  // throwing, a typo. The message must never reach the client, because it
  // routinely carries connection strings, file paths and stack context.
  const secret = "postgres://user:hunter2@db.internal:5432/bingo exploded";
  const originalConsoleError = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    await withHandler(
      {
        resolveSkill: () => {
          throw new Error(secret);
        },
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/metadata/1.json`);
        const body = (await res.json()) as Envelope;
        assert.equal(res.status, 500);
        assert.equal(body.ok, false);
        if (!body.ok) {
          assert.equal(body.code, "INTERNAL");
          assert.equal(body.error, "Internal server error");
          assert.ok(!body.error.includes("hunter2"), "the internal message leaked to the client");
        }
      },
    );
  } finally {
    console.error = originalConsoleError;
  }
  // Swallowing it silently would be worse than leaking it - the operator
  // still has to be able to find the bug.
  assert.equal(logged.length, 1);
  assert.equal(logged[0]?.[0], "[http] unhandled error:");
  assert.equal((logged[0]?.[1] as Error).message, secret);
});

test("POST /daily/play propagates the engine's own error code rather than a hardcoded one", async () => {
  // A 3-number array clears validateBoardNumbers (it IS an array of numbers)
  // and then fails inside the engine - so the code on the wire has to be the
  // one the EngineError carried, whatever the engine decides that is.
  const shortBoard = [1, 2, 3];
  let engineCode: unknown;
  let engineMessage: unknown;
  try {
    playChallenge(shortBoard as unknown as Board, "2026-08-01");
    assert.fail("playChallenge should have rejected a 3-cell board");
  } catch (err) {
    engineCode = (err as { code?: string }).code;
    engineMessage = (err as Error).message;
  }

  const { status, body } = await post("/daily/play", { nickname: "Tester", board: shortBoard });
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  if (!body.ok) {
    assert.equal(body.code, engineCode);
    assert.equal(body.error, engineMessage);
  }
});
