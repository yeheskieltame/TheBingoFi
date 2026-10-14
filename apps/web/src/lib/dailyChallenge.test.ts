import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cellsOf, challengeQuery, maskOf, parseChallenge, versus } from "./dailyChallenge.ts";

const marked = Array.from({ length: 25 }, (_, i) => i % 6 === 0 || i === 24);

describe("daily challenge links", () => {
  it("round-trip through a URL, marked cells included", () => {
    const challenge = { nickname: "Kiel", number: 75, score: 600, calls: 18, mask: maskOf(marked) };
    const parsed = parseChallenge(new URLSearchParams(challengeQuery(challenge)));
    assert.deepEqual(parsed, challenge);
    assert.deepEqual(cellsOf(parsed!.mask), marked);
  });

  it("reject anything incomplete or out of range", () => {
    for (const bad of [
      "",
      "vs=K&d=75&s=600&c=18",
      "vs=K&d=75&s=600&c=26&m=1",
      "vs=&d=75&s=600&c=18&m=1",
      "vs=K&d=x&s=600&c=18&m=1",
      `vs=K&d=75&s=600&c=18&m=${2 ** 25}`,
    ]) {
      assert.equal(parseChallenge(new URLSearchParams(bad)), undefined, bad);
    }
  });

  it("score decides, calls break a tie", () => {
    const theirs = { nickname: "K", number: 1, score: 500, calls: 18, mask: 0 };
    assert.equal(versus({ score: 600, callsToBingo: 20 }, theirs), "won");
    assert.equal(versus({ score: 400, callsToBingo: 10 }, theirs), "lost");
    assert.equal(versus({ score: 500, callsToBingo: 17 }, theirs), "won");
    assert.equal(versus({ score: 500, callsToBingo: 18 }, theirs), "tied");
  });
});
