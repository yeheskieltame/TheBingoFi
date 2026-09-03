import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { legacyMatchQuery } from "./playHub.ts";

describe("legacyMatchQuery", () => {
  it("forwards room params to /play/match preserving the full query", () => {
    assert.equal(legacyMatchQuery(new URLSearchParams("code=ABCD")), "/play/match?code=ABCD");
    assert.equal(legacyMatchQuery(new URLSearchParams("quick=3")), "/play/match?quick=3");
    assert.equal(legacyMatchQuery(new URLSearchParams("bot=7")), "/play/match?bot=7");
    assert.equal(
      legacyMatchQuery(new URLSearchParams("mode=standard&maxPlayers=4&public=1")),
      "/play/match?mode=standard&maxPlayers=4&public=1",
    );
  });
  it("returns null for a plain hub visit", () => {
    assert.equal(legacyMatchQuery(new URLSearchParams("")), null);
    assert.equal(legacyMatchQuery(new URLSearchParams("utm_source=x")), null);
  });
});
