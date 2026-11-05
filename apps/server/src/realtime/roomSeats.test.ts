/**
 * Seat bookkeeping in rooms.ts: who holds a seat, who may take one, and what
 * happens to a seat whose player is gone. Playtest regressions: ghost lobby
 * seats locking an account out, Quick Match pairing with nobody, rematch
 * double-seating, loadouts racing match start.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import type { SkillInstance } from "@thebingofi/engine";

import {
  assertCanSetLoadout,
  createRoom,
  deleteRoom,
  dropAwaySeat,
  exitRoom,
  findActiveSeat,
  getRoom,
  joinRoom,
  listJoinableRooms,
  maybeStartMatch,
  mergeQuickLobby,
  quickMatch,
  rematchRoom,
  resumeSeat,
  startDraft,
  sweepRooms,
} from "./rooms.ts";

const board = (): number[] => Array.from({ length: 25 }, (_, i) => i + 1);

let n = 0;
/** A fresh account id per call, so tests never trip over each other's seats in the shared room map. */
const acct = (): string => `acct-seats-${++n}`;

test("a Quick Match draft seat whose connection drops is freed at once, and the rest go back to the queue", () => {
  const [a, b] = [acct(), acct()];
  const { room, playerId: aSeat } = quickMatch("A", 2, a);
  quickMatch("B", 2, b);
  assert.equal(room.phase, "draft");

  const exit = exitRoom(room.code, aSeat, "disconnect");
  assert.ok(!exit.awaitingReconnect, "no grace: nobody waits out a draft clock for a stranger who left");
  assert.equal(exit.draftChanged, true);
  assert.equal(room.phase, "lobby", "the survivor is waiting again, not stuck in a dead draft");
  assert.equal(findActiveSeat(a), undefined, "a player who only reloaded simply queues again");
  deleteRoom(room.code);
});

test("a draft that falls back to its lobby keeps the dropped seat resumable, and grace expiry frees the account", () => {
  const [a, b, c] = [acct(), acct(), acct()];
  const { room, playerId: aSeat } = createRoom("A", a, { visibility: "public" });
  const { playerId: bSeat } = joinRoom(room.code, "B", b);
  const { playerId: cSeat } = joinRoom(room.code, "C", c);
  startDraft(room.code, aSeat);

  assert.equal(exitRoom(room.code, aSeat, "disconnect").awaitingReconnect, true);
  exitRoom(room.code, bSeat, "leave");
  exitRoom(room.code, cSeat, "leave");
  assert.equal(room.phase, "lobby");

  // Nobody here: not offered to anyone else meanwhile.
  assert.ok(!listJoinableRooms().includes(room));

  // Within the grace the player takes the lobby seat back...
  assert.deepEqual(resumeSeat(a), { room, playerId: aSeat });
  // ...and once it expires the seat is gone, so the account can play again.
  room.players[0]!.connected = false;
  assert.equal(dropAwaySeat(room.code, aSeat).room, undefined);
  assert.equal(getRoom(room.code), undefined);
  assert.equal(findActiveSeat(a), undefined);
  deleteRoom(createRoom("A", a).room.code);
});

test("a lobby seat survives a dropped connection, and a dropped host stays host", () => {
  const [host, guest] = [acct(), acct()];
  const { room, playerId: hostSeat } = createRoom("Host", host, { visibility: "public" });
  const { playerId: guestSeat } = joinRoom(room.code, "Guest", guest);

  const exit = exitRoom(room.code, hostSeat, "disconnect");
  assert.equal(exit.awaitingReconnect, true);
  assert.equal(room.players.length, 2);
  assert.equal(room.hostId, hostSeat, "a reload is not a leave");
  assert.ok(listJoinableRooms().includes(room), "someone is still here");

  exitRoom(room.code, guestSeat, "leave");
  assert.ok(!listJoinableRooms().includes(room), "only a disconnected seat is left");
  assert.equal(resumeSeat(host)?.playerId, hostSeat);
  assert.equal(room.hostId, hostSeat, "the same account comes back as host");
  deleteRoom(room.code);
});

test("a Quick Match lobby seat whose connection drops is freed at once, so it never fills the room", () => {
  const [a, b, c] = [acct(), acct(), acct()];
  const { room, playerId: aSeat } = quickMatch("A", 3, a);
  quickMatch("B", 3, b);

  const exit = exitRoom(room.code, aSeat, "disconnect");
  assert.ok(!exit.awaitingReconnect, "no grace: a Quick Match player who comes back simply queues again");
  assert.equal(findActiveSeat(a), undefined);
  assert.equal(quickMatch("C", 3, c).room, room);
  assert.equal(room.phase, "lobby", "two players present in a room of three: still waiting, no draft with a ghost");
  assert.equal(room.players.length, 2);
  deleteRoom(room.code);
});

test("host passes on only when a dropped host's grace expires; leaving hands it on at once", () => {
  const [host, guest, third] = [acct(), acct(), acct()];
  const { room, playerId: hostSeat } = createRoom("Host", host);
  const { playerId: guestSeat } = joinRoom(room.code, "Guest", guest);
  const { playerId: thirdSeat } = joinRoom(room.code, "Third", third);

  exitRoom(room.code, hostSeat, "disconnect");
  assert.equal(room.hostId, hostSeat);
  dropAwaySeat(room.code, hostSeat);
  assert.equal(room.hostId, guestSeat, "away past the grace: the seat goes, host to a player still here");
  assert.equal(findActiveSeat(host), undefined);

  exitRoom(room.code, guestSeat, "leave");
  assert.equal(room.hostId, thirdSeat, "an explicit leave doesn't wait");
  deleteRoom(room.code);
});

