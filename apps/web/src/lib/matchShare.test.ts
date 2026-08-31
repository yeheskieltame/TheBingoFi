import assert from "node:assert/strict";
import { test } from "node:test";

import { BOARD_SIZE } from "@thebingofi/engine";
import type { MatchView } from "@thebingofi/protocol";

import { boardAttachmentFrom } from "./matchShare.ts";

/** 1..25 in row-major order, same fixture dailyShare.test.ts uses. */
function identityBoard(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
}

function baseView(overrides: Partial<MatchView>): MatchView {
  return { code: "ABCD", status: "in_progress", calledNumbers: [], players: [], ...overrides };
}

test("boardAttachmentFrom builds numbers+marked from a MatchView fixture", () => {
  const view = baseView({ board: identityBoard(), calledNumbers: [1, 2, 3] });
  const attachment = boardAttachmentFrom(view);
  assert.deepEqual(attachment?.numbers, identityBoard());
  assert.deepEqual(attachment?.marked, [1, 2, 3]);
});

test("boardAttachmentFrom's marked set also includes ghost-called numbers and directly-daubed cells", () => {
  const view = baseView({
    board: identityBoard(),
    calledNumbers: [1],
    ghostNumbers: [7], // marked for this viewer only, per view semantics
    daubedCells: [24], // index 24 -> board value 25 (Wild Daub, position-based)
  });
  const attachment = boardAttachmentFrom(view);
  assert.deepEqual(attachment?.marked, [1, 7, 25]);
});

test("boardAttachmentFrom returns null when the view has no board", () => {
  const view = baseView({ calledNumbers: [1, 2, 3] });
  assert.equal(boardAttachmentFrom(view), null);
});
