/**
 * Rooms and sessions over real sockets: reconnects, account switches, bans
 * and Play Again. Each test runs its own realtime server (see withServer).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

import { getProgression } from "../api/progressionStore.ts";
import { createIdentityStore, type IdentityStore } from "../identity/identity.ts";
import { createPointsStore, type PointsStore } from "../points/pointsStore.ts";
import { createRealtimeServer, type RealtimeServerOptions } from "./server.ts";

type AckResponse = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string; code?: string };

const TEST_ORIGIN = "http://localhost:3000";

const identityBoard = (): number[] => Array.from({ length: 25 }, (_, i) => i + 1);
const shiftedBoard = (): number[] => Array.from({ length: 25 }, (_, i) => ((i + 1) % 25) + 1);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function emit(socket: ClientSocket, event: string, payload: unknown): Promise<AckResponse> {
  return new Promise((resolve) => socket.emit(event, payload, (res: AckResponse) => resolve(res)));
}

function waitFor<T>(socket: ClientSocket, event: string, match: (payload: T) => boolean = () => true): Promise<T> {
  return new Promise((resolve) => {
    const on = (payload: T) => {
      if (!match(payload)) return;
      socket.off(event, on);
      resolve(payload);
    };
    socket.on(event, on);
  });
}

async function hello(socket: ClientSocket, token?: string): Promise<{ accountId: string; token: string }> {
  const res = await emit(socket, "identity:hello", token ? { token } : {});
  if (!res.ok) throw new Error(`identity:hello failed: ${res.error}`);
  return { accountId: res.playerId as string, token: res.token as string };
}

async function linkWallet(socket: ClientSocket, account: PrivateKeyAccount): Promise<AckResponse> {
  const nonce = await emit(socket, "wallet:nonce", { address: account.address, purpose: "link" });
  if (!nonce.ok) throw new Error(nonce.error);
  const message = nonce.message as string;
  return emit(socket, "wallet:link", { message, signature: await account.signMessage({ message }) });
}

async function loginWithWallet(socket: ClientSocket, account: PrivateKeyAccount): Promise<AckResponse> {
  const nonce = await emit(socket, "wallet:nonce", { address: account.address, purpose: "login" });
  if (!nonce.ok) throw new Error(nonce.error);
  const message = nonce.message as string;
  return emit(socket, "wallet:login", { message, signature: await account.signMessage({ message }) });
}

type Connect = (headers?: Record<string, string>) => Promise<ClientSocket>;

async function withServer(opts: RealtimeServerOptions, body: (connect: Connect) => Promise<void>): Promise<void> {
  const srv = createServer();
  createRealtimeServer(srv, {
    allowedOrigins: [TEST_ORIGIN],
    signatureVerifier: {
      verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
    },
    rng: () => 0,
    rateLimit: false,
    plazaMinMatches: 0,
    ...opts,
  });
  await new Promise<void>((resolve) => srv.listen(0, resolve));
  const port = (srv.address() as AddressInfo).port;
  const sockets: ClientSocket[] = [];
  const connect: Connect = (headers = {}) =>
    new Promise((resolve, reject) => {
      const socket = ioClient(`http://localhost:${port}`, {
        reconnection: false,
        forceNew: true,
        extraHeaders: { origin: TEST_ORIGIN, ...headers },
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

/** Host and guest in a started casual code-room match; the host calls first. */
async function startedMatch(connect: Connect) {
  const host = await connect();
  const guest = await connect();
  const hostAccount = await hello(host);
  const guestAccount = await hello(guest);
  const created = await emit(host, "room:create", { nickname: "Host" });
  if (!created.ok) throw new Error(created.error);
  const code = created.code as string;
  const joined = await emit(guest, "room:join", { code, nickname: "Guest" });
  if (!joined.ok) throw new Error(joined.error);
  await emit(host, "draft:start", {});
  await emit(host, "draft:submit", { numbers: identityBoard() });
  const started = waitFor(guest, "match:state");
  await emit(guest, "draft:submit", { numbers: shiftedBoard() });
  await started;
  return {
    host,
    guest,
    code,
    hostId: created.playerId as string,
    guestId: joined.playerId as string,
    hostAccount,
    guestAccount,
  };
}