test("two half-full Quick Match rooms of the same kind merge into one", () => {
  const [p1, p2, p3] = [acct(), acct(), acct()];
  const x = quickMatch("P1", 2, p1);
  const p2Seat = quickMatch("P2", 2, p2).playerId;
  assert.equal(x.room.phase, "draft");
  const y = quickMatch("P3", 2, p3);
  assert.notEqual(y.room.code, x.room.code, "X is drafting, so P3 opens Y");

  exitRoom(x.room.code, p2Seat, "leave");
  assert.equal(x.room.phase, "lobby");
  const merged = mergeQuickLobby(x.room.code);
  assert.deepEqual(merged?.moved, [x.playerId]);
  assert.equal(merged?.into, y.room);
  assert.equal(y.room.phase, "draft", "the merged room is full and starts");
  assert.equal(getRoom(x.room.code), undefined);
  deleteRoom(y.room.code);
});

test("rematch drops a seat whose account already sits elsewhere, and refuses a caller who does", () => {
  const [a, b] = [acct(), acct()];
  const { room, playerId: aSeat } = createRoom("A", a);
  const { playerId: bSeat } = joinRoom(room.code, "B", b);
  room.phase = "finished";
  room.matchEnded = true;
  const elsewhere = createRoom("B", b).room;

  assert.throws(() => rematchRoom(room.code, bSeat), { code: "ALREADY_IN_ROOM" });
  const again = rematchRoom(room.code, aSeat);
  assert.deepEqual(
    again.players.map((p) => p.playerId),
    [aSeat],
  );
  assert.equal(findActiveSeat(b)?.room, elsewhere);
  deleteRoom(room.code);
  deleteRoom(elsewhere.code);
});

test("a second Play Again on a room already back in its lobby just returns that lobby", () => {
  const [a, b] = [acct(), acct()];
  const { room, playerId: aSeat } = createRoom("A", a);
  const { playerId: bSeat } = joinRoom(room.code, "B", b);
  room.phase = "finished";
  room.matchEnded = true;
  assert.equal(rematchRoom(room.code, aSeat).phase, "lobby");
  assert.equal(rematchRoom(room.code, bSeat), room);
  deleteRoom(room.code);
});

test("a Quick Match room never starts before it is full, and nobody joins a room mid-draft", () => {
  const [a, b, c] = [acct(), acct(), acct()];
  const { room, playerId: aSeat } = quickMatch("A", 3, a);
  quickMatch("B", 3, b);
  assert.throws(() => startDraft(room.code, aSeat), { code: "WRONG_PHASE" });

  const manual = createRoom("Host", acct());
  joinRoom(manual.room.code, "Guest", acct());
  startDraft(manual.room.code, manual.playerId);
  assert.throws(() => joinRoom(manual.room.code, "Late", c), { code: "ROOM_ALREADY_STARTED" });
  deleteRoom(room.code);
  deleteRoom(manual.room.code);
});

test("a finished room is resumable by code only, for the result", () => {
  const [a, b] = [acct(), acct()];
  const { room, playerId: aSeat } = createRoom("A", a);
  joinRoom(room.code, "B", b);
  room.phase = "finished";
  room.players[0]!.connected = false;

  assert.equal(resumeSeat(a), undefined);
  assert.deepEqual(resumeSeat(a, room.code), { room, playerId: aSeat });
  assert.equal(room.players[0]!.connected, true);
  deleteRoom(room.code);
});

test("the sweeper never deletes a room someone is still connected to", () => {
  const live = createRoom("Here", acct());
  live.room.phase = "finished";
  const empty = createRoom("Gone", acct());
  empty.room.players[0]!.connected = false;
  const later = Date.now() + 24 * 60 * 60_000;

  const swept = sweepRooms(later);
  assert.ok(!swept.includes(live.room.code));
  assert.ok(swept.includes(empty.room.code));
  deleteRoom(live.room.code);
});

test("match start reads every loadout at once, bounded by a timeout; a change mid-start is refused", async () => {
  const { room, playerId: a } = createRoom("A", acct(), { mode: "standard" });
  const { playerId: b } = joinRoom(room.code, "B", acct());
  room.phase = "draft";
  const hung = "0x00000000000000000000000000000000000000aa";
  room.players.forEach((p, i) => {
    p.board = board();
    p.wallet = i === 0 ? hung : "0x00000000000000000000000000000000000000bb";
    p.loadout = [1];
  });

  const skill: SkillInstance = { effectType: "WILD_DAUB", chargesLeft: 1 };
  let inFlight = 0;
  let maxInFlight = 0;
  const started = maybeStartMatch(room, {
    resolveTimeoutMs: 30,
    resolveLoadout: async (wallet) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      // A hung chain read for A, a quick one for B.
      await new Promise((resolve) => setTimeout(resolve, wallet === hung ? 60_000 : 5).unref());
      inFlight -= 1;
      return [skill];
    },
  });
  assert.throws(() => assertCanSetLoadout(room, a), { code: "WRONG_PHASE" });

  assert.equal(await started, true);
  assert.equal(maxInFlight, 2, "both seats resolve in parallel");
  const players = room.match!.players;
  assert.deepEqual(players.find((p) => p.id === a)?.loadout ?? [], [], "the hung seat starts without skills");
  assert.deepEqual(players.find((p) => p.id === b)?.loadout, [skill]);
  deleteRoom(room.code);
});
