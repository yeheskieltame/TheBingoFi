/**
 * The Clubhouse over real sockets: a win posts a feed card everyone in the
 * Clubhouse receives, stamps toggle and broadcast, Plaza posting waits for a
 * finished match, and three reports hide a message. A socket opens the
 * Clubhouse (and hears its broadcasts) with feed:history or plaza:history.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";

import { BOARD_SIZE } from "@thebingofi/engine";
import type { ActivityEvent, MatchView } from "@thebingofi/protocol";
import { recordProgressionEvent } from "../api/progressionStore.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { createRealtimeServer, type RealtimeServerOptions } from "../realtime/server.ts";
import { createReferralStore } from "../referral/referralStore.ts";
import { CLUB_FEED_WINDOW_MS, createActivityStore } from "./activityStore.ts";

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
  // Fresh test accounts count as established: their wins post cards, their reports hide posts.
  createRealtimeServer(srv, {
    allowedOrigins: [ORIGIN],
    rng: () => 0,
    rateLimit: false,
    isEstablished: async () => true,
    ...opts,
  });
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

test("a PvP win posts a card to everyone in the Clubhouse, and stamps toggle and broadcast", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [host, guest, watcher, viewer] = [await connect(), await connect(), await connect(), await connect()];
    for (const socket of [watcher, viewer]) assert.ok((await emit(socket, "feed:history", {})).ok);
    const card = new Promise<ActivityEvent>((resolve) =>
      watcher.on("feed:event", (event: ActivityEvent) => event.data.kind === "match_won" && resolve(event)),
    );
    await playPvp(host, guest);
    const event = await card;
    assert.equal(event.nickname, "Host");
    assert.deepEqual(event.data, { kind: "match_won", opponents: ["Guest"], calls: 21, mode: "casual" });

    const history = await emit(watcher, "feed:history", {});
    assert.ok(history.ok && (history.events as { id: string }[]).some((e) => e.id === event.id));

    const broadcast = once<{ eventId: string; reactions: Record<string, number> }>(viewer, "feed:reaction");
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
    const [human, watcher] = [await connect(), await connect()];
    assert.ok((await emit(watcher, "feed:history", {})).ok);
    let cards = 0;
    watcher.on("feed:event", (event: ActivityEvent) => event.data.kind === "match_won" && cards++);
    const created = await emit(human, "room:createBot", { nickname: "Solo", level: 1 });
    assert.ok(created.ok);
    const ended = once(human, "match:ended");
    // Call whatever is open on our turn until the match ends. Listening before draft:submit: the
    // first match:state can arrive with its ack, and a missed first turn waits out the turn clock.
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
    assert.equal((await emit(human, "draft:submit", { numbers: board() })).ok, true);
    await ended;
    await emit(watcher, "club:list", {}); // a round trip, so a card would have arrived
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
    assert.ok((await emit(author, "plaza:history", {})).ok);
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

test("Clubhouse broadcasts reach only sockets that opened the Clubhouse, through either history", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [feedViewer, plazaViewer, player] = [await connect(), await connect(), await connect()];
    assert.ok((await emit(feedViewer, "feed:history", {})).ok);
    assert.ok((await emit(plazaViewer, "plaza:history", {})).ok);
    const heard = new Map<ClientSocket, string[]>();
    for (const socket of [feedViewer, plazaViewer, player]) {
      const events: string[] = [];
      heard.set(socket, events);
      for (const event of ["feed:event", "feed:reaction", "plaza:message", "plaza:hidden"]) {
        socket.on(event, () => events.push(event));
      }
    }
    const card = new Promise<ActivityEvent>((resolve) => feedViewer.once("feed:event", resolve));

    // The player (in a match or lobby, never in the Clubhouse) sets off all four broadcasts.
    assert.ok((await emit(player, "club:create", { name: "Quiet Ones", tag: "QT", nickname: "Player" })).ok);
    assert.ok((await emit(player, "feed:react", { eventId: (await card).id, stamp: "gg" })).ok);
    const sent = await emit(player, "plaza:send", { nickname: "Player", text: "hello all" });
    assert.ok(sent.ok);
    for (let i = 0; i < 3; i++) {
      const reporter = await connect();
      assert.ok((await emit(reporter, "identity:hello", {})).ok);
      assert.ok((await emit(reporter, "plaza:report", { messageId: (sent.message as { id: string }).id })).ok);
    }

    // A round trip that subscribes nobody, so every broadcast has arrived.
    for (const socket of heard.keys()) await emit(socket, "club:list", {});
    const all = ["feed:event", "feed:reaction", "plaza:message", "plaza:hidden"];
    assert.deepEqual(heard.get(feedViewer), all, "feed:history opens the Clubhouse");
    assert.deepEqual(heard.get(plazaViewer), all, "plaza:history opens it too");
    assert.deepEqual(heard.get(player), [], "a socket that never opened the Clubhouse hears none of it");
  });
});

test("taking a seat closes the Clubhouse: a socket in a room stops hearing its broadcasts", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [viewer, poster] = [await connect(), await connect()];
    assert.ok((await emit(viewer, "plaza:history", {})).ok);
    assert.ok((await emit(viewer, "room:create", { nickname: "Viewer" })).ok);
    const heard: string[] = [];
    viewer.on("plaza:message", () => heard.push("plaza:message"));
    assert.ok((await emit(poster, "plaza:send", { nickname: "Poster", text: "anyone?" })).ok);
    await emit(viewer, "club:list", {}); // a round trip, so a broadcast would have arrived
    assert.deepEqual(heard, []);
  });
});

test("a club feed only looks CLUB_FEED_WINDOW_MS back, so a quiet club never scans the whole history", async () => {
  const activity = createActivityStore(null);
  const now = Date.now();
  const day = 24 * 60 * 60_000;
  const old = now - CLUB_FEED_WINDOW_MS - day;
  const scope = { tag: "OLD", since: old - day, members: [{ accountId: "acct-quiet", joinedAt: old - day }] };
  await activity.add({ accountId: "acct-quiet", nickname: "Quiet", data: { kind: "level_up", level: 5 } }, old);
  await activity.add({ accountId: "acct-quiet", nickname: "Quiet", data: { kind: "level_up", level: 10 } }, now - day);
  const events = await activity.clubFeed(undefined, scope, now);
  assert.deepEqual(
    events.map((e) => e.data),
    [{ kind: "level_up", level: 10 }],
  );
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

/** identity:hello on a fresh socket; resolves to its account id. */
async function hello(socket: ClientSocket): Promise<string> {
  const res = await emit(socket, "identity:hello", {});
  if (!res.ok) throw new Error(res.error);
  return res.playerId as string;
}

