/**
 * Quest progress over real sockets: season quests key on the current season,
 * a quest's cosmetic is granted, guests are paid their quest BP when they link
 * a wallet, and every quest event - in a match call or not - follows the same
 * feed-card rules (no daily quest cards, milestone levels only).
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { verifyMessage } from "viem";

import { BOARD_SIZE } from "@thebingofi/engine";
import { exampleQuests } from "@thebingofi/engine/quest";
import type { ActivityEvent, MatchView, QuestCompletedPayload } from "@thebingofi/protocol";

import { listCosmetics } from "../api/cosmeticStore.ts";
import { getProgression, recordProgressionEvent } from "../api/progressionStore.ts";
import { getProgress, recordEvent } from "../api/questStore.ts";
import { createIdentityStore } from "../identity/identity.ts";
import { createPointsStore } from "../points/pointsStore.ts";
import { createRealtimeServer, type RealtimeServerOptions } from "./server.ts";

type Ack = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string; code?: string };

const ORIGIN = "http://localhost:3000";
const today = () => new Date().toISOString().slice(0, 10);
const titleOf = (id: string) => exampleQuests.find((q) => q.id === id)!.title;

function emit(socket: ClientSocket, event: string, payload: unknown): Promise<Ack> {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function once<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, resolve));
}

async function withServer(opts: RealtimeServerOptions, body: (connect: () => Promise<ClientSocket>) => Promise<void>) {
  const srv = createServer();
  createRealtimeServer(srv, {
    allowedOrigins: [ORIGIN],
    rng: () => 0,
    rateLimit: false,
    plazaMinMatches: 0,
    botDelayMs: 0,
    isEstablished: async () => true,
    signatureVerifier: {
      verifyMessage: ({ address, message, signature }) => verifyMessage({ address, message, signature }),
    },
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

async function hello(socket: ClientSocket): Promise<string> {
  const res = await emit(socket, "identity:hello", {});
  if (!res.ok) throw new Error(res.error);
  return res.playerId as string;
}

async function linkWallet(socket: ClientSocket, account: PrivateKeyAccount): Promise<void> {
  const nonce = await emit(socket, "wallet:nonce", { address: account.address, purpose: "link" });
  if (!nonce.ok) throw new Error(nonce.error);
  const message = nonce.message as string;
  const linked = await emit(socket, "wallet:link", { message, signature: await account.signMessage({ message }) });
  if (!linked.ok) throw new Error(linked.error);
}

/** Every feed card `socket` receives from now on; feed:history opens the Clubhouse, which subscribes it. */
async function collectCards(socket: ClientSocket): Promise<ActivityEvent[]> {
  const cards: ActivityEvent[] = [];
  socket.on("feed:event", (event: ActivityEvent) => cards.push(event));
  await emit(socket, "feed:history", {});
  return cards;
}

const board = () => Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
const shifted = () => Array.from({ length: BOARD_SIZE }, (_, i) => ((i + 1) % BOARD_SIZE) + 1);

/** Host vs guest, host wins on the 21st call, completing the 5-9-13-17-21 diagonal with it. */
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

/** A VS Bot match, the human calling its lowest open number; resolves with the winner's seat id. */
async function playBot(human: ClientSocket, level: number): Promise<{ won: boolean }> {
  const created = await emit(human, "room:createBot", { nickname: "Solo", level });
  if (!created.ok) throw new Error(created.error);
  const ended = once<{ winnerId: string | null }>(human, "match:ended");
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
  const { winnerId } = await ended;
  human.removeAllListeners("match:state");
  return { won: winnerId === created.playerId };
}

test("a winning call posts cards for weekly quests and the milestone level only, and grants the quest's cosmetic", async () => {
  await withServer({}, async (connect) => {
    const [host, guest, watcher] = [await connect(), await connect(), await connect()];
    const hostId = await hello(host);
    await hello(guest);
    // 9 of 10 weekly wins and 2 of 3 daily matches already: this win completes both.
    for (let i = 0; i < 9; i++) await recordEvent({ type: "match_won", playerId: hostId }, today(), "S1");
    for (let i = 0; i < 2; i++) await recordEvent({ type: "match_played", playerId: hostId }, today(), "S1");
    // A seated socket leaves the Clubhouse, so another one watches the feed.
    const cards = await collectCards(watcher);

    await playPvp(host, guest);
    await emit(watcher, "club:list", {}); // a round trip, so every card has arrived

    // 20 + 60 (match) + 50 (Play 3) + 500 (Win 10) + 30 (diagonal) + 80 (the private room's invite) = 740 XP: level 5.
    assert.deepEqual(
      cards.filter((card) => card.nickname === "Host" && card.data.kind !== "match_won").map((card) => card.data),
      [
        { kind: "quest_completed", titles: [titleOf("weekly_win_10_matches"), titleOf("weekly_invite_1_friend")] },
        { kind: "level_up", level: 5 },
      ],
      "daily quests (Play 3 matches, the diagonal) are not feed news",
    );
    assert.deepEqual(await listCosmetics(hostId), ["frame_weekly_champion"]);
  });
});