/** Plays the deterministic 1..21 script (identity vs shifted boards): the host wins on 21. */
async function playToHostWin(host: ClientSocket, guest: ClientSocket): Promise<void> {
  for (let n = 1; n <= 21; n++) {
    assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true, `call ${n}`);
  }
}

test(
  "a player dropped mid-draft who comes back after the room fell back to its lobby can resume, then play again",
  { timeout: 15_000 },
  async () => {
    await withServer({ reconnectGraceMs: 300 }, async (connect) => {
      const [a, b, c] = [await connect(), await connect(), await connect()];
      const aAccount = await hello(a);
      // A code room: a Quick Match draft drops a disconnected seat at once instead.
      const created = await emit(a, "room:create", { nickname: "A" });
      if (!created.ok) throw new Error(created.error);
      for (const [socket, name] of [
        [b, "B"],
        [c, "C"],
      ] as const) {
        assert.equal((await emit(socket, "room:join", { code: created.code, nickname: name })).ok, true);
      }
      assert.equal((await emit(a, "draft:start", {})).ok, true);
      a.disconnect();
      await sleep(20);
      await emit(b, "room:leave", {});
      await emit(c, "room:leave", {});

      const back = await connect();
      await hello(back, aAccount.token);
      const resumed = await emit(back, "room:resume", {});
      assert.equal(resumed.ok, true, JSON.stringify(resumed));
      if (resumed.ok) assert.equal((resumed.view as { phase: string }).phase, "lobby");

      // Gone again past the grace: the seat is dropped, never a lock-out.
      back.disconnect();
      await sleep(450);
      const later = await connect();
      await hello(later, aAccount.token);
      assert.equal((await emit(later, "room:resume", {})).ok, false);
      assert.equal((await emit(later, "room:quick", { nickname: "A", size: 3 })).ok, true);
    });
  },
);

interface SeatsView {
  hostId: string;
  players: { playerId: string; connected: boolean }[];
}

test(
  "a host who reloads the lobby comes back as host; away past the grace, host passes on",
  { timeout: 15_000 },
  async () => {
    await withServer({ reconnectGraceMs: 300 }, async (connect) => {
      const [host, guest] = [await connect(), await connect()];
      const hostAccount = await hello(host);
      await hello(guest);
      const created = await emit(host, "room:create", { nickname: "Host" });
      if (!created.ok) throw new Error(created.error);
      const hostSeat = created.playerId as string;
      const joined = await emit(guest, "room:join", { code: created.code, nickname: "Guest" });
      if (!joined.ok) throw new Error(joined.error);

      // The reload: the old socket drops, a new one says hello with the same token and resumes.
      const away = waitFor<SeatsView>(guest, "room:state", (view) => view.players.some((p) => !p.connected));
      host.disconnect();
      assert.equal((await away).hostId, hostSeat, "the guest is not made host while the host reloads");
      const back = await connect();
      await hello(back, hostAccount.token);
      const resumed = await emit(back, "room:resume", {});
      if (!resumed.ok) throw new Error(resumed.error);
      assert.equal(resumed.playerId, hostSeat);
      assert.equal((resumed.view as SeatsView).hostId, hostSeat, "same account, same seat, still host");

      // Gone for good: once the grace runs out the seat goes and the guest hosts.
      const handedOver = waitFor<SeatsView>(guest, "room:state", (view) => view.players.length === 1);
      back.disconnect();
      assert.equal((await handedOver).hostId, joined.playerId);
      assert.equal((await emit(guest, "draft:start", {})).code, "NOT_ENOUGH_PLAYERS", "the guest is host now");
    });
  },
);

