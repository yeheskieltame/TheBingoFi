/**
 * Integration tests for the HTTP JSON API: real requests (via global fetch)
 * against a real node:http server running createHttpHandler(), the same
 * way index.ts wires it. Engine/daily/quest correctness is already covered
 * by their own unit tests - this file is about routing, validation, auth,
 * CORS, and the response envelope.
 */

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server as NodeHttpServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { Server as SocketIoServer } from "socket.io";

import type { SkillDef } from "../chain/reader.ts";
import { chainUnavailable } from "../chain/catalogCache.ts";
import { BOARD_SIZE, LINES, type Board } from "@thebingofi/engine";
import { challengeNumber, playChallenge } from "@thebingofi/engine/daily";
import { createLeaderboardStore, type LeaderboardStore } from "./dailyLeaderboard.ts";
import { dailyCallSequence } from "./dailySequence.ts";
import { createHttpHandler, shouldUpgrade, type HttpHandlerOptions } from "./http.ts";
import { recordProgressionEvent } from "./progressionStore.ts";
import { recordEvent } from "./questStore.ts";
import { grantCosmetic } from "./cosmeticStore.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { createPlazaStore } from "../plaza/plaza.ts";
import { createPointsStore, type PointsStore } from "../points/pointsStore.ts";
import { createActivityStore } from "../social/activityStore.ts";
import type { PointsLeaderboardResponse, PointsSummaryResponse } from "@thebingofi/protocol";

type Envelope = { ok: true; data: unknown } | { ok: false; error: string; code?: string };

const TEST_SALT = "http-test-salt";
/** The pinned server day every daily test runs on (challenge #10). */
const SERVER_DAY = "2026-08-10";

let httpServer: NodeHttpServer;
let baseUrl: string;
let identityStore: IdentityStore;
let leaderboardStore: LeaderboardStore;
let pointsStore: PointsStore;
let clock: Date;

beforeEach(async () => {
  identityStore = createIdentityStore(undefined);
  leaderboardStore = createLeaderboardStore(undefined);
  pointsStore = createPointsStore(identityStore, undefined);
  clock = new Date(`${SERVER_DAY}T12:00:00Z`);
  httpServer = createServer(
    createHttpHandler({ identityStore, leaderboardStore, pointsStore, dailySalt: TEST_SALT, now: () => clock }),
  );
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

async function post(
  path: string,
  payload: unknown,
  token?: string,
): Promise<{ status: number; body: Envelope; headers: Headers }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: (await res.json()) as Envelope, headers: res.headers };
}

/** A fresh account in the handler's identity store, the way a socket `identity:hello` mints one. */
async function newAccount(): Promise<{ accountId: string; token: string }> {
  const { playerId, token } = await identityStore.hello();
  return { accountId: playerId, token };
}

function advanceDays(days: number): void {
  clock = new Date(clock.getTime() + days * 86_400_000);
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
  assert.match(res.headers.get("access-control-allow-headers") ?? "", /Authorization/);
});

// -- GET /health --------------------------------------------------------

test("GET /health returns { status: 'ok' }", async () => {
  const { status, body } = await get("/health");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (body.ok) assert.deepEqual(body.data, { status: "ok" });
});

// -- GET /daily/today -----------------------------------------------------

test("GET /daily/today answers the server's own UTC day and never a call sequence", async () => {
  const { status, body } = await get("/daily/today");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  if (!body.ok) return;
  assert.deepEqual(body.data, { number: 10, date: SERVER_DAY });
});

test("GET /daily/today ignores a client-supplied ?date=, valid or not", async () => {
  for (const date of ["2026-08-01", "2099-01-01", "not-a-date"]) {
    const { status, body } = await get(`/daily/today?date=${date}`);
    assert.equal(status, 200);
    if (body.ok) assert.deepEqual(body.data, { number: 10, date: SERVER_DAY });
  }
});

// -- POST /daily/play: auth -------------------------------------------------

test("POST /daily/play without a token is 401 UNAUTHORIZED and records nothing", async () => {
  const { accountId } = await newAccount();
  // A bare accountId in the body used to be trusted; it must not be anymore.
  const { status, body } = await post("/daily/play", { nickname: "Mallory", board: identityBoard(), accountId });
  assert.equal(status, 401);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "UNAUTHORIZED");

  assert.deepEqual(await leaderboardStore.getLeaderboard(SERVER_DAY), []);
  assert.deepEqual(await leaderboardStore.getPlayedDates(accountId), []);
});

