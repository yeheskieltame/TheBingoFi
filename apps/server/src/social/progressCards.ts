/**
 * Which Clubhouse cards a player's progress is worth. The feed is shared by
 * everyone, so routine progress stays off it: daily quests (cleared by
 * everyone, every day) post nothing, and a level-up posts only on a
 * LEVEL_CARD_STEP milestone, once per level and at most once per
 * LEVEL_CARD_GAP_MS per player. realtime/server.ts applies the same rules to
 * every quest event, inside a match call or not (a skill, a shared result, a
 * referral).
 */
import { levelForXp } from "@thebingofi/engine/progression";
import type { QuestDef } from "@thebingofi/engine/quest";
import type { ActivityData } from "@thebingofi/protocol";

import { setBounded } from "../boundedMap.ts";

/** Only every LEVEL_CARD_STEP-th level is announced. */
export const LEVEL_CARD_STEP = 5;
/** At most one level card per player in this window, like a win card. */
export const LEVEL_CARD_GAP_MS = 10 * 60_000;

/** What quest events did for one account: the quests they completed and the XP they moved. */
export interface ProgressOutcome {
  readonly completed: readonly QuestDef[];
  readonly xpBefore: number;
  readonly xpAfter: number;
}

/** Two outcomes of the same account (one call can carry several events) as one. */
export function mergeOutcomes(a: ProgressOutcome | undefined, b: ProgressOutcome): ProgressOutcome {
  if (!a) return b;
  return {
    completed: [...a.completed, ...b.completed],
    xpBefore: Math.min(a.xpBefore, b.xpBefore),
    xpAfter: Math.max(a.xpAfter, b.xpAfter),
  };
}

/** The highest LEVEL_CARD_STEP milestone in (levelBefore, levelAfter], if any. */
export function milestoneLevel(levelBefore: number, levelAfter: number): number | undefined {
  const milestone = Math.floor(levelAfter / LEVEL_CARD_STEP) * LEVEL_CARD_STEP;
  return milestone > levelBefore && milestone > 0 ? milestone : undefined;
}

/**
 * Decides level cards for one server. The check and the claim happen with no
 * await in between, so two overlapping calls for the same player (a call
 * still writing while the next one runs) can never both announce a level.
 */
export function createLevelCardGate(gapMs: number = LEVEL_CARD_GAP_MS) {
  // ponytail: process-wide state, like the win-card gap; one server process today.
  const last = new Map<string, { readonly level: number; readonly at: number }>();
  /** The milestone level to announce for this jump, or undefined; a returned level is claimed. */
  return (accountId: string, levelBefore: number, levelAfter: number, now: number = Date.now()) => {
    const level = milestoneLevel(levelBefore, levelAfter);
    if (level === undefined) return undefined;
    const previous = last.get(accountId);
    if (previous && (level <= previous.level || now - previous.at < gapMs)) return undefined;
    setBounded(last, accountId, { level, at: now });
    return level;
  };
}

export type LevelCardGate = ReturnType<typeof createLevelCardGate>;

/** The cards an outcome is worth: weekly and season quests (not dailies), then a milestone level. */
export function progressCards(
  accountId: string,
  outcome: ProgressOutcome,
  gate: LevelCardGate,
  now: number = Date.now(),
): ActivityData[] {
  const cards: ActivityData[] = [];
  const titles = outcome.completed.filter((quest) => quest.window !== "daily").map((quest) => quest.title);
  if (titles.length > 0) cards.push({ kind: "quest_completed", titles });
  const level = gate(accountId, levelForXp(outcome.xpBefore).level, levelForXp(outcome.xpAfter).level, now);
  if (level !== undefined) cards.push({ kind: "level_up", level });
  return cards;
}
