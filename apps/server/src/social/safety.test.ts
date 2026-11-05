/**
 * Clubhouse safety over real sockets: every place that takes a display name
 * applies social/nickname.ts's rule, Plaza posts carry the name the account
 * plays under, reporting is gated like posting, made-up result cards don't pay
 * the share quest, and feed paging/stamps take canonical ids.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";

import { BOARD_SIZE, EngineError } from "@thebingofi/engine";
import { createActivityStore, FEED_PAGE, parseFeedCursor } from "./activityStore.ts";
import { validateClubName, validateClubTag } from "./clubStore.ts";
import { createRealtimeServer, type RealtimeServerOptions } from "../realtime/server.ts";

type Ack = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string; code?: string };

const ORIGIN = "http://localhost:3000";

function emit(socket: ClientSocket, event: string, payload: unknown): Promise<Ack> {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function once<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, resolve));
}

const codeOf = (ack: Ack) => (ack.ok ? "ok" : ack.code);

async function withServer(opts: RealtimeServerOptions, body: (connect: () => Promise<ClientSocket>) => Promise<void>) {
  const srv = createServer();
  createRealtimeServer(srv, { allowedOrigins: [ORIGIN], rng: () => 0, rateLimit: false, ...opts });
  await new Promise<void>((resolve) => srv.listen(0, resolve));
  const port = (srv.address() as AddressInfo).port;
  const sockets: ClientSocket[] = [];
  const connect = () =>
    new Promise<ClientSocket>((resolve, reject) => {
      const socket = ioClient(`http://localhost:${port}`, {
        forceNew: true,
        reconnection: false,
        extraHeaders: { origin: ORIGIN },
      });
      sockets.push(socket);
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", reject);
    });
  try {
    await body(connect);
  } finally {
    for (const socket of sockets) socket.disconnect();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

const board = () => Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
const shifted = () => Array.from({ length: BOARD_SIZE }, (_, i) => ((i + 1) % BOARD_SIZE) + 1);

/** Host ("Host") vs guest ("Guest"), host wins on the 21st call. */
async function playPvp(host: ClientSocket, guest: ClientSocket): Promise<void> {
  const created = await emit(host, "room:create", { nickname: "Host" });
  if (!created.ok) throw new Error(created.error);
  assert.equal((await emit(guest, "room:join", { code: created.code, nickname: "Guest" })).ok, true);
  assert.equal((await emit(host, "draft:start", {})).ok, true);
  assert.equal((await emit(host, "draft:submit", { numbers: board() })).ok, true);
  const started = once(host, "match:state");
  assert.equal((await emit(guest, "draft:submit", { numbers: shifted() })).ok, true);
  await started;
  const ended = once(host, "match:ended");
  for (let n = 1; n <= 21; n++) assert.equal((await emit(n % 2 ? host : guest, "match:call", { number: n })).ok, true);
  await ended;
}

test("every seat-taking event refuses NUL, invisible, reserved and blocked nicknames", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const socket = await connect();
    const bad = ["Theo\u{0}", "\u{200B}\u{200B}", "\u{3164}", "\u{202E}iw_sacuL", "Eve\n<b>", "Bot Lv10", "fuck_you"];
    for (const nickname of bad) {
      assert.equal(codeOf(await emit(socket, "room:create", { nickname })), "INVALID_NICKNAME", nickname);
      assert.equal(codeOf(await emit(socket, "room:quick", { nickname, size: 2 })), "INVALID_NICKNAME", nickname);
      assert.equal(codeOf(await emit(socket, "room:createBot", { nickname, level: 3 })), "INVALID_NICKNAME", nickname);
      assert.equal(codeOf(await emit(socket, "room:join", { code: "ABCDE", nickname })), "INVALID_NICKNAME", nickname);
      const club = await emit(socket, "club:create", { name: "Bingo Bears", tag: "BB", nickname });
      assert.equal(codeOf(club), "INVALID_NICKNAME", nickname);
    }
  });
});

