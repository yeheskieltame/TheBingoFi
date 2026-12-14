import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameEvent } from "@thebingofi/engine/quest";

import type { Room } from "./rooms.ts";
import { withFriendInvites } from "./server.ts";

const played: GameEvent[] = [{ type: "match_played", playerId: "seat-host" }];
const room = (over: Partial<Room>): Room =>
  ({
    hostId: "seat-host",
    visibility: "private",
    players: [
      { playerId: "seat-host", accountId: "acct-host" },
      { playerId: "seat-a", accountId: "acct-a" },
      { playerId: "seat-guestless" },
    ],
    ...over,
  }) as unknown as Room;

const established = new Set(["acct-host", "acct-a"]);

test("a finished private match credits the host one friend_invited per other established account", () => {
  const out = withFriendInvites(room({}), played, established);
  assert.deepEqual(
    out.filter((e) => e.type === "friend_invited"),
    [{ type: "friend_invited", playerId: "seat-host" }],
  );
});

test("BIN-96: a friend that wasn't established at match start credits nothing", () => {
  const out = withFriendInvites(room({}), played, new Set(["acct-host"]));
  assert.deepEqual(
    out.filter((e) => e.type === "friend_invited"),
    [],
  );
});

test("public rooms, bot rooms and unfinished calls credit nothing", () => {
  assert.equal(withFriendInvites(room({ visibility: "public" }), played, established), played);
  assert.equal(
    withFriendInvites(room({ bot: { playerId: "b", level: 1 } } as Partial<Room>), played, established),
    played,
  );
  const midMatch: GameEvent[] = [{ type: "line_completed", playerId: "seat-a", lineIndexes: [0] }];
  assert.equal(withFriendInvites(room({}), midMatch, established), midMatch);
});
