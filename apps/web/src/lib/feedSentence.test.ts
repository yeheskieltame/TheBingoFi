import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { aroundName, fill } from "./feedSentence.ts";

describe("aroundName", () => {
  it("splits a card's sentence around the name link", () => {
    assert.deepEqual(aroundName("{name} won against {opponents} in {calls} calls", { opponents: "Bob", calls: 18 }), [
      "",
      " won against Bob in 18 calls",
    ]);
    assert.deepEqual(
      aroundName("{name}님이 {opponents}님을 {calls}번 만에 이겼습니다", { opponents: "Bob", calls: 18 }),
      ["", "님이 Bob님을 18번 만에 이겼습니다"],
    );
  });

  it("keeps the whole sentence when an opponent is literally named {name}", () => {
    assert.deepEqual(
      aroundName("{name} won against {opponents} in {calls} calls", { opponents: "{name}", calls: 18 }),
      ["", " won against {name} in 18 calls"],
    );
  });

  it("fills in one pass, never re-reading a value as a placeholder", () => {
    assert.equal(fill("{a} and {b}", { a: "{b}", b: "x" }), "{b} and x");
  });
});