test(
  "a waiting Quick Match player who drops frees the seat at once (never a ghost that fills the room) and queues again",
  { timeout: 15_000 },
  async () => {
    await withServer({}, async (connect) => {
      const [a, b] = [await connect(), await connect()];
      const aAccount = await hello(a);
      const queued = await emit(a, "room:quick", { nickname: "A", size: 3 });
      if (!queued.ok) throw new Error(queued.error);
      assert.equal((await emit(b, "room:quick", { nickname: "B", size: 3 })).code, queued.code);
      const freed = waitFor<SeatsView>(b, "room:state", (view) => view.players.length === 1);
      a.disconnect();
      await freed;

      const c = await connect();
      const joined = await emit(c, "room:quick", { nickname: "C", size: 3 });
      if (!joined.ok) throw new Error(joined.error);
      assert.equal(joined.code, queued.code);
      assert.equal((joined.view as { phase: string }).phase, "lobby", "two of three present: still waiting");

      // Back after a blip: nothing to resume, the player just queues again.
      const back = await connect();
      await hello(back, aAccount.token);
      assert.equal((await emit(back, "room:resume", {})).ok, false);
      const again = await emit(back, "room:quick", { nickname: "A", size: 3 });
      if (!again.ok) throw new Error(again.error);
      assert.equal(again.code, queued.code, "the same waiting room, which is now full");
      assert.equal((again.view as { phase: string }).phase, "draft");
    });
  },
);

test(
  "a room whose only seat is a dropped player is neither listed nor offered to Quick Match",
  { timeout: 15_000 },
  async () => {
    await withServer({}, async (connect) => {
      // A drops mid-draft, B leaves: the room falls back to a lobby holding only A's dropped seat.
      const [ghost, other] = [await connect(), await connect()];
      const queued = await emit(ghost, "room:quick", { nickname: "Ghost", size: 2 });
      if (!queued.ok) throw new Error(queued.error);
      await emit(other, "room:quick", { nickname: "Other", size: 2 });
      ghost.disconnect();
      await sleep(20);
      await emit(other, "room:leave", {});

      const visitor = await connect();
      const list = await emit(visitor, "room:list", {});
      assert.ok(list.ok);
      if (list.ok) assert.ok(!(list.rooms as { code: string }[]).some((room) => room.code === queued.code));
      const matched = await emit(visitor, "room:quick", { nickname: "Visitor", size: 2 });
      assert.ok(matched.ok);
      if (matched.ok) assert.notEqual(matched.code, queued.code);
    });
  },
);

test(
  "identity:hello can't switch a seated socket's account mid-match; after the match it can",
  { timeout: 15_000 },
  async () => {
    await withServer({}, async (connect) => {
      const { host, guest, hostAccount } = await startedMatch(connect);
      const other = await hello(await connect());

      for (const payload of [{ token: other.token }, {}]) {
        const res = await emit(host, "identity:hello", payload);
        assert.equal(res.ok, false);
        if (!res.ok) assert.equal(res.code, "ALREADY_IN_ROOM");
      }
      const same = await emit(host, "identity:hello", { token: hostAccount.token });
      assert.ok(same.ok && same.playerId === hostAccount.accountId);

      await playToHostWin(host, guest);
      await sleep(20);
      assert.equal((await getProgression(hostAccount.accountId)).matchesPlayed, 1);
      assert.equal((await getProgression(other.accountId)).matchesPlayed, 0);

      // Finished: the switch goes through and the old room is let go.
      const switched = await emit(host, "identity:hello", { token: other.token });
      assert.ok(switched.ok && switched.playerId === other.accountId);
      assert.equal((await emit(host, "room:rematch", {})).ok, false);
    });
  },
);

test("wallet:login works on the results screen without leaving the room first", { timeout: 15_000 }, async () => {
  const identity = createIdentityStore(undefined);
  await withServer({ identity }, async (connect) => {
    const wallet = privateKeyToAccount(generatePrivateKey());
    const owner = await connect();
    await hello(owner);
    assert.equal((await linkWallet(owner, wallet)).ok, true);
    owner.disconnect();

    const { host, guest } = await startedMatch(connect);
    await playToHostWin(host, guest);
    const login = await loginWithWallet(host, wallet);
    assert.equal(login.ok, true, JSON.stringify(login));
  });
});

