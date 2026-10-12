import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isImmersive, isNavActive, SHELL_NAV_ITEMS } from "./shellNav.ts";

describe("SHELL_NAV_ITEMS", () => {
  it("is the six launcher destinations, in display order", () => {
    assert.deepEqual(
      SHELL_NAV_ITEMS.map((item) => item.href),
      ["/", "/play", "/quests", "/market", "/clubhouse", "/learn"],
    );
    assert.deepEqual(
      SHELL_NAV_ITEMS.map((item) => item.key),
      ["home", "play", "quests", "market", "clubhouse", "learn"],
    );
  });
});

describe("isNavActive", () => {
  it("lights Home only on the exact root path", () => {
    assert.equal(isNavActive("/", "/"), true);
    assert.equal(isNavActive("/quests", "/"), false);
    assert.equal(isNavActive("/play", "/"), false);
  });

  it("lights a section on its own page and on its sub-routes", () => {
    assert.equal(isNavActive("/quests", "/quests"), true);
    assert.equal(isNavActive("/market/12", "/market"), true);
    assert.equal(isNavActive("/clubhouse/thread/9", "/clubhouse"), true);
  });

  it("does not light a section for a path that merely shares its prefix", () => {
    assert.equal(isNavActive("/marketplace", "/market"), false);
    assert.equal(isNavActive("/playground", "/play"), false);
  });

  it("lights exactly one item for any shell path", () => {
    for (const pathname of ["/", "/play", "/quests", "/market/3", "/clubhouse"]) {
      const lit = SHELL_NAV_ITEMS.filter((item) => isNavActive(pathname, item.href));
      assert.equal(lit.length, 1, `${pathname} lit ${lit.length} items`);
    }
  });
});

describe("isImmersive", () => {
  it("is true inside a live match, where the shell shows no chrome", () => {
    assert.equal(isImmersive("/play/match"), true);
    assert.equal(isImmersive("/play/match/replay"), true);
  });

  it("is false everywhere else, the Play hub included", () => {
    assert.equal(isImmersive("/play"), false);
    assert.equal(isImmersive("/"), false);
    assert.equal(isImmersive("/play/matchmaking"), false);
  });
});
