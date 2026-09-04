import type { QuestDef, QuestProgress } from "@/lib/api";
import { pickText } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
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
            <div className="flex items-baseline justify-center gap-2">
              <h2 className="border-b border-gold/40 pb-1.5 font-regal text-sm font-bold uppercase tracking-[0.18em] text-gold sm:text-base sm:tracking-[0.25em]">
                {windowLabel[window] ?? window}
              </h2>
              <span className="font-mono text-xs text-cream-muted">
                {doneCount}/{group.length}
              </span>
            </div>

            <ul className="space-y-1.5">
              {group.map((quest) => {
                const { count, completed } = progressFor(quest);

                return (
                  <li key={quest.id} className="flex items-center gap-2 px-1 py-2.5 sm:gap-3">
                    <span
                      className={`min-w-0 flex-1 truncate text-sm sm:text-base ${completed ? "text-cream" : "text-cream/75"}`}
                    >
                      {pickText(quest.title, locale)}
                    </span>

                    {/* Dotted connector line: keeps the numbers right-aligned
                        regardless of how long the quest title runs. Hidden on
                        phone - there, the space is more useful for the quest title. */}
                    <span aria-hidden className="hidden h-px flex-1 border-b border-dotted border-cream/20 sm:block" />

                    <span className="shrink-0 font-mono text-sm text-cream-muted sm:text-base">
                      [{count}/{quest.target}]
                    </span>

                    <span
                      aria-hidden
                      className={`grid size-6 shrink-0 place-items-center rounded border text-sm font-bold ${
                        completed
                          ? // Gold, not green: `gold` is this language's
                            // "achieved" highlight (spec 2026-09-04 §1) and the
                            // only accent besides arctic on the night-frost palette.
                            "border-gold/70 bg-gold/15 text-gold"
                          : "border-cream/25 text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                    <span className="sr-only">
                      {completed ? t.done : `${count}/${quest.target}`} · +{quest.reward.xp} {t.table.reward}
                    </span>

                    <span className="w-11 shrink-0 text-right font-mono text-[0.65rem] text-cream-muted sm:w-16 sm:text-xs">
                      +{quest.reward.xp}xp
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