test("POST /daily/play with an unknown or malformed token is 401 and never mints an account", async () => {
  for (const authorization of ["Bearer not-a-real-token", "Basic abc", "Bearer", ""]) {
    const res = await fetch(`${baseUrl}/daily/play`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authorization },
      body: JSON.stringify({ nickname: "Mallory", board: identityBoard() }),
    });
    assert.equal(res.status, 401, `expected 401 for "${authorization}"`);
    const body = (await res.json()) as Envelope;
    if (!body.ok) assert.equal(body.code, "UNAUTHORIZED");
  }
  assert.equal(await identityStore.resolveToken("not-a-real-token"), undefined);
  assert.deepEqual(await leaderboardStore.getLeaderboard(SERVER_DAY), []);
});

test("identityStore.resolveToken resolves a live token read-only, and nothing else", async () => {
  const { accountId, token } = await newAccount();
  assert.deepEqual(await identityStore.resolveToken(token), { playerId: accountId, wallet: null });
  assert.equal(await identityStore.resolveToken(`${token}x`), undefined);
  // hello() with the same token still resumes the same account - resolveToken rotated nothing.
  assert.equal((await identityStore.hello(token)).playerId, accountId);
});

// -- POST /daily/play: result -----------------------------------------------

test("POST /daily/play returns only the result card's fields - never the call order", async () => {
  const { token } = await newAccount();
  const { status, body } = await post("/daily/play", { nickname: "Tester", board: identityBoard() }, token);
  assert.equal(status, 200);
  if (!body.ok) throw new Error("unreachable");
  const data = body.data as Record<string, unknown>;
  assert.deepEqual(Object.keys(data).sort(), ["alreadyPlayed", "callsToBingo", "markedAtBingo", "number", "score"]);
  assert.equal(data.number, 10);
  assert.equal(data.alreadyPlayed, false);

  const expected = playChallenge(identityBoard(), SERVER_DAY, dailyCallSequence(TEST_SALT, SERVER_DAY));
  assert.equal(data.score, expected.score);
  assert.equal(data.callsToBingo, expected.callsToBingo);
  assert.deepEqual(data.markedAtBingo, expected.markedAtBingo);
  // The share card is built client-side (apps/web/src/lib/dailyShare.ts).
  assert.equal(data.shareCard, undefined);
});

test("POST /daily/play marks only the complete lines' cells, not every called number", async () => {
  const { token } = await newAccount();
  const { body } = await post("/daily/play", { nickname: "Prober", board: identityBoard() }, token);
  if (!body.ok) throw new Error("unreachable");
  const data = body.data as { callsToBingo: number; markedAtBingo: boolean[] };
  // Every called cell off those lines would tell a throwaway account which numbers come late.
  assert.ok(data.markedAtBingo.filter(Boolean).length < data.callsToBingo);
  const onCompleteLine = (i: number) =>
    LINES.some((line) => line.includes(i) && line.every((j) => data.markedAtBingo[j]));
  data.markedAtBingo.forEach((marked, i) => assert.equal(marked, onCompleteLine(i), `cell ${i}`));
});

test("POST /daily/play scores against the server's day, ignoring a backdated body date", async () => {
  const { accountId, token } = await linkedAccount(WALLET_A);
  const { body } = await post(
    "/daily/play",
    { nickname: "Backdater", board: identityBoard(), date: "2026-08-01" },
    token,
  );
  if (!body.ok) throw new Error("unreachable");
  assert.equal((body.data as { number: number }).number, challengeNumber(SERVER_DAY));

  assert.deepEqual(await leaderboardStore.getPlayedDates(accountId), [SERVER_DAY]);
  assert.equal((await leaderboardStore.getLeaderboard(SERVER_DAY))[0]?.nickname, "Backdater");
  assert.deepEqual(await leaderboardStore.getLeaderboard("2026-08-01"), []);
});

