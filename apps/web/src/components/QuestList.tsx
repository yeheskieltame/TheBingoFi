import type { QuestDef, QuestProgress } from "@/lib/api";
import { pickText } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";

import GoldCoin from "@/components/home/GoldCoin";
import QuestBadge from "@/components/QuestBadge";
import { strings } from "@/i18n";

export interface QuestListProps {
  readonly quests: readonly QuestDef[];
  readonly progress: readonly QuestProgress[] | null;
}

/** Display order for the groups; any other window (if the server adds one) follows after. */
const WINDOW_ORDER = ["daily", "weekly", "season"] as const;

/**
 * Dumb: the GET /quests catalog rendered as "system windows" - one block per
 * window (daily/weekly/season), each row `name … [n/target] ☑`.
 * Progress from GET /quests/progress/:playerId is folded in per row.
 *
 * The row shape is deliberately tabular (monospace numbers in brackets + a
 * checkbox): players scan "what's missing" vertically, and right-aligned
 * numbers read far faster than colorful progress bars.
 */
export default function QuestList({ quests, progress }: QuestListProps) {
  const locale = useLocale();
  const t = strings[locale].quests;

  const windowLabel: Record<string, string> = {
    daily: t.windowDaily,
    weekly: t.windowWeekly,
    season: t.windowSeason,
  };

  const windows = [
    ...WINDOW_ORDER.filter((w) => quests.some((q) => q.window === w)),
    ...Array.from(new Set(quests.map((q) => q.window))).filter(
      (w) => !WINDOW_ORDER.includes(w as (typeof WINDOW_ORDER)[number]),
    ),
  ];

  function progressFor(quest: QuestDef) {
    const entry = progress?.find((p) => p.questId === quest.id);
    const count = entry?.count ?? 0;
    return { count, completed: entry?.completed ?? false };
  }

  return (
    <div className="space-y-7">
      {windows.map((window) => {
        const group = quests.filter((quest) => quest.window === window);
        const doneCount = group.filter((quest) => progressFor(quest).completed).length;

        return (
          <section key={window} className="space-y-3">
            {/* Short underlined sub-heading, like a game quest panel's "GOAL"
                label - a section label, which is the rank of heading GILT
                prints in gold `font-regal` everywhere else (spec 2026-09-04
                §3/§4: `gold` on `hall-deep` is 7.7:1). Its rule goes gold with
                it, so the underline belongs to the letters above it. */}
            <div className="flex items-center justify-center gap-2.5">
              <h2 className="heading-game text-xl sm:text-2xl">{windowLabel[window] ?? window}</h2>
              <span className="rounded-full bg-[#141c48] px-2.5 py-0.5 font-game text-xs text-[#ffe9a3] ring-1 ring-[#ffd66b]/40">
                {doneCount}/{group.length}
              </span>
            </div>

            <ul className="space-y-2.5">
              {group.map((quest) => {
                const { count, completed } = progressFor(quest);
                const percent = Math.min(100, (count / quest.target) * 100);

                return (
                  <li
                    key={quest.id}
                    className={`flex items-center gap-3 rounded-2xl px-3 py-3 ring-1 transition-colors sm:px-4 ${
                      completed
                        ? "bg-[#ffd66b]/10 ring-[#ffd66b]/45"
                        : "bg-hall-deep/60 ring-white/5 hover:ring-[#ffd66b]/25"
                    }`}
                  >
                    <QuestBadge eventType={quest.eventType} done={completed} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate font-display text-sm font-bold text-cream sm:text-base">
                          {pickText(quest.title, locale)}
                        </span>
                        <span className="shrink-0 font-display text-xs font-bold text-cream-muted">
                          {count}/{quest.target}
                        </span>
                      </div>
                      {quest.description && (
                        <p className="truncate text-xs text-cream-muted">{pickText(quest.description, locale)}</p>
                      )}
                      <div
                        aria-hidden
                        className="h-2 w-full overflow-hidden rounded-full bg-[#0a0f2e] ring-1 ring-[#ffd66b]/20"
                      >
                        <div className="bar-game bar-grow h-full rounded-full" style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                    <div aria-hidden className="flex shrink-0 flex-col items-end gap-0.5">
                      {quest.reward.seasonPoints > 0 && (
                        <span className="flex items-center gap-1 font-game text-sm text-[#ffe9a3]">
                          <GoldCoin className="size-4" />
                          {quest.reward.seasonPoints}
                        </span>
                      )}
                      <span className="font-game text-xs text-[#9fb4ff]">+{quest.reward.xp} XP</span>
                    </div>
                    <span className="sr-only">
                      {completed ? t.done : `${count}/${quest.target}`} · +{quest.reward.xp} {t.table.reward}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
