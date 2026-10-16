import assert from "node:assert/strict";
import { test } from "node:test";

import type { LobbyView, MatchEndedPayload } from "@thebingofi/protocol";

import { deriveRoomPhase, REMATCH_RETRY, retriesRematch } from "./roomPhase.ts";

function makeLobby(phase: LobbyView["phase"]): LobbyView {
  return {
    code: "ABCD",
    phase,
    hostId: "p1",
    mode: "casual",
    maxPlayers: 4,
    visibility: "public",
    autoStart: false,
    players: [],
  };
}

const ended: MatchEndedPayload = { winnerId: "p1" };

test("deriveRoomPhase returns null when there is no lobby and no matchEnded", () => {
  assert.equal(deriveRoomPhase(null, null), null);
});

test("deriveRoomPhase maps each lobby phase to itself, except playing", () => {
  assert.equal(deriveRoomPhase(makeLobby("lobby"), null), "lobby");
  assert.equal(deriveRoomPhase(makeLobby("draft"), null), "draft");
  assert.equal(deriveRoomPhase(makeLobby("playing"), null), "playing");
  assert.equal(deriveRoomPhase(makeLobby("finished"), null), "finished");
});

test("deriveRoomPhase: matchEnded wins over any lobby phase", () => {
  assert.equal(deriveRoomPhase(makeLobby("lobby"), ended), "finished");
  assert.equal(deriveRoomPhase(makeLobby("draft"), ended), "finished");
  assert.equal(deriveRoomPhase(makeLobby("playing"), ended), "finished");
});

test("deriveRoomPhase: matchEnded wins even without a lobby", () => {
  assert.equal(deriveRoomPhase(null, ended), "finished");
});

test("retriesRematch: only a result still being saved is asked again, and not forever", () => {
  assert.equal(retriesRematch("RESULT_PENDING", 0), true);
  assert.equal(retriesRematch("RESULT_PENDING", REMATCH_RETRY.attempts - 1), true);
  assert.equal(retriesRematch("RESULT_PENDING", REMATCH_RETRY.attempts), false);
  assert.equal(retriesRematch("WRONG_PHASE", 0), false);
  assert.equal(retriesRematch(undefined, 0), false);
});