test("POST /daily/play: the first play of the day is final; a repeat gets the stored result back", async () => {
  const { token } = await linkedAccount(WALLET_A);
  const shifted = identityBoard().map((n) => (n % 25) + 1);
  const shiftedResult = playChallenge(shifted, SERVER_DAY, dailyCallSequence(TEST_SALT, SERVER_DAY));

  const first = await post("/daily/play", { nickname: "First", board: identityBoard() }, token);
  const second = await post("/daily/play", { nickname: "Second", board: shifted }, token);
  if (!first.body.ok || !second.body.ok) throw new Error("unreachable");
  const firstData = first.body.data as { markedAtBingo: boolean[]; alreadyPlayed: boolean };
  // Precondition: the second board really would have produced a different card.
  assert.notDeepEqual(shiftedResult.markedAtBingo, firstData.markedAtBingo);

  assert.equal(firstData.alreadyPlayed, false);
  assert.deepEqual(second.body.data, { ...firstData, alreadyPlayed: true });

  const entries = await leaderboardStore.getLeaderboard(SERVER_DAY);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.nickname, "First");
});

test("POST /daily/play rejects an invalid board with 400", async () => {
  const { token } = await newAccount();
  const { status, body } = await post("/daily/play", { nickname: "Tester", board: [1, 2, 3] }, token);
  assert.equal(status, 400);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_BOARD");
});

test("POST /daily/play rejects a missing nickname with 400", async () => {
  const { token } = await newAccount();
  const { status, body } = await post("/daily/play", { board: identityBoard() }, token);
  assert.equal(status, 400);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_NICKNAME");
});

test("POST /daily/play rejects a bad nickname with a stable code: INVALID_NICKNAME in the envelope", async () => {
  const { token } = await newAccount();
  const { status, body } = await post("/daily/play", { nickname: "   ", board: identityBoard() }, token);
  assert.equal(status, 400);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_NICKNAME");
  // `error` stays the same English diagnostic - `code` is additive.
  assert.match(body.error, /nickname/i);
});

test("POST /daily/play rejects a nickname hiding control or bidi characters", async () => {
  const { token } = await newAccount();
  for (const nickname of ["Ali\u202Ece", "Bob\u200B", "Eve\u0007"]) {
    const { status, body } = await post("/daily/play", { nickname, board: identityBoard() }, token);
    assert.equal(status, 400, `expected 400 for ${JSON.stringify(nickname)}`);
    if (!body.ok) assert.equal(body.code, "INVALID_NICKNAME");
  }
});

test("POST /daily/play with invalid JSON body is a 400, not a crash", async () => {
  const { token } = await newAccount();
  const res = await fetch(`${baseUrl}/daily/play`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: "{not json",
  });
  assert.equal(res.status, 400);
  const body = (await res.json()) as Envelope;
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
  const { token } = await newAccount();
  const res = await fetch(`${baseUrl}/daily/play`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ nickname: "Tester", board: identityBoard(), filler: "x".repeat(20_000) }),
  });
  assert.equal(res.status, 400);
});

// -- GET /daily/leaderboard -------------------------------------------------

test("GET /daily/leaderboard is today's board, keyed by account; ?date= is ignored", async () => {
  // Two accounts may share a nickname - each keeps its own row.
  for (const wallet of [WALLET_A, WALLET_B]) {
    const { token } = await linkedAccount(wallet);
    await post("/daily/play", { nickname: "Alice", board: identityBoard() }, token);
  }
  for (const path of ["/daily/leaderboard", "/daily/leaderboard?date=2026-08-01"]) {
    const { status, body } = await get(path);
    assert.equal(status, 200);
    if (!body.ok) throw new Error("unreachable");
    const entries = body.data as { nickname: string }[];
    assert.deepEqual(
      entries.map((e) => e.nickname),
      ["Alice", "Alice"],
    );
  }
});

