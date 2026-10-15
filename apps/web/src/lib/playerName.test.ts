import assert from "node:assert/strict";
import { test } from "node:test";

import { dictionaries } from "../i18n/index.ts";
import { clampNickname, displayName, NICKNAME_MAX_LENGTH } from "./playerName.ts";

test("displayName renders the localized bot label for a bot seat with a level", () => {
  assert.equal(displayName({ nickname: "Bot Lv3", isBot: true, botLevel: 3 }, dictionaries.en), "Bot Lv3");
  assert.equal(displayName({ nickname: "Bot Lv3", isBot: true, botLevel: 3 }, dictionaries.ko), "봇 Lv3");
});

test("displayName falls back to the raw nickname for a bot seat with no botLevel", () => {
  assert.equal(displayName({ nickname: "Bot Lv3", isBot: true }, dictionaries.en), "Bot Lv3");
});

test("displayName returns the nickname as-is for a human player", () => {
  assert.equal(displayName({ nickname: "Alice", isBot: false }, dictionaries.en), "Alice");
});

test("displayName returns the nickname as-is when isBot is omitted entirely", () => {
  assert.equal(displayName({ nickname: "Alice" }, dictionaries.en), "Alice");
});

test("clampNickname trims and cuts a stored name to the server's 24-character cap", () => {
  assert.equal(clampNickname("  Alice  "), "Alice");
  assert.equal(clampNickname("A".repeat(30)), "A".repeat(NICKNAME_MAX_LENGTH));
  // A cut that lands on a space leaves no trailing one.
  assert.equal(clampNickname(`${"B".repeat(23)} tail`), "B".repeat(23));
});
