import type { ProgressionView } from "@thebingofi/protocol";

import { avatarTint } from "./avatarTint.ts";

/**
 * Everything components/shell/PlayerChip.tsx prints, derived once as plain
 * data so the rules below are unit-testable without a DOM (see
 * lib/shellNav.ts's note). app/profile/page.tsx (the own-account page) reads
 * the same three identity fields - name, initial, tint - rather than
 * re-deriving them, so a rename tints the disc identically in both places.
 *
 * Honesty rule (CLAUDE.md: the server is authoritative): nothing here is
 * invented. `level`/`xpPercent` come straight off the server's
 * ProgressionView, and `null` progression - a real account whose fetch has
 * not landed yet - reports `level: null` so the chip renders no level rather
 * than a plausible-looking guess. The zeroed level-1 view a guest sees is
 * built by hooks/useProgression.ts from the engine's own curve, not here.
 */
export interface PlayerChipDisplay {
  /** Trimmed nickname, or null when there is none - the caller prints the localized `shell.guest`. */
  readonly name: string | null;
  /** First letter of the nickname for the avatar disc, or null (the caller draws a person icon instead). */
  readonly initial: string | null;
  /** Tailwind class from lib/avatarTint.ts. */
  readonly tint: string;
  /** Server-reported level, or null while a known account's progression is still loading. */
  readonly level: number | null;
  /** How full the XP bar is, 0-100. */
  readonly xpPercent: number;
}

export function playerChipDisplay(
  progression: ProgressionView | null,
  accountId: string | null,
  nickname: string,
): PlayerChipDisplay {
  const trimmed = nickname.trim();
  const name = trimmed.length > 0 ? trimmed : null;
  return {
    name,
    initial: name ? name.slice(0, 1).toUpperCase() : null,
    // The accountId is the stable identity, so the disc keeps its color
    // across a rename; a guest who has never handshaken only has a nickname.
    tint: avatarTint(accountId ?? trimmed),
    level: progression?.level ?? null,
    xpPercent: progression ? xpPercent(progression) : 0,
  };
}

/**
 * `xpForNextLevel` is the level's SIZE (the engine's constant LEVEL_XP), not
 * "xp still to go" - so the fraction is xpIntoLevel / xpForNextLevel. Clamped
 * both ways, and a non-positive size reads as an empty bar rather than a
 * division by zero. Exported because Home's PlayerBanner fills a level RING
 * from the same number the chip's bar uses - one rule, two shapes.
 */
export function xpPercent(progression: ProgressionView): number {
  if (progression.xpForNextLevel <= 0) return 0;
  const fraction = progression.xpIntoLevel / progression.xpForNextLevel;
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}
