import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { LINES } from "@thebingofi/engine";

import { cellsOf, challengeQuery, maskOf, parseChallenge, versus } from "./dailyChallenge.ts";

/** Rows 1 and 3, columns 1 and 3 and the anti-diagonal: a 19-cell BINGO. */
const lines = [1, 3, 6, 8, 11].map((i) => LINES[i]!);
const marked = Array.from({ length: 25 }, (_, i) => lines.some((line) => line.includes(i)));
const MASK = maskOf(marked);
/** Daily #75's day. */
const NOW = new Date("2026-10-14T09:00:00Z");

const query = (over: Record<string, string>) =>
  new URLSearchParams({ vs: "Kiel", d: "75", s: "400", c: "22", m: String(MASK), ...over });

describe("daily challenge links", () => {
  it("round-trip through a URL, marked cells included", () => {
    const challenge = { nickname: "Kiel", number: 75, score: 400, calls: 22, mask: MASK };
    const parsed = parseChallenge(new URLSearchParams(challengeQuery(challenge)), NOW);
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
      assert.equal(parseChallenge(new URLSearchParams(bad), NOW), undefined, bad);
    }
  });

  it("reject results the game cannot produce, so forged links fall back to a plain invite", () => {
    for (const [why, over] of [
      ["1 call", { s: "2500", c: "1" }],
      ["score off the formula", { s: "99999" }],
      ["no 5 complete lines", { m: String(maskOf(marked.map((on, i) => on && i !== 6))) }],
      ["more marked cells than calls", { s: "800", c: "18" }],
      ["a Daily that hasn't come yet", { d: "77" }],
      ["only hidden characters", { vs: "\u202E\u200B" }],
    ] as const) {
      assert.equal(parseChallenge(query(over), NOW), undefined, why);
    }
    assert.equal(parseChallenge(query({ d: "76" }), NOW)?.number, 76, "a viewer a day behind still sees it");
  });

  it("take only a name the server would take as a nickname, tidied the same way", () => {
    assert.equal(parseChallenge(query({ vs: "  Big   Kim  " }), NOW)?.nickname, "Big Kim");
    assert.equal(parseChallenge(query({ vs: "🎲".repeat(24) }), NOW)?.nickname, "🎲".repeat(24));
    assert.equal(parseChallenge(query({ vs: "김민준" }), NOW)?.nickname, "김민준");
    for (const [why, vs] of [
      ["control characters", "Leo\n\u0000Zoe"],
      ["a bidi override", "abc\u202Eevil"],
      ["a zero-width space", "Ki\u200Bel"],
      ["a Hangul filler", "\u3164"],
      ["a blank musical symbol", "\u{1D159}"],
      ["over 24 characters", "W".repeat(25)],
      ["a blocked word", "fuck_you"],
      ["a staff name", "BingoFi Admin"],
      ["a bot seat name", "Bot Lv5"],
      ["Cyrillic posing as Latin", "Ki\u0435l"],
    ] as const) {
      assert.equal(parseChallenge(query({ vs }), NOW), undefined, why);
    }
  });

  it("score decides, calls break a tie", () => {
    const theirs = { nickname: "K", number: 1, score: 500, calls: 18, mask: 0 };
    assert.equal(versus({ score: 600, callsToBingo: 20 }, theirs), "won");
    assert.equal(versus({ score: 400, callsToBingo: 10 }, theirs), "lost");
    assert.equal(versus({ score: 500, callsToBingo: 17 }, theirs), "won");
    assert.equal(versus({ score: 500, callsToBingo: 18 }, theirs), "tied");
  });

  it("knows the viewer's own link: same name, same result", () => {
    const mine = { nickname: "Big Kim", number: 1, score: 500, calls: 18, mask: 7 };
    assert.equal(versus({ score: 500, callsToBingo: 18, nickname: " big kim ", mask: 7 }, mine), "own");
    assert.equal(versus({ score: 500, callsToBingo: 18, nickname: "Other", mask: 7 }, mine), "tied");
    assert.equal(versus({ score: 500, callsToBingo: 18, nickname: "Big Kim", mask: 3 }, mine), "tied");
  });
});
