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
    const last = frames.at(-1)!;
    assert.ok(last.you.line || last.rival?.ghost, `${effect}: the last frame shows the payoff`);
    assert.equal(last.card, "played", `${effect}: the card is played by the end`);
  }
});
