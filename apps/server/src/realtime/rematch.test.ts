import { test } from "node:test";
import assert from "node:assert/strict";

import { createRoom, deleteRoom, joinRoom, rematchRoom } from "./rooms.ts";

test("rematch: a finished code room returns to its lobby with the same code and the seats still present", () => {
  const { room, playerId: host } = createRoom("Host", "acct-host");
  const { playerId: guest } = joinRoom(room.code, "Guest", "acct-guest");
  const { playerId: gone } = joinRoom(room.code, "Gone", "acct-gone");
  room.phase = "finished";
  room.matchEnded = true;
  room.matchId = "m1";
  room.players.find((p) => p.playerId === gone)!.connected = false;
  for (const p of room.players) p.board = Array.from({ length: 25 }, (_, i) => i + 1);

  const again = rematchRoom(room.code, guest);
  assert.equal(again.code, room.code);
  assert.equal(again.phase, "lobby");
  assert.deepEqual(
    again.players.map((p) => p.playerId),
    [host, guest],
    "the player who left is dropped",
  );
  assert.ok(again.players.every((p) => p.board === undefined));
  assert.equal(again.matchEnded, undefined);
  assert.equal(again.matchId, undefined);
  deleteRoom(room.code);
});

test("rematch: refused before the match ends", () => {
  const { room, playerId } = createRoom("Host", "acct-a");
  room.phase = "playing";
  assert.throws(() => rematchRoom(room.code, playerId), /WRONG_PHASE|Cannot rematch/);
  deleteRoom(room.code);
});
