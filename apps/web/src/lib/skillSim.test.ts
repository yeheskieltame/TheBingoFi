import assert from "node:assert/strict";
import { test } from "node:test";

import { SKILL_SIMS } from "./skillSim.ts";

const ONE_TO_25 = Array.from({ length: 25 }, (_, i) => i + 1);

test("every skill story uses real boards, marks every lit line, and ends on a visible result", () => {
  for (const [effect, frames] of Object.entries(SKILL_SIMS)) {
    assert.ok(frames.length >= 3, effect);
    for (const frame of frames) {
      for (const board of [frame.you, frame.rival].filter((b) => b !== undefined)) {
        assert.deepEqual(
          [...board.numbers].sort((a, b) => a - b),
          ONE_TO_25,
          `${effect}: a 1-25 board`,
        );
        for (const cell of board.line ?? [])
          assert.ok(board.marked.includes(cell), `${effect}: line cell ${cell} marked`);
        for (const cell of board.ghost ?? [])
          assert.ok(!board.marked.includes(cell), `${effect}: ghost cell stays unmarked`);
      }
    }
  }
});

test("each board's marks match the called list: called means marked, marked means called (or a skill did it)", () => {
  for (const [effect, frames] of Object.entries(SKILL_SIMS)) {
    for (const frame of frames) {
      for (const [side, board] of [
        ["you", frame.you],
        ["rival", frame.rival],
      ] as const) {
        if (!board) continue;
        board.numbers.forEach((n, i) => {
          const called = frame.called.includes(n);
          const bySkill =
            board.daubed?.includes(i) ||
            (effect === "GHOST_CALL" && side === "you" && frame.caption === "s3" && n === 13);
          assert.equal(
            board.marked.includes(i),
            called || Boolean(bySkill),
            `${effect} ${frame.caption} ${side}: cell ${n}`,
          );
        });
      }
    }
  }
});

test("the stories keep their payoff", () => {
  for (const [effect, frames] of Object.entries(SKILL_SIMS)) {
    const last = frames.at(-1)!;
    assert.ok(last.you.line || last.rival?.ghost, `${effect}: the last frame shows the payoff`);
    assert.equal(last.card, "played", `${effect}: the card is played by the end`);
  }
});