test("wallet:link from another tab of the same account reaches the seat", { timeout: 15_000 }, async () => {
  await withServer({}, async (connect) => {
    const { host, guest, guestAccount } = await startedMatch(connect);
    const tab = await connect();
    await hello(tab, guestAccount.token);
    const wallet = privateKeyToAccount(generatePrivateKey());
    const seen = waitFor<{ players: { nickname: string; wallet?: string }[] }>(host, "room:state", (view) =>
      view.players.some((p) => p.nickname === "Guest" && p.wallet !== undefined),
    );
    assert.equal((await linkWallet(tab, wallet)).ok, true);
    const view = await seen;
    assert.equal(view.players.find((p) => p.nickname === "Guest")?.wallet, wallet.address.toLowerCase());
    void guest;
  });
});

test("closing the tab during a VS Bot draft closes the room: no match, no loss", { timeout: 15_000 }, async () => {
  await withServer({ draftTimeoutMs: 60, reconnectGraceMs: 150 }, async (connect) => {
    const human = await connect();
    const { accountId, token } = await hello(human);
    assert.equal((await emit(human, "room:createBot", { nickname: "Solo", level: 3 })).ok, true);
    human.disconnect();
    // The draft clock starts no match without the human; the grace then closes the room.
    await sleep(300);
    assert.equal((await getProgression(accountId)).matchesPlayed, 0);

    const back = await connect();
    await hello(back, token);
    assert.equal((await emit(back, "room:resume", {})).ok, false, "the room is gone");
    assert.equal((await emit(back, "room:createBot", { nickname: "Solo", level: 3 })).ok, true);
  });
});

test(
  "a friend who drops just before the draft clock keeps the grace: they get a board and resume into the match",
  { timeout: 15_000 },
  async () => {
    await withServer({ draftTimeoutMs: 80, reconnectGraceMs: 2_000 }, async (connect) => {
      const host = await connect();
      const guest = await connect();
      await hello(host);
      const guestAccount = await hello(guest);
      const created = await emit(host, "room:create", { nickname: "Host" });
      if (!created.ok) throw new Error(created.error);
      await emit(guest, "room:join", { code: created.code, nickname: "Guest" });
      await emit(host, "draft:start", {});
      await emit(host, "draft:submit", { numbers: identityBoard() });
      const started = waitFor<{ status: string }>(host, "match:state");
      guest.disconnect();
      assert.equal((await started).status, "in_progress");

      const back = await connect();
      await hello(back, guestAccount.token);
      const state = waitFor<{ status: string; board?: number[] }>(back, "match:state");
      const resumed = await emit(back, "room:resume", {});
      assert.equal(resumed.ok, true, JSON.stringify(resumed));
      assert.equal((await state).board?.length, 25, "the clock arranged a board for the away seat");
    });
  },
);

test(
  "a stranger who drops in a Quick Match draft frees the survivor at once: back to the queue, no match",
  { timeout: 15_000 },
  async () => {
    await withServer({ draftTimeoutMs: 60_000, reconnectGraceMs: 60_000 }, async (connect) => {
      const [a, b] = [await connect(), await connect()];
      assert.equal((await emit(a, "room:quick", { nickname: "A", size: 2 })).ok, true);
      const filled = await emit(b, "room:quick", { nickname: "B", size: 2 });
      assert.ok(filled.ok && (filled.view as { phase: string }).phase === "draft");
      await emit(b, "draft:submit", { numbers: identityBoard() });
      const lobby = waitFor<{ phase: string; players: unknown[] }>(b, "room:state", (view) => view.phase === "lobby");
      a.disconnect();
      assert.equal((await lobby).players.length, 1, "no 60 s wait on the draft clock");
    });
  },
);