test("season quests follow the running season: an S1 completion doesn't block S2, and S2 pays again", async () => {
  const identity = createIdentityStore(undefined);
  const s1 = { id: "S1", name: "Season 1", startsAt: new Date(0), endsAt: new Date(1), snapshotAt: new Date(1) };
  const s2 = { id: "S2", name: "Season 2", startsAt: new Date(2), endsAt: null, snapshotAt: null };
  const points = createPointsStore(identity, undefined, { seasons: [s1, s2] });
  await withServer({ identity, pointsStore: points }, async (connect) => {
    const human = await connect();
    const accountId = await hello(human);
    await linkWallet(human, privateKeyToAccount(generatePrivateKey()));
    await recordEvent({ type: "match_won", playerId: accountId, botLevel: 1 }, today(), "S1");
    const pushed: string[] = [];
    human.on("quest:completed", (payload: QuestCompletedPayload) => pushed.push(payload.questId));

    // Bot Lv1 calls at random, so the scripted human almost always wins - play until it does.
    let won = false;
    for (let i = 0; i < 10 && !won; i++) ({ won } = await playBot(human, 1));
    assert.ok(won, "the scripted human beats Bot Lv1");

    assert.ok(pushed.includes("season_beat_bot_lv1"), "the ladder completes again in S2");
    const ladder = (await getProgress(accountId, today(), "S2")).find((r) => r.questId === "season_beat_bot_lv1");
    assert.deepEqual([ladder?.periodKey, ladder?.completed], ["S2", true]);
    const questBp = pushed.reduce((sum, id) => sum + exampleQuests.find((q) => q.id === id)!.reward.seasonPoints, 0);
    assert.ok(questBp >= 10);
    const { balance } = await points.summary(accountId);
    assert.ok(balance >= questBp, `the S2 ladder BP is paid (balance ${balance}, quest BP ${questBp})`);
  });
});

test("a guest's completed quests pay their BP once the account links a wallet", async () => {
  const identity = createIdentityStore(undefined);
  const points = createPointsStore(identity, undefined);
  await withServer({ identity, pointsStore: points }, async (connect) => {
    const [host, guest] = [await connect(), await connect()];
    const hostId = await hello(host);
    await hello(guest);
    const pushed: string[] = [];
    host.on("quest:completed", (payload: QuestCompletedPayload) => pushed.push(payload.questId));
    await playPvp(host, guest);
    assert.equal((await points.summary(hostId)).balance, 0, "a guest earns no BP");

    const wallet = privateKeyToAccount(generatePrivateKey());
    await linkWallet(host, wallet);
    const owed = pushed.reduce((sum, id) => sum + exampleQuests.find((q) => q.id === id)!.reward.seasonPoints, 0);
    assert.ok(owed > 0);
    assert.equal((await points.summary(hostId)).balance, owed, "the quests' BP, not the match's");

    // Re-linking the same wallet runs the payout again: each quest period still pays once.
    await linkWallet(host, wallet);
    assert.equal((await points.summary(hostId)).balance, owed);
  });
});

test("a quest finished outside a match call (a shared result) posts the same cards", async () => {
  await withServer({}, async (connect) => {
    const [sharer, guest] = [await connect(), await connect()];
    const accountId = await hello(sharer);
    // Only a card of the sharer's own last match counts as a share: play one (a win on the 21st call, 6 lines).
    await playPvp(sharer, guest);
    await emit(sharer, "feed:history", {}); // the match's own cards have arrived
    // 590 XP is level 4; the share quest's 30 XP crosses into level 5.
    const { xp } = await getProgression(accountId);
    assert.ok(xp <= 590, `the match alone earned ${xp} XP`);
    await recordProgressionEvent({ type: "result_shared", playerId: accountId }, [{ xp: 590 - xp, seasonPoints: 0 }]);
    const cards = await collectCards(sharer);
    const pushed = once<QuestCompletedPayload>(sharer, "quest:completed");

    const sent = await emit(sharer, "plaza:send", {
      nickname: "Sharer",
      text: "gg",
      attachment: { kind: "result", won: true, lines: 6, calls: 21 },
    });
    assert.equal(sent.ok, true);
    assert.equal((await pushed).questId, "daily_share_result");
    // The card is written before the handler returns; a round trip makes sure it has arrived.
    await emit(sharer, "feed:history", {});

    // The post (and its card) carry the name the sharer played under.
    assert.deepEqual(
      cards.map((card) => [card.nickname, card.data]),
      [["Host", { kind: "level_up", level: 5 }]],
    );
  });
});
