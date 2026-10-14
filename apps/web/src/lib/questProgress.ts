import type { QuestDef, QuestProgress } from "@thebingofi/protocol";

/**
 * One quest row as the quest list prints it. GET /quests/progress serves only
 * the current day/week/season's rows, so a quest has one row at most. The
 * count never reads past the target ("58/1"): a done quest is target/target,
 * even after the back office raised its target.
 */
export function questRowProgress(
  quest: Pick<QuestDef, "id" | "target">,
  progress: readonly QuestProgress[] | null,
): { readonly count: number; readonly completed: boolean } {
  const entry = progress?.find((row) => row.questId === quest.id);
  const completed = entry?.completed ?? false;
  return { count: completed ? quest.target : Math.min(entry?.count ?? 0, quest.target), completed };
}