test(
  "a banned player can't rematch, start or submit a draft, and is dropped from the next draft",
  { timeout: 15_000 },
  async () => {
    const base = createIdentityStore(undefined);
    const banned = new Set<string>();
    const identity: IdentityStore = { ...base, isBanned: async (id) => banned.has(id) };
    await withServer({ identity }, async (connect) => {
      const { host, guest, code, hostAccount, guestAccount } = await startedMatch(connect);
      await playToHostWin(host, guest);

      banned.add(hostAccount.accountId);
      const refused = await emit(host, "room:rematch", {});
      assert.equal(refused.ok, false);
      if (!refused.ok) assert.equal(refused.code, "BANNED");

      // The guest brings the room back; a seat banned meanwhile is dropped at draft:start.
      banned.delete(hostAccount.accountId);
      assert.equal((await emit(guest, "room:rematch", {})).ok, true);
      const third = await connect();
      const thirdAccount = await hello(third);
      assert.equal((await emit(third, "room:join", { code, nickname: "Third" })).ok, true);
      banned.add(guestAccount.accountId);
      const start = await emit(host, "draft:start", {});
      assert.equal(start.ok, true);
      if (start.ok) {
        const seats = (start.view as { players: { nickname: string }[] }).players.map((p) => p.nickname);
        assert.deepEqual(seats, ["Host", "Third"]);
      }

      // Banned mid-draft: the board is refused and the seat goes.
      banned.add(thirdAccount.accountId);
      const submit = await emit(third, "draft:submit", { numbers: shiftedBoard() });
      assert.equal(submit.ok, false);
      if (!submit.ok) assert.equal(submit.code, "BANNED");
      assert.equal((await emit(third, "draft:submit", { numbers: shiftedBoard() })).ok, false);
    });
  },
);

test(
  "match:ended waits for the winning call's played tally, even when an earlier call's writes finish later",
  { timeout: 15_000 },
  async () => {
    const identity = createIdentityStore(undefined);
    const base = createPointsStore(identity, undefined);
    // Every quest event asks for the season before it writes anything: a queued gate holds that event.
    const gates: Promise<void>[] = [];
    const pointsStore: PointsStore = {
      ...base,
      currentSeasonId: async () => {
        await gates.shift();
        return base.currentSeasonId();
      },
    };
    await withServer({ identity, pointsStore, plazaMinMatches: 1 }, async (connect) => {
      const { host, guest } = await startedMatch(connect);
      for (let n = 1; n <= 19; n++) {
        assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true, `call ${n}`);
      }
      // The first match's result screen: the player posts the moment match:ended lands.
      const posted = new Promise<AckResponse>((resolve) =>
        host.once("match:ended", () => void emit(host, "plaza:send", { nickname: "Host", text: "gg" }).then(resolve)),
      );
      let releaseLine = () => {};
      let releaseWin = () => {};
      gates.push(new Promise((resolve) => (releaseLine = resolve)), new Promise((resolve) => (releaseWin = resolve)));
      // Call 20 completes a line (one event, held by the first gate); call 21 wins while it is still held.
      assert.equal((await emit(guest, "match:call", { number: 20 })).ok, true);
      assert.equal((await emit(host, "match:call", { number: 21 })).ok, true);
      // Call 20's writes finish first, then that handler sees a finished match; the win's tally is still held.
      releaseLine();
      await sleep(100);
      releaseWin();
      const res = await posted;
      assert.equal(res.ok, true, `the first match counts by the time match:ended arrives: ${JSON.stringify(res)}`);
    });
  },
);

test(
  "Play Again sent the instant the winning call lands is refused until the result is recorded and announced",
  { timeout: 15_000 },
  async () => {
    const identity = createIdentityStore(undefined);
    const base = createPointsStore(identity, undefined);
    // The winning call's quest writes wait on this gate, so its match end has not been recorded yet.
    const gates: Promise<void>[] = [];
    const recorded: string[] = [];
    const pointsStore: PointsStore = {
      ...base,
      currentSeasonId: async () => {
        await gates.shift();
        return base.currentSeasonId();
      },
      recordMatch: async (record) => {
        recorded.push(record.matchId);
        return base.recordMatch(record);
      },
    };
    await withServer({ identity, pointsStore }, async (connect) => {
      const { host, guest } = await startedMatch(connect);
      for (let n = 1; n <= 20; n++) {
        assert.equal((await emit(n % 2 === 1 ? host : guest, "match:call", { number: n })).ok, true, `call ${n}`);
      }
      let release = () => {};
      gates.push(new Promise((resolve) => (release = resolve)));
      const ended = Promise.all([waitFor(host, "match:ended"), waitFor(guest, "match:ended")]);
      const finished = waitFor<{ status: string }>(guest, "match:state", (view) => view.status === "finished");
      assert.equal((await emit(host, "match:call", { number: 21 })).ok, true);
      await finished;

      const early = await emit(guest, "room:rematch", {});
      assert.equal(early.ok, false, "a rematch now would cancel the record and match:ended");
      if (!early.ok) assert.equal(early.code, "RESULT_PENDING");

      release();
      await ended;
      assert.equal(recorded.length, 1, "the match is recorded");
      assert.equal((await emit(guest, "room:rematch", {})).ok, true, "once announced, Play Again works");
    });
  },
);