test("GET /daily/leaderboard tags only the viewer's own row, even when another account shares the name", async () => {
  const first = await linkedAccount(WALLET_A);
  const second = await linkedAccount(WALLET_B);
  await post("/daily/play", { nickname: "Ella", board: identityBoard() }, first.token);
  await post("/daily/play", { nickname: "Ella", board: [...identityBoard()].reverse() }, second.token);

  const asSecond = await getAuthed("/daily/leaderboard", second.token);
  if (!asSecond.body.ok) throw new Error("unreachable");
  assert.deepEqual(
    (asSecond.body.data as { me?: true }[]).map((e) => e.me === true),
    [false, true],
  );
  assert.equal(asSecond.headers.get("cache-control"), "no-store");

  // No token, or a dead one, is an anonymous viewer - never a 401.
  for (const token of [undefined, "not-a-real-token"]) {
    const res = await fetch(
      `${baseUrl}/daily/leaderboard`,
      token ? { headers: { Authorization: `Bearer ${token}` } } : {},
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as Envelope;
    if (!body.ok) throw new Error("unreachable");
    assert.ok((body.data as { me?: true }[]).every((e) => e.me === undefined));
  }
});

test("a Daily play reaches the Clubhouse feed only past the PLAY_FIRST gate; playing stays open", async () => {
  const activityStore = createActivityStore(null);
  const fresh = await newAccount();
  const veteran = await newAccount();
  await recordProgressionEvent({ type: "match_played", playerId: veteran.accountId }, []);
  const opts = { identityStore, leaderboardStore, pointsStore, activityStore, dailySalt: TEST_SALT, now: () => clock };
  await withHandler(opts, async (url) => {
    for (const [nickname, { token }] of [
      ["Fresh", fresh],
      ["Veteran", veteran],
    ] as const) {
      const res = await fetch(`${url}/daily/play`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ nickname, board: identityBoard() }),
      });
      assert.equal(res.status, 200);
    }
  });
  const cards = (await activityStore.list(undefined)).filter((e) => e.data.kind === "daily_played");
  assert.deepEqual(
    cards.map((e) => e.nickname),
    ["Veteran"],
  );
  for (const { accountId } of [fresh, veteran]) {
    assert.deepEqual(await leaderboardStore.getPlayedDates(accountId), [SERVER_DAY]);
  }
});

test("BIN-68: a guest's Daily play gets its result but no BP or leaderboard row; one network gets 3 guest plays a day", async () => {
  const network = { "x-forwarded-for": "203.0.113.5, 198.51.100.7" };
  const play = (token: string, headers: Record<string, string> = network) =>
    fetch(`${baseUrl}/daily/play`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers },
      body: JSON.stringify({ nickname: "Probe", board: identityBoard() }),
    });

  const guests = [];
  for (let i = 0; i < 3; i++) {
    const guest = await newAccount();
    guests.push(guest);
    const res = await play(guest.token);
    assert.equal(res.status, 200, `guest ${i + 1}`);
    assert.equal(((await res.json()) as { ok: boolean }).ok, true);
  }
  assert.deepEqual(await get("/daily/leaderboard").then((r) => r.body.ok && r.body.data), []);
  assert.equal(await pointsStore.seasonBalance(guests[0]!.accountId), 0);

  const fourth = await play((await newAccount()).token);
  assert.equal(fourth.status, 429);
  assert.equal(((await fourth.json()) as { code?: string }).code, "DAILY_GUEST_LIMIT");
  // The same /64 is the same network; a repeat play and a wallet-linked account are never refused.
  const v6 = (ip: string) => ({ "x-forwarded-for": ip });
  for (let i = 1; i <= 3; i++)
    assert.equal((await play((await newAccount()).token, v6(`2001:db8:5:6::${i}`))).status, 200);
  assert.equal((await play((await newAccount()).token, v6("2001:db8:5:6:ffff::9"))).status, 429);
  assert.equal((await play(guests[0]!.token)).status, 200, "a repeat only reads back the stored result");
  // BIN-96: a linked wallet is free to mint, so only an established account skips the cap.
  const linked = await linkedAccount(WALLET_A);
  const capped = await play(linked.token);
  assert.equal(capped.status, 429, "a wallet-linked account that isn't established");
  assert.equal(((await capped.json()) as { code?: string }).code, "DAILY_GUEST_LIMIT");
  identityStore.createdAt = async () => new Date(0); // every account here is now a day old
  assert.equal((await play(linked.token)).status, 429, "age alone isn't enough");
  for (let i = 0; i < 3; i++) await identityStore.addEstablishedMatch(linked.accountId);
  assert.equal((await play(linked.token)).status, 200, "an established account is never refused");
  assert.deepEqual(
    await get("/daily/leaderboard").then(
      (r) => r.body.ok && (r.body.data as { wallet?: string }[]).map((e) => e.wallet),
    ),
    [WALLET_A],
  );
  // Loopback (local dev, playtests) is never capped.
  assert.equal((await play((await newAccount()).token, {})).status, 200);
});

