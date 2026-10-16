import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { LobbyPlayerView, LobbyView } from "@thebingofi/protocol";

import { isCodeRoom, matchFlagsAt, resumedOtherRoom, type MatchEntryRequest } from "./matchEntry.ts";

function seat(overrides: Partial<LobbyPlayerView> = {}): LobbyPlayerView {
  return { playerId: "p1", nickname: "kiel", connected: true, hasSubmittedBoard: false, isBot: false, ...overrides };
}

function room(overrides: Partial<LobbyView> = {}): LobbyView {
  return {
    code: "ABCD2345",
    phase: "playing",
    hostId: "p1",
    mode: "casual",
    maxPlayers: 2,
    visibility: "private",
    autoStart: false,
    players: [seat()],
    ...overrides,
  };
}

const botRoom = (level: number) => room({ players: [seat(), seat({ playerId: "b", isBot: true, botLevel: level })] });
const ask = (overrides: Partial<MatchEntryRequest>): MatchEntryRequest => ({
  code: null,
  quickSize: null,
  botLevel: null,
  mode: "casual",
  ...overrides,
});

describe("isCodeRoom", () => {
  it("is a friends' room: no Quick Match, no bot", () => {
    assert.equal(isCodeRoom(room()), true);
    assert.equal(isCodeRoom(room({ autoStart: true })), false);
    assert.equal(isCodeRoom(botRoom(3)), false);
  });
});

describe("resumedOtherRoom", () => {
  it("flags an old bot match when a different level was picked", () => {
    assert.equal(resumedOtherRoom(ask({ botLevel: 1 }), botRoom(6)), true);
    assert.equal(resumedOtherRoom(ask({ botLevel: 6 }), botRoom(6)), false, "a reload of the same match");
    assert.equal(resumedOtherRoom(ask({ botLevel: 6, mode: "standard" }), botRoom(6)), true);
    assert.equal(resumedOtherRoom(ask({ botLevel: 2 }), room()), true);
  });

  it("flags a Quick Match of another size, or a non-Quick room", () => {
    assert.equal(resumedOtherRoom(ask({ quickSize: 2 }), room({ autoStart: true })), false);
    assert.equal(resumedOtherRoom(ask({ quickSize: 3 }), room({ autoStart: true })), true);
    assert.equal(resumedOtherRoom(ask({ quickSize: 2 }), room()), true);
  });

  it("compares a code without caring about case or spaces", () => {
    assert.equal(resumedOtherRoom(ask({ code: " abcd2345" }), room()), false);
    assert.equal(resumedOtherRoom(ask({ code: "ZZZZ2345" }), room()), true);
  });

  it("always flags a resume when a new friends' room was asked for", () => {
    assert.equal(resumedOtherRoom(ask({}), room()), true);
  });
});

describe("matchFlagsAt", () => {
  it("closes a Leave confirm left open when the match ended, so the next match starts without it", () => {
    let flags = { leaveDialogOpen: true, resumedOnEntry: false };
    flags = matchFlagsAt("playing", flags);
    assert.equal(flags.leaveDialogOpen, true, "still open while there is a match to leave");
    for (const phase of ["finished", "lobby", "draft", "playing"] as const) flags = matchFlagsAt(phase, flags);
    assert.equal(flags.leaveDialogOpen, false);
  });

  it("drops the resume notice once the resumed match is over, so a Play Again match doesn't show it", () => {
    let flags = { leaveDialogOpen: false, resumedOnEntry: true };
    flags = matchFlagsAt("playing", flags);
    assert.equal(flags.resumedOnEntry, true, "shown for the match it was resumed into");
    for (const phase of ["finished", "draft", "playing"] as const) flags = matchFlagsAt(phase, flags);
    assert.equal(flags.resumedOnEntry, false);
  });

  it("returns the same object when nothing changes (safe to set while rendering)", () => {
    const flags = { leaveDialogOpen: false, resumedOnEntry: true };
    assert.equal(matchFlagsAt("lobby", flags), flags);
    assert.equal(matchFlagsAt(null, flags), flags);
  });
});
