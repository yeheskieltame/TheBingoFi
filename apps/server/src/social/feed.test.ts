/**
 * The Clubhouse over real sockets: a win posts a feed card everyone receives,
 * stamps toggle and broadcast, Plaza posting waits for a finished match, and
 * three reports hide a message.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";

import { BOARD_SIZE } from "@thebingofi/engine";
import type { ActivityEvent, MatchView } from "@thebingofi/protocol";
import { createRealtimeServer, type RealtimeServerOptions } from "../realtime/server.ts";

type Ack = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string; code?: string };

const ORIGIN = "http://localhost:3000";

function emit(socket: ClientSocket, event: string, payload: unknown): Promise<Ack> {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function once<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, resolve));
}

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

/** Host vs guest, host wins on the 21st call (same script as realtime.test.ts's full game). */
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

test("a PvP win posts a card to everyone, and stamps toggle and broadcast", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [host, guest, watcher] = [await connect(), await connect(), await connect()];
    const card = new Promise<ActivityEvent>((resolve) =>
      watcher.on("feed:event", (event: ActivityEvent) => event.data.kind === "match_won" && resolve(event)),
    );
    await playPvp(host, guest);
    const event = await card;
    assert.equal(event.nickname, "Host");
    assert.deepEqual(event.data, { kind: "match_won", opponents: ["Guest"], calls: 21, mode: "casual" });

    const history = await emit(watcher, "feed:history", {});
    assert.ok(history.ok && (history.events as { id: string }[]).some((e) => e.id === event.id));

    const broadcast = once<{ eventId: string; reactions: Record<string, number> }>(host, "feed:reaction");
    const stamped = await emit(watcher, "feed:react", { eventId: event.id, stamp: "gg" });
    assert.ok(stamped.ok);
    assert.deepEqual(stamped.reactions, { gg: 1 });
    assert.deepEqual(stamped.mine, ["gg"]);
    assert.deepEqual((await broadcast).reactions, { gg: 1 });

    const unstamped = await emit(watcher, "feed:react", { eventId: event.id, stamp: "gg" });
    assert.ok(unstamped.ok);
    assert.deepEqual(unstamped.reactions, {});

    const bad = await emit(watcher, "feed:react", { eventId: event.id, stamp: "poop" });
    assert.equal(bad.ok, false);
  });
});

test("a VS Bot win below Lv5 posts no card", async () => {
  await withServer({ botDelayMs: 0 }, async (connect) => {
    const human = await connect();
    let cards = 0;
    human.on("feed:event", (event: ActivityEvent) => event.data.kind === "match_won" && cards++);
    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 1 });
    assert.ok(created.ok);
    const ended = once(human, "match:ended");
    assert.equal((await emit(human, "draft:submit", { numbers: board() })).ok, true);
    // Call whatever is open on our turn until the match ends.
    human.on("match:state", (view: MatchView) => {
      if (view.status !== "in_progress" || view.currentTurnPlayerId !== created.playerId) return;
      const taken = new Set<number>([
        ...view.calledNumbers,
        ...(view.lockedNumbers ?? []),
        ...(view.reservedNumbers ?? []),
      ]);
      const n = board().find((x) => !taken.has(x));
      if (n) void emit(human, "match:call", { number: n });
    });
    await ended;
    assert.equal(cards, 0);
  });
});

test("Plaza posting waits for a finished match", async () => {
  await withServer({}, async (connect) => {
    const fresh = await connect();
    const res = await emit(fresh, "plaza:send", { nickname: "New", text: "hi all" });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "PLAY_FIRST");
  });
});

test("three distinct reports hide a Plaza message for everyone", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const author = await connect();
    const sent = await emit(author, "plaza:send", { nickname: "Troll", text: "you all are shit" });
    assert.ok(sent.ok);
    const message = sent.message as { id: string; text: string };
    assert.equal(message.text, "you all are ****", "the word filter masks it on the way in");

    const hidden = once<{ messageId: string }>(author, "plaza:hidden");
    const reporters = [await connect(), await connect(), await connect()];
    for (const reporter of reporters) assert.ok((await emit(reporter, "identity:hello", {})).ok);
    const results = [];
    for (const reporter of reporters) results.push(await emit(reporter, "plaza:report", { messageId: message.id }));
    assert.deepEqual(
      results.map((r) => r.ok && r.hidden),
      [false, false, true],
    );
    assert.equal((await hidden).messageId, message.id);
    const history = await emit(author, "plaza:history", {});
    assert.ok(history.ok && (history.messages as { id: string }[]).every((m) => m.id !== message.id));

    const again = await emit(reporters[0]!, "plaza:report", { messageId: message.id });
    assert.equal(again.ok, false, "a hidden message can't be reported again");
  });
});

test("clubs over sockets: found, join, a PvP win counts for the club, and the club feed shows its members", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [host, guest] = [await connect(), await connect()];
    const created = await emit(host, "club:create", { name: "Bingo Bears", tag: "bear", nickname: "Host" });
    assert.ok(created.ok, JSON.stringify(created));
    const clubId = (created.club as { id: string }).id;
    assert.equal((created.club as { tag: string }).tag, "BEAR");

    const taken = await emit(guest, "club:create", { name: "bingo bears", tag: "BB", nickname: "Guest" });
    assert.equal(!taken.ok && taken.code, "CLUB_NAME_TAKEN");
    assert.ok((await emit(guest, "club:join", { clubId, nickname: "Guest" })).ok);

    await playPvp(host, guest);
    const view = await emit(guest, "club:get", { clubId });
    assert.ok(view.ok);
    const club = view.club as { goal: { progress: number }; roster: { nickname: string; wins: number; me: boolean }[] };
    assert.equal(club.goal.progress, 1);
    assert.deepEqual(
      club.roster.map((m) => [m.nickname, m.wins, m.me]),
      [
        ["Host", 1, false],
        ["Guest", 0, true],
      ],
    );
    const kinds = (view.events as { data: { kind: string } }[]).map((e) => e.data.kind);
    assert.ok(kinds.includes("club_joined") && kinds.includes("match_won"), kinds.join());

    const list = await emit(guest, "club:list", {});
    assert.ok(list.ok);
    assert.equal(list.mine, clubId);
    assert.deepEqual(
      (list.clubs as { tag: string; score: number }[]).map((c) => [c.tag, c.score]),
      [["BEAR", 1]],
    );

    assert.ok((await emit(guest, "club:leave", {})).ok);
    const after = await emit(guest, "club:list", {});
    assert.ok(after.ok && after.mine === undefined);
  });
});
