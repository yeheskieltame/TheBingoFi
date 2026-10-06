/**
 * Player progression: XP, level curve, W/L counters. Pure math, no I/O - the
 * server's progressionStore folds GameEvents through applyProgression the
 * same way questStore folds them through quest/quest.ts's applyEvent (one
 * source of truth for what a value means). Season points are Bingo Points
 * now, kept in their own ledger (see ../points/points.ts).
 *
 * Rewards are XP / season points / cosmetics ONLY - never money or tokens
 * (CLAUDE.md non-negotiables).
 */
import type { GameEvent, QuestReward } from "../quest/index.ts";

/** XP for finishing any match, win or lose. */
export const MATCH_PLAYED_XP = 20;
/** Additional XP for winning (a winner gets MATCH_PLAYED_XP + MATCH_WON_XP total per match). */
export const MATCH_WON_XP = 60;
/** XP per level - linear curve (level = floor(xp / LEVEL_XP) + 1); tuning is a data change. */
export const LEVEL_XP = 150;

export interface ProgressionState {
  readonly xp: number;
  readonly wins: number;
  readonly matchesPlayed: number;
}

export const EMPTY_PROGRESSION: ProgressionState = { xp: 0, wins: 0, matchesPlayed: 0 };

export interface LevelInfo {
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForNextLevel: number;
}

/** Level for a raw xp total. Negative/fractional xp is clamped/floored defensively (stores only ever hold ints). */
export function levelForXp(xp: number): LevelInfo {
  const clamped = Math.max(0, Math.floor(xp));
  return { level: Math.floor(clamped / LEVEL_XP) + 1, xpIntoLevel: clamped % LEVEL_XP, xpForNextLevel: LEVEL_XP };
}

/**
 * Folds one gameplay event (plus the rewards of any quests that event just
 * completed) into a progression state. Direct awards: match_played,
 * match_won. Everything else only contributes via quest rewards (their xp;
 * their seasonPoints go to the Bingo Points ledger instead).
 */
export function applyProgression(
  state: ProgressionState,
  event: GameEvent,
  completedRewards: readonly QuestReward[],
): ProgressionState {
  let { xp, wins, matchesPlayed } = state;
  if (event.type === "match_played") {
    xp += MATCH_PLAYED_XP;
    matchesPlayed += 1;
  } else if (event.type === "match_won") {
    xp += MATCH_WON_XP;
    wins += 1;
  }
  for (const reward of completedRewards) {
    xp += reward.xp;
  }
  return { xp, wins, matchesPlayed };
}
