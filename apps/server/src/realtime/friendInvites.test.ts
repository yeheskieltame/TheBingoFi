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

test("a finished private match credits the host one friend_invited per other account", () => {
  const out = withFriendInvites(room({}), played);
  assert.deepEqual(
    out.filter((e) => e.type === "friend_invited"),
    [{ type: "friend_invited", playerId: "seat-host" }],
  );
});

test("public rooms, bot rooms and unfinished calls credit nothing", () => {
  assert.equal(withFriendInvites(room({ visibility: "public" }), played), played);
  assert.equal(withFriendInvites(room({ bot: { playerId: "b", level: 1 } } as Partial<Room>), played), played);
  const midMatch: GameEvent[] = [{ type: "line_completed", playerId: "seat-a", lineIndexes: [0] }];
  assert.equal(withFriendInvites(room({}), midMatch), midMatch);
});
