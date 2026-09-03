import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { levelForXp } from "@thebingofi/engine/progression";
import type { ProgressionView } from "@thebingofi/protocol";

import { avatarTint } from "./avatarTint.ts";
import { playerChipDisplay } from "./playerChip.ts";

/** A view exactly as GET /progression/:playerId serves it, for a given xp total. */
function viewFor(xp: number): ProgressionView {
  return { xp, ...levelForXp(xp), seasonPoints: 0, wins: 0, matchesPlayed: 0 };
}

describe("playerChipDisplay", () => {
  it("shows the honest level-1 zero state for a fresh guest", () => {
    const display = playerChipDisplay(viewFor(0), null, "");
    assert.equal(display.name, null);
    assert.equal(display.initial, null);
    assert.equal(display.level, 1);
    assert.equal(display.xpPercent, 0);
  });

  it("reads xpForNextLevel as the level SIZE, not the xp remaining", () => {
    // 320 xp on a 150-per-level curve: level 3, 20 xp into it.
    const display = playerChipDisplay(viewFor(320), "acct-1", "Kiel");
    assert.equal(display.level, 3);
    assert.equal(display.xpPercent, Math.round((20 / 150) * 100));
  });

  it("fills the bar proportionally at the top of a level", () => {
    assert.equal(playerChipDisplay(viewFor(75), "acct-1", "Kiel").xpPercent, 50);
    assert.equal(playerChipDisplay(viewFor(149), "acct-1", "Kiel").xpPercent, 99);
    assert.equal(playerChipDisplay(viewFor(150), "acct-1", "Kiel").xpPercent, 0);
  });

  it("reports nothing to render while a real account's progression is still loading", () => {
    const display = playerChipDisplay(null, "acct-1", "Kiel");
    assert.equal(display.level, null);
    assert.equal(display.xpPercent, 0);
    assert.equal(display.name, "Kiel");
  });

  it("trims the nickname and falls back to the localized guest label", () => {
    assert.equal(playerChipDisplay(viewFor(0), null, "  Kiel  ").name, "Kiel");
    assert.equal(playerChipDisplay(viewFor(0), null, "   ").name, null);
  });

  it("takes the avatar initial from the nickname", () => {
    assert.equal(playerChipDisplay(viewFor(0), null, "kiel").initial, "K");
    assert.equal(playerChipDisplay(viewFor(0), null, "  bima").initial, "B");
  });

  it("tints from the accountId when there is one, so the disc survives a rename", () => {
    assert.equal(playerChipDisplay(viewFor(0), "acct-1", "Kiel").tint, avatarTint("acct-1"));
    assert.equal(playerChipDisplay(viewFor(0), null, "Kiel").tint, avatarTint("Kiel"));
  });

  it("never exceeds the bar, whatever the server sends", () => {
    const odd: ProgressionView = {
      xp: 10,
      level: 1,
      xpIntoLevel: 999,
      xpForNextLevel: 150,
      seasonPoints: 0,
      wins: 0,
      matchesPlayed: 0,
    };
    assert.equal(playerChipDisplay(odd, null, "Kiel").xpPercent, 100);
    const zeroSize: ProgressionView = { ...odd, xpForNextLevel: 0 };
    assert.equal(playerChipDisplay(zeroSize, null, "Kiel").xpPercent, 0);
  });
});
