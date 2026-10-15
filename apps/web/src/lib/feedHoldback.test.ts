import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { holdBackLive } from "./feedHoldback.ts";

const card = (id: string, at: number) => ({ id, at });
const ids = (list: readonly { readonly id: string }[]) => list.map((entry) => entry.id);

describe("holdBackLive", () => {
  it("shows the whole first list", () => {
    const events = [card("b", 20), card("a", 10)];
    assert.deepEqual(holdBackLive(events, new Set()), { shown: events, held: 0 });
  });

  it("holds cards that arrived live on top of what the viewer has seen", () => {
    const { shown, held } = holdBackLive(
      [card("d", 40), card("c", 30), card("b", 20), card("a", 10)],
      new Set(["b", "a"]),
    );
    assert.deepEqual(ids(shown), ["b", "a"]);
    assert.equal(held, 2);
  });

  it("shows an older page from Load more right away", () => {
    const { shown, held } = holdBackLive([card("b", 20), card("a", 10), card("z", 5)], new Set(["b", "a"]));
    assert.deepEqual(ids(shown), ["b", "a", "z"]);
    assert.equal(held, 0);
  });

  it("shows everything once the viewer has revealed it", () => {
    const events = [card("c", 30), card("b", 20)];
    assert.equal(holdBackLive(events, new Set(["c", "b"])).held, 0);
  });
});