test("GET /daily/leaderboard on a day nobody played yet returns an empty array", async () => {
  const { status, body } = await get("/daily/leaderboard");
  assert.equal(status, 200);
  if (body.ok) assert.deepEqual(body.data, []);
});

// -- GET /daily/streak/:playerId -------------------------------------------

test("GET /daily/streak/:playerId returns a zero streak for an account that never played", async () => {
  const { accountId } = await newAccount();
  const { status, body } = await get(`/daily/streak/${accountId}`);
  assert.equal(status, 200);
  if (body.ok) assert.deepEqual(body.data, { playedToday: false, streak: 0 });
});

test("GET /daily/streak/:playerId counts consecutive SERVER days, and ?date= cannot move 'today'", async () => {
  const { accountId, token } = await newAccount();
  await post("/daily/play", { nickname: "Streaky", board: identityBoard() }, token);
  advanceDays(1);
  await post("/daily/play", { nickname: "Streaky", board: identityBoard() }, token);

  for (const path of [`/daily/streak/${accountId}`, `/daily/streak/${accountId}?date=2099-01-01`]) {
    const { status, body } = await get(path);
    assert.equal(status, 200);
    if (body.ok) assert.deepEqual(body.data, { playedToday: true, streak: 2 });
  }
});

test("a streak cannot be forged by backdating: body dates never add played days", async () => {
  const { accountId, token } = await newAccount();
  for (const date of ["2026-08-07", "2026-08-08", "2026-08-09"]) {
    await post("/daily/play", { nickname: "Forger", board: identityBoard(), date }, token);
  }
  assert.deepEqual(await leaderboardStore.getPlayedDates(accountId), [SERVER_DAY]);
  const { body } = await get(`/daily/streak/${accountId}`);
  if (body.ok) assert.deepEqual(body.data, { playedToday: true, streak: 1 });
});

