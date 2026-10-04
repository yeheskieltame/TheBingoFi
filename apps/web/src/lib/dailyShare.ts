/**
 * Client-side Daily Challenge share card (docs/social-growth.mdx) - a one-line
 * headline plus a 5x5 emoji grid showing which cells were marked by the
 * time BINGO was reached. Board numbers are never included, so sharing a
 * result doesn't spoil the puzzle for friends who haven't played it yet.
 *
 * Moved here from packages/engine/src/daily/share.ts (Phase 2 i18n Task
 * 6): the server can only ever pick ONE language ahead of time, so it used
 * to send both an `id` and `en` string and the client picked one - that
 * broke the moment `id` was retired for `en`/`ko` (a Korean player saw an
 * English card). Rendering the card here, from the ACTIVE dictionary, means
 * it always matches whatever locale the viewer has selected, and a future
 * locale only ever needs a new dictionary entry, never a code change.
 */

import { BOARD_DIM, indexOf } from "@thebingofi/engine";
import type { DailyPlayResponse } from "@thebingofi/protocol";

import type { AppDictionary } from "../i18n/index.ts";

/** Built only from the POST /daily/play response - nothing here needs the day's call order. */
type ShareInput = Pick<DailyPlayResponse, "number" | "callsToBingo" | "markedAtBingo">;

const MARKED = "🟩";
const UNMARKED = "⬜";

/**
 * `daily.result.shareHeadline` in the active dictionary holds a template
 * with `{n}`/`{calls}` placeholders (en "TheBingoFi #{n} — 5 lines in
 * {calls} calls", ko "TheBingoFi #{n} — {calls}번 만에 5라인") - a plain
 * `.replace()` pass swaps both in. Kept as a dictionary template (rather
 * than composing words in code, the way the old engine/share.ts did per
 * locale) so this function never has to know which locales exist.
 */
function headlineFor(result: Pick<ShareInput, "number" | "callsToBingo">, dict: AppDictionary): string {
  return dict.daily.result.shareHeadline
    .replace("{n}", String(result.number))
    .replace("{calls}", String(result.callsToBingo));
}

/**
 * Formats `result` into a shareable text block: the localized headline
 * line, then 5 newline-joined rows of emoji grid - identical shape/logic to
 * the old server-side shareCard() this replaces.
 */
export function buildShareCard(result: ShareInput, dict: AppDictionary): string {
  const lines = [headlineFor(result, dict)];

  for (let row = 0; row < BOARD_DIM; row++) {
    let line = "";
    for (let col = 0; col < BOARD_DIM; col++) {
      line += result.markedAtBingo[indexOf(row, col)] ? MARKED : UNMARKED;
    }
    lines.push(line);
  }

  return lines.join("\n");
}