test("idle strikes from the last match don't carry into the rematch", { timeout: 15_000 }, async () => {
  await withServer({ turnTimeoutMs: 120 }, async (connect) => {
    const { host, guest } = await startedMatch(connect);
    const calledCount = (count: number) =>
      waitFor<{ calledNumbers: number[] }>(host, "match:state", (view) => view.calledNumbers.length === count);
    // The guest idles on its last two turns: the clock calls 18 and 20 for it (the lowest open number).
    for (let n = 1; n <= 17; n++) await emit(n % 2 === 1 ? host : guest, "match:call", { number: n });
    await calledCount(18);
    await emit(host, "match:call", { number: 19 });
    await calledCount(20);
    const ended = waitFor(host, "match:ended");
    assert.equal((await emit(host, "match:call", { number: 21 })).ok, true);
    await ended;

    assert.equal((await emit(host, "room:rematch", {})).ok, true);
    await emit(host, "draft:start", {});
    await emit(host, "draft:submit", { numbers: identityBoard() });
    await emit(guest, "draft:submit", { numbers: shiftedBoard() });
    const outcome = Promise.race([
      calledCount(2).then(() => "auto-called"),
      waitFor(host, "match:ended").then(() => "forfeited"),
    ]);
    await emit(host, "match:call", { number: 1 });
    assert.equal(await outcome, "auto-called", "one idle turn auto-calls, it doesn't forfeit");
  });
});

test(
  "guest accounts minted from one network are throttled; loopback and known tokens never are",
  { timeout: 15_000 },
  async () => {
    await withServer({ mintLimit: { burst: 2, refillMs: 60_000 } }, async (connect) => {
      const remote = { "x-forwarded-for": "198.51.100.7" };
      const first = await connect(remote);
      const kept = await hello(first);
      await hello(first);
      const limited = await emit(first, "identity:hello", {});
      assert.equal(limited.ok, false);
      if (!limited.ok) assert.equal(limited.code, "RATE_LIMITED");
      // The automatic fallback mints too, and is held to the same budget.
      const anon = await connect(remote);
      const create = await emit(anon, "room:create", { nickname: "X" });
      assert.equal(create.ok, false);

      assert.equal((await hello(await connect(remote), kept.token)).accountId, kept.accountId);
      assert.ok((await hello(await connect({ "x-forwarded-for": "203.0.113.9" }))).accountId);
      for (let i = 0; i < 4; i++) await hello(await connect());
    });
  },
);

test("BIN-68: the guest-mint bucket counts an IPv6 /64 as one network", { timeout: 15_000 }, async () => {
  await withServer({ mintLimit: { burst: 2, refillMs: 60_000 } }, async (connect) => {
    const from = (ip: string) => connect({ "x-forwarded-for": ip });
    await hello(await from("2001:db8:77:1::1"));
    await hello(await from("2001:db8:77:1::2"));
    const neighbour = await emit(await from("2001:db8:77:1:abcd::3"), "identity:hello", {});
    assert.equal(neighbour.ok, false, "a third address in the same /64 shares the bucket");
    if (!neighbour.ok) assert.equal(neighbour.code, "RATE_LIMITED");
    assert.ok((await hello(await from("2001:db8:77:2::1"))).accountId, "the next /64 is another network");
  });
});