test("a club's feed: its own club cards and members' cards since they joined, nothing about other clubs", async () => {
  const activity = createActivityStore(null);
  await withServer({ plazaMinMatches: 0, activityStore: activity }, async (connect) => {
    const [ann, ben] = [await connect(), await connect()];
    const [annId, benId] = [await hello(ann), await hello(ben)];
    const hourAgo = Date.now() - 3_600_000;
    await activity.add({ accountId: annId, nickname: "Ann", data: { kind: "level_up", level: 3 } }, hourAgo);
    await activity.add({ accountId: benId, nickname: "Ben", data: { kind: "club_joined", club: "Owls", tag: "OWL" } });

    const created = await emit(ann, "club:create", { name: "Bingo Bears", tag: "BEAR", nickname: "Ann" });
    assert.ok(created.ok);
    const clubId = (created.club as { id: string }).id;
    const joined = await emit(ben, "club:join", { clubId: clubId.toUpperCase(), nickname: "Ben" });
    assert.ok(joined.ok, "an upper-case id joins and gets the club back");
    await activity.add({ accountId: benId, nickname: "Ben", data: { kind: "level_up", level: 4 } });

    const describe = (events: unknown) =>
      (events as ActivityEvent[]).map((e) => `${e.nickname}:${e.data.kind}:${"tag" in e.data ? e.data.tag : ""}`);
    assert.deepEqual(describe(joined.events), ["Ann:club_joined:BEAR"]);
    const view = await emit(ann, "club:get", { clubId });
    assert.ok(view.ok);
    assert.deepEqual(describe(view.events), ["Ben:level_up:", "Ben:club_joined:BEAR", "Ann:club_joined:BEAR"]);

    assert.ok((await emit(ben, "club:leave", {})).ok);
    const after = await emit(ann, "club:get", { clubId });
    assert.ok(after.ok);
    assert.deepEqual(
      describe(after.events),
      ["Ben:club_joined:BEAR", "Ann:club_joined:BEAR"],
      "a leaver's club card stays",
    );
  });
});

test("a join/leave loop posts one club_joined card", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [owner, looper, watcher] = [await connect(), await connect(), await connect()];
    const created = await emit(owner, "club:create", { name: "Night Owls", tag: "OWL", nickname: "Owner" });
    assert.ok(created.ok);
    const clubId = (created.club as { id: string }).id;
    assert.ok((await emit(watcher, "feed:history", {})).ok);
    let cards = 0;
    watcher.on("feed:event", (event: ActivityEvent) => event.nickname === "Looper" && cards++);
    for (let i = 0; i < 5; i++) {
      assert.ok((await emit(looper, "club:join", { clubId, nickname: "Looper" })).ok);
      assert.ok((await emit(looper, "club:leave", {})).ok);
    }
    await emit(watcher, "feed:history", {}); // a round trip, so every broadcast has arrived
    assert.equal(cards, 1);
  });
});

test("Club Battle: a win over an opponent the pair already met 3 times today doesn't count (like BP)", async () => {
  await withServer({ plazaMinMatches: 0 }, async (connect) => {
    const [host, guest] = [await connect(), await connect()];
    const created = await emit(host, "club:create", { name: "Farmers", tag: "FARM", nickname: "Host" });
    assert.ok(created.ok);
    const clubId = (created.club as { id: string }).id;
    for (let i = 0; i < 4; i++) await playPvp(host, guest);
    const view = await emit(host, "club:get", { clubId });
    assert.ok(view.ok);
    const club = view.club as { score: number; goal: { progress: number } };
    assert.equal(club.score, 3);
    assert.equal(club.goal.progress, 3);
  });
});

test("referral:claim: stray spaces are trimmed first; a banned or already-playing account can't claim", async () => {
  const base = createIdentityStore(undefined);
  const banned = new Set<string>();
  const identity: IdentityStore = { ...base, isBanned: async (id) => banned.has(id) };
  const referrals = createReferralStore(null);
  await withServer({ identity, referralStore: referrals, botDelayMs: 0 }, async (connect) => {
    const referrer = await connect();
    const code = (await referrals.view(await hello(referrer))).code;

    const padded = await connect();
    await hello(padded);
    assert.deepEqual(await emit(padded, "referral:claim", { code: `     ${code}     ` }), {
      ok: true,
      result: "claimed",
    });

    const suspended = await connect();
    banned.add(await hello(suspended));
    const refused = await emit(suspended, "referral:claim", { code });
    assert.equal(!refused.ok && refused.code, "BANNED");

    const veteran = await connect();
    const veteranId = await hello(veteran);
    await recordProgressionEvent({ type: "match_played", playerId: veteranId }, []);
    assert.deepEqual(await emit(veteran, "referral:claim", { code }), { ok: true, result: "too_old" });
  });
});