test("GET /daily/streak/:playerId rejects a non-UUID playerId with 400 INVALID_PAYLOAD", async () => {
  const { status, body } = await get("/daily/streak/not-a-uuid");
  assert.equal(status, 400);
  if (body.ok) throw new Error("unreachable");
  assert.equal(body.code, "INVALID_PAYLOAD");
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

test("GET /quests/progress/:playerId serves only the server day's, ISO week's and running season's rows", async () => {
  const { accountId } = await newAccount();
  const s1 = { id: "S1", name: "Season 1", startsAt: new Date(0), endsAt: new Date(1), snapshotAt: new Date(1) };
  const s2 = { id: "S2", name: "Season 2", startsAt: new Date(2), endsAt: null, snapshotAt: null };
  const won = { type: "match_won" as const, playerId: accountId, botLevel: 1 };
  // Last week (SERVER_DAY 2026-08-10 is a Monday) and last season: all done.
  await recordEvent(won, "2026-08-09", "S1");
  await recordEvent({ type: "match_played", playerId: accountId }, SERVER_DAY, "S2");

  await withHandler(
    {
      identityStore,
      pointsStore: createPointsStore(identityStore, undefined, { seasons: [s1, s2] }),
      dailySalt: TEST_SALT,
      now: () => clock,
    },
    async (url) => {
      const body = (await (await fetch(`${url}/quests/progress/${accountId}`)).json()) as Envelope;
      assert.equal(body.ok, true);
      if (!body.ok) return;
      const rows = body.data as { questId: string; periodKey: string; count: number; completed: boolean }[];
      assert.deepEqual(
        rows.map((row) => [row.questId, row.periodKey, row.count, row.completed]),
        [["daily_play_3_matches", SERVER_DAY, 1, false]],
        "yesterday's Win a match, last week's Win 10 and S1's ladder are not today's progress",
      );
    },
  );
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

// -- GET /profile/:address -------------------------------------------------

test("GET /profile/:address serves a linked player's public stats, never the accountId", async () => {
  const identityStore = createIdentityStore(undefined);
  const { playerId } = await identityStore.hello();
  await identityStore.linkWallet(playerId, PROBE_ADDRESS);
  await recordProgressionEvent({ type: "match_won", playerId }, []);

  await withHandler({ identityStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/profile/${PROBE_ADDRESS}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Envelope;
    assert.equal(body.ok, true);
    if (!body.ok) return;
    const data = body.data as { wins: number; level: number; dailyStreak: number; nickname: string | null };
    assert.equal(data.wins, 1);
    assert.equal(data.level >= 1, true);
    assert.equal(data.dailyStreak, 0);
    assert.ok(!JSON.stringify(body).includes(playerId), "the accountId must never reach the response");
  });
});

test("GET /profile/:address lists the cosmetics quests granted", async () => {
  const identityStore = createIdentityStore(undefined);
  const { playerId } = await identityStore.hello();
  await identityStore.linkWallet(playerId, PROBE_ADDRESS);
  await grantCosmetic(playerId, "badge_bot_lv10_slayer");
  await grantCosmetic(playerId, "badge_bot_lv10_slayer");

  await withHandler({ identityStore }, async (baseUrl) => {
    const body = (await (await fetch(`${baseUrl}/profile/${PROBE_ADDRESS}`)).json()) as Envelope;
    assert.equal(body.ok, true);
    if (body.ok) assert.deepEqual((body.data as { cosmetics: string[] }).cosmetics, ["badge_bot_lv10_slayer"]);
  });
});

test("GET /profile/:address answers 404 NOT_FOUND for a wallet no player linked", async () => {
  const identityStore = createIdentityStore(undefined);
  await withHandler({ identityStore }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/profile/${PROBE_ADDRESS}`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as Envelope;
    assert.equal(body.ok, false);
    if (body.ok) return;
    assert.equal(body.code, "NOT_FOUND");
  });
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
    kind: 0,
    charges: 1,
    maxPerLoadout: 1,
    rarity: 10,
    active: true,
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

test("GET /metadata/:id.json attributes carry Effect/Kind/Rarity/Charges/Max Per Loadout", async () => {
  await withHandler(
    {
      resolveSkill: async () => skillDefFixture({ effectType: "DOUBLE_CALL", rarity: 5, charges: 2, maxPerLoadout: 2 }),
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/metadata/2.json`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as { attributes: unknown };
      assert.deepEqual(body.attributes, [
        { trait_type: "Effect", value: "DOUBLE_CALL" },
        // The number that's the centerpiece of this skill's artwork; used by the
        // web app to display the art in the owner's same-numbered board cell.
        { trait_type: "Featured Number", value: 22 },
        { trait_type: "Kind", value: "Skill" },
        { trait_type: "Rarity", value: 5 },
        { trait_type: "Charges", value: 2 },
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

test("GET /metadata/:id.json is a 503 CHAIN_UNAVAILABLE when the chain can't be reached", async () => {
  await withHandler(
    {
      resolveSkill: async () => {
        throw chainUnavailable();
      },
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/metadata/1.json`);
      assert.equal(res.status, 503);
      const body = (await res.json()) as { ok: boolean; code?: string };
      assert.equal(body.ok, false);
      assert.equal(body.code, "CHAIN_UNAVAILABLE");
    },
  );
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
    playChallenge(shortBoard as unknown as Board, SERVER_DAY, dailyCallSequence(TEST_SALT, SERVER_DAY));
    assert.fail("playChallenge should have rejected a 3-cell board");
  } catch (err) {
    engineCode = (err as { code?: string }).code;
    engineMessage = (err as Error).message;
  }

  const { token } = await newAccount();
  const { status, body } = await post("/daily/play", { nickname: "Tester", board: shortBoard }, token);
  assert.equal(status, 400);
  assert.equal(body.ok, false);
  if (!body.ok) {
    assert.equal(body.code, engineCode);
    assert.equal(body.error, engineMessage);
  }
});

// -- Bingo Points (GET /points/me, GET /points/leaderboard, daily BP) --------

async function getAuthed(path: string, token: string): Promise<{ status: number; body: Envelope; headers: Headers }> {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: (await res.json()) as Envelope, headers: res.headers };
}

/** A wallet-linked account, the only kind that earns BP. */
async function linkedAccount(wallet: string): Promise<{ accountId: string; token: string }> {
  const account = await newAccount();
  await identityStore.linkWallet(account.accountId, wallet);
  return account;
}

const WALLET_A = `0x${"a".repeat(40)}`;
const WALLET_B = `0x${"b".repeat(40)}`;

test("GET /points/me without a valid token is 401 UNAUTHORIZED", async () => {
  for (const token of [undefined, "not-a-real-token"]) {
    const res = await fetch(`${baseUrl}/points/me`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
    assert.equal(res.status, 401);
    const body = (await res.json()) as Envelope;
    if (!body.ok) assert.equal(body.code, "UNAUTHORIZED");
  }
});

test("GET /points/me: a guest is not eligible, has no rank, and the response is never cached", async () => {
  const { token } = await newAccount();
  const { status, body, headers } = await getAuthed("/points/me", token);
  assert.equal(status, 200);
  if (!body.ok) throw new Error("unreachable");
  assert.deepEqual(body.data, {
    seasonId: "S1",
    seasonName: "Season 1",
    balance: 0,
    eligible: false,
    earnedToday: 0,
    dailyCap: 300,
  } satisfies PointsSummaryResponse);
  assert.equal(headers.get("cache-control"), "no-store");
});

test("POST /daily/play pays floor(score / 100) BP to a wallet-linked account, once, and none to a guest", async () => {
  const linked = await linkedAccount(WALLET_A);
  const guest = await newAccount();

  const first = await post("/daily/play", { nickname: "Linked", board: identityBoard() }, linked.token);
  if (!first.body.ok) throw new Error("unreachable");
  const expected = Math.min(10, Math.floor((first.body.data as { score: number }).score / 100));
  assert.ok(expected > 0);
  await post("/daily/play", { nickname: "Linked", board: identityBoard() }, linked.token); // repeat: alreadyPlayed
  await post("/daily/play", { nickname: "Guest", board: identityBoard() }, guest.token);

  const me = await getAuthed("/points/me", linked.token);
  if (!me.body.ok) throw new Error("unreachable");
  const summary = me.body.data as PointsSummaryResponse;
  assert.equal(summary.eligible, true);
  assert.equal(summary.balance, expected);
  assert.equal(summary.earnedToday, expected);
  assert.equal(summary.rank, 1);
  assert.equal(await pointsStore.seasonBalance(guest.accountId), 0);

  // GET /progression's seasonPoints is that same balance.
  const progression = await get(`/progression/${linked.accountId}`);
  if (!progression.body.ok) throw new Error("unreachable");
  assert.equal((progression.body.data as { seasonPoints: number }).seasonPoints, expected);
});

test("GET /points/leaderboard ranks wallet-linked balances and leaves guests out", async () => {
  const a = await linkedAccount(WALLET_A);
  const b = await linkedAccount(WALLET_B);
  const guest = await newAccount();
  await pointsStore.awardQuest({ accountId: a.accountId, questId: "q", periodKey: SERVER_DAY, seasonPoints: 5 });
  await pointsStore.awardQuest({ accountId: b.accountId, questId: "q", periodKey: SERVER_DAY, seasonPoints: 20 });
  await pointsStore.awardQuest({ accountId: guest.accountId, questId: "q", periodKey: SERVER_DAY, seasonPoints: 50 });

  const { status, body } = await get("/points/leaderboard");
  assert.equal(status, 200);
  if (!body.ok) throw new Error("unreachable");
  const board = body.data as PointsLeaderboardResponse;
  assert.equal(board.seasonId, "S1");
  assert.deepEqual(
    board.entries.map((e) => [e.rank, e.wallet, e.balance]),
    [
      [1, WALLET_B, 20],
      [2, WALLET_A, 5],
    ],
  );
  // Never played a match, so no nickname yet: a short wallet stands in.
  assert.equal(board.entries[0]!.nickname, "0xbbbb...bbbb");
});

test("a Daily-only wallet player is listed under the name they played the Daily with", async () => {
  const linked = await linkedAccount(WALLET_A);
  await post("/daily/play", { nickname: "Ella", board: identityBoard() }, linked.token);
  const { body } = await get("/points/leaderboard");
  if (!body.ok) throw new Error("unreachable");
  assert.equal((body.data as PointsLeaderboardResponse).entries[0]!.nickname, "Ella");
});

test("a banned account can't play the daily challenge (403 BANNED)", async () => {
  const banned = await newAccount();
  const store: typeof identityStore = { ...identityStore, isBanned: async (id) => id === banned.accountId };
  await withHandler({ identityStore: store, leaderboardStore, dailySalt: TEST_SALT, now: () => clock }, async (url) => {
    const res = await fetch(`${url}/daily/play`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${banned.token}` },
      body: JSON.stringify({ nickname: "Banned", board: identityBoard() }),
    });
    assert.equal(res.status, 403);
    const body = (await res.json()) as Envelope;
    if (!body.ok) assert.equal(body.code, "BANNED");
  });
  assert.deepEqual(await leaderboardStore.getPlayedDates(banned.accountId), []);
});

// -- transport robustness ---------------------------------------------------

/** Sends raw bytes and returns whatever comes back before the server closes or `ms` pass. */
async function rawRequest(url: string, request: string, ms = 1500): Promise<string> {
  const { hostname, port } = new URL(url);
  const socket = connect(Number(port), hostname);
  await once(socket, "connect");
  socket.write(request);
  let reply = "";
  socket.on("data", (chunk: Buffer) => (reply += chunk.toString("utf8")));
  await Promise.race([once(socket, "close"), new Promise((resolve) => setTimeout(resolve, ms))]);
  socket.destroy();
  return reply;
}

test("preflight answers may be reused for 2 hours; every answer varies on Origin", async () => {
  const res = await fetch(`${baseUrl}/points/me`, { method: "OPTIONS", headers: { origin: APP_ORIGIN } });
  assert.equal(res.headers.get("access-control-max-age"), "7200");
  assert.match((await fetch(`${baseUrl}/health`)).headers.get("vary") ?? "", /Origin/);
});

test("HEAD answers like GET without a body", async () => {
  const res = await fetch(`${baseUrl}/health`, { method: "HEAD" });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "");
});

test("a malformed absolute-form request target is a 400, not a 500", async () => {
  for (const target of ["http://[/", "http://%zz/health", "https://[x]/"]) {
    const reply = await rawRequest(baseUrl, `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.match(reply, /^HTTP\/1\.1 400 /, target);
  }
});

test("a client hanging up mid-body logs nothing and leaves the server healthy", async () => {
  const { token } = await newAccount();
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    const { hostname, port } = new URL(baseUrl);
    const socket = connect(Number(port), hostname);
    await once(socket, "connect");
    socket.write(
      `POST /daily/play HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\n` +
        `Content-Type: application/json\r\nContent-Length: 5000\r\n\r\n{"nickname":`,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    socket.destroy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await fetch(`${baseUrl}/health`)).status, 200);
  } finally {
    console.error = original;
  }
  assert.deepEqual(logged, []);
});

test("a request offering an upgrade (curl --http2) gets a normal answer next to Socket.IO", async () => {
  const server = createServer(
    { shouldUpgradeCallback: shouldUpgrade },
    createHttpHandler({ identityStore, leaderboardStore, dailySalt: TEST_SALT, now: () => clock }),
  );
  const io = new SocketIoServer(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const reply = await rawRequest(
      url,
      "GET /health HTTP/1.1\r\nHost: x\r\nConnection: Upgrade, HTTP2-Settings\r\nUpgrade: h2c\r\n" +
        "HTTP2-Settings: AAMAAABkAAQAoAAAAAIAAAAA\r\n\r\n",
      500,
    );
    assert.match(reply, /^HTTP\/1\.1 200 /);
  } finally {
    await io.close();
  }
});

test("BIN-95: GET /faucet/me is limited per network, an IPv6 /64 counting as one", async () => {
  const { token } = await newAccount();
  const view = (ip: string) =>
    fetch(`${baseUrl}/faucet/me`, { headers: { Authorization: `Bearer ${token}`, "x-forwarded-for": ip } });
  for (let i = 1; i <= 30; i++) assert.equal((await view(`2001:db8:9:9::${i}`)).status, 200, `read ${i}`);
  const limited = await view("2001:db8:9:9:ffff::1");
  assert.equal(limited.status, 429);
  assert.equal(((await limited.json()) as { code?: string }).code, "RATE_LIMITED");
  assert.equal((await view("203.0.113.9")).status, 200, "another network is unaffected");
});
