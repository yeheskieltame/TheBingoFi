import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyCapPercent, dailyEarnedShown, shortWallet } from "./points.ts";

test("dailyCapPercent rounds, clamps at 100 and survives a zero cap", () => {
  assert.equal(dailyCapPercent({ earnedToday: 150, dailyCap: 300 }), 50);
  assert.equal(dailyCapPercent({ earnedToday: 400, dailyCap: 300 }), 100);
  assert.equal(dailyCapPercent({ earnedToday: 5, dailyCap: 0 }), 0);
});

test("dailyEarnedShown never reads past the cap (quest BP are paid on top of it)", () => {
  assert.equal(dailyEarnedShown({ earnedToday: 545, dailyCap: 300 }), 300);
  assert.equal(dailyEarnedShown({ earnedToday: 300, dailyCap: 300 }), 300);
  assert.equal(dailyEarnedShown({ earnedToday: 120, dailyCap: 300 }), 120);
  assert.equal(dailyEarnedShown({ earnedToday: 5, dailyCap: 0 }), 0);
});

test("shortWallet keeps the ends of an address", () => {
  assert.equal(shortWallet("0x1234567890abcdef1234567890abcdef12345678"), "0x1234…5678");
  assert.equal(shortWallet("0xabc"), "0xabc");
});