test("a Plaza post carries the name its account plays under, not the payload's", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [host, guest] = [await connect(), await connect()];
    await playPvp(host, guest);
    const sent = await emit(host, "plaza:send", { nickname: "Guest", text: "I quit, this game is rigged" });
    assert.ok(sent.ok, JSON.stringify(sent));
    assert.equal((sent.message as { nickname: string }).nickname, "Host");
  });
});

test("reporting needs an account with a finished match, and never mints one", async () => {
  await withServer({}, async (connect) => {
    const [host, guest] = [await connect(), await connect()];
    await playPvp(host, guest);
    const sent = await emit(host, "plaza:send", { nickname: "Host", text: "gm all" });
    assert.ok(sent.ok, JSON.stringify(sent));
    const messageId = (sent.message as { id: string }).id;

    const helloLess = await connect();
    assert.equal(codeOf(await emit(helloLess, "plaza:report", { messageId })), "PLAY_FIRST");
    const fresh = await connect();
    assert.ok((await emit(fresh, "identity:hello", {})).ok);
    assert.equal(codeOf(await emit(fresh, "plaza:report", { messageId })), "PLAY_FIRST");
    assert.equal(
      codeOf(await emit(guest, "plaza:report", { messageId })),
      "ok",
      "a player who finished a match may report",
    );
  });
});

test("the Plaza rate limit holds across two sockets of one account", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [a, b] = [await connect(), await connect()];
    const hello = await emit(a, "identity:hello", {});
    assert.ok(hello.ok);
    assert.ok((await emit(b, "identity:hello", { token: hello.token })).ok);
    assert.equal(codeOf(await emit(a, "plaza:send", { nickname: "Alice", text: "one" })), "ok");
    assert.equal(codeOf(await emit(b, "plaza:send", { nickname: "Alice", text: "two" })), "RATE_LIMITED");
  });
});

test("only a card of the sender's own last match completes the share quest", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [host, guest] = [await connect(), await connect()];
    const completed: string[] = [];
    host.on("quest:completed", ({ questId }: { questId: string }) => completed.push(`host:${questId}`));
    guest.on("quest:completed", ({ questId }: { questId: string }) => completed.push(`guest:${questId}`));
    await playPvp(host, guest);

    // No board completes 12 lines in one call: refused outright.
    const impossible = { kind: "result", won: true, lines: 12, calls: 1, opponent: "Bot Lv10" };
    const refused = await emit(host, "plaza:send", { nickname: "Host", text: "ez", attachment: impossible });
    assert.equal(codeOf(refused), "INVALID_ATTACHMENT");
    // The real won and calls, but not the real line count: posted, yet no quest.
    const inflated = { kind: "result", won: true, lines: 1, calls: 21, opponent: "Guest" };
    assert.ok((await emit(host, "plaza:send", { nickname: "Host", text: "ez", attachment: inflated })).ok);
    const shared = new Promise<void>((resolve) =>
      guest.on("quest:completed", ({ questId }: { questId: string }) => questId === "daily_share_result" && resolve()),
    );
    const real = { kind: "result", won: false, lines: 6, calls: 21, opponent: "Host" }; // BINGO too, lost on turn order
    assert.ok((await emit(guest, "plaza:send", { nickname: "Guest", text: "gg", attachment: real })).ok);
    await shared;
    assert.ok(!completed.includes("host:daily_share_result"), completed.join());
  });
});

