import assert from "node:assert/strict";
import { test } from "node:test";

import { DEMO_BOARDS, demoFrames } from "./learnDemo.ts";

test("the rival board is a permutation of 1-25", () => {
  assert.deepEqual(
    [...DEMO_BOARDS.rival].sort((a, b) => a - b),
    DEMO_BOARDS.you,
  );
});

test("demoFrames alternates callers, never repeats a number, and ends on a BINGO", () => {
  const frames = demoFrames();
  const last = frames.at(-1)!;
  assert.equal(new Set(last.called).size, last.called.length);
  frames.forEach((frame, i) => assert.equal(frame.caller, i % 2 === 0 ? "you" : "rival"));
  assert.ok(Math.max(last.lines.you, last.lines.rival) >= 5, "someone reaches 5 lines");
  assert.ok(
    frames.slice(0, -1).every((f) => Math.max(f.lines.you, f.lines.rival) < 5),
    "it stops at the first BINGO",
  );
});