test("feed:history: an out-of-range or malformed cursor is INVALID_PAYLOAD, not INTERNAL", async () => {
  await withServer({}, async (connect) => {
    const socket = await connect();
    for (const cursor of [{ before: 1e20 }, { before: -1e20 }, { before: 8_640_000_000_000_001 }, { before: "x" }]) {
      assert.equal(codeOf(await emit(socket, "feed:history", cursor)), "INVALID_PAYLOAD", JSON.stringify(cursor));
    }
    assert.equal(
      codeOf(await emit(socket, "feed:history", { before: Date.now(), beforeId: "nope" })),
      "INVALID_PAYLOAD",
    );
    assert.equal(codeOf(await emit(socket, "feed:history", {})), "ok");
    // Older than any card but still a JS date: an empty page.
    const ancient = await emit(socket, "feed:history", { before: -8.64e15 });
    assert.deepEqual(ancient, { ok: true, events: [] });
  });
});

test("a feed cursor older than any card is clamped into the range Postgres can store", () => {
  // timestamptz starts at 4713 BC (about -2.1e14 ms); a JS date reaches -8.64e15.
  for (const before of [-8.64e15, -210_870_000_000_000, -1]) {
    const cursor = parseFeedCursor({ before, beforeId: "00000000-0000-4000-8000-000000000000" });
    assert.ok(cursor.before !== undefined && cursor.before >= 0, `${before} -> ${cursor.before}`);
    assert.equal(cursor.beforeId, "00000000-0000-4000-8000-000000000000");
  }
  const now = Date.now();
  assert.deepEqual(parseFeedCursor({ before: now }), { before: now }, "a real time is kept as it is");
});

test("feed paging with (before, beforeId) returns every card, even many in one millisecond", async () => {
  const activity = createActivityStore(null);
  const ids = new Set<string>();
  for (let i = 0; i < FEED_PAGE + 7; i++) {
    const card = await activity.add(
      { accountId: "a", nickname: "Ann", data: { kind: "level_up", level: i + 2 } },
      5000,
    );
    ids.add(card.id);
  }
  const seen = new Set<string>();
  let page = await activity.list(undefined);
  while (page.length > 0) {
    for (const card of page) seen.add(card.id);
    const last = page.at(-1)!;
    page = await activity.list(undefined, last.at, undefined, last.id);
  }
  assert.deepEqual([...seen].sort(), [...ids].sort());
});

test("a stamp sent with an upper-case card id answers (and broadcasts) the stored id", async () => {
  const activity = createActivityStore(null);
  const card = await activity.add({ accountId: "a", nickname: "Ann", data: { kind: "level_up", level: 2 } });
  const stamped = await activity.react(card.id.toUpperCase(), "b", "gg");
  assert.equal(stamped?.eventId, card.id);
  assert.deepEqual(stamped?.reactions, { gg: 1 });
});

test("club names: no blank-looking letters, look-alike scripts, full-width copies or dodged slurs", () => {
  const refused = (fn: () => unknown) =>
    assert.throws(fn, (err: unknown) => err instanceof EngineError && err.code === "INVALID_CLUB_NAME");
  for (const name of [
    "\u{3164}\u{3164}\u{3164}",
    "\u{115F}\u{115F}\u{115F}",
    "Mapo Night Owls\u{3164}",
    "Map\u{43E} Night Owls",
    "nigger_squad",
    "Fuck_Club",
    "Fuck2026",
    "FuckClub",
    "씨 발 클럽",
    "ni99er",
    "kike club",
    "Rape Club",
    "kill yourself",
    "\u{3148}\u{AC19}\u{C740} 클럽",
    "Official Admin",
    "운영팀 클럽",
  ]) {
    refused(() => validateClubName(name));
  }
  assert.equal(validateClubName("Admiral Club"), "Admiral Club");
  assert.equal(
    validateClubName("\u{FF2D}\u{FF41}\u{FF50}\u{FF4F} Night Owls"),
    "Mapo Night Owls",
    "full-width folds, so it's taken",
  );
  assert.equal(validateClubName("신규 출시발표 클럽"), "신규 출시발표 클럽");
  refused(() => validateClubTag("FUK"));
  assert.equal(validateClubTag("dick"), "DICK", "a name, not a slur");
});
