"use client";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

import { CHOICE_ACTIVE_CLASS, CHOICE_IDLE_CLASS } from "./choices";

/** Bot difficulty ladder, 1 (near-random) to 10 (always optimal) - server's bot/bot.ts MIN_BOT_LEVEL/MAX_BOT_LEVEL, mirrored here since that module isn't exported to the client. */
const BOT_LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);

/** VS Bot's difficulty ladder (1-10, quest levels starred). */
export default function BotLevelPicker({
  botLevel,
  setBotLevel,
}: {
  readonly botLevel: number;
  readonly setBotLevel: (level: number) => void;
}) {
  const t = strings[useLocale()].landing;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 w-full text-center text-xs uppercase tracking-wide text-cream-muted">
        {t.vsBot.levelLabel}
      </legend>
      {/* Difficulty ladder: the higher the level, the "hotter" its background. */}
      <div className="grid grid-cols-5 gap-1.5">
        {BOT_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            aria-pressed={botLevel === level}
            onClick={() => setBotLevel(level)}
            className={`relative rounded-xl py-2.5 font-display text-sm font-bold transition-all ${
              botLevel === level ? `-translate-y-0.5 ${CHOICE_ACTIVE_CLASS}` : CHOICE_IDLE_CLASS
            }`}
            style={
              botLevel === level
                ? undefined
                : {
                    backgroundColor: `rgba(${120 + level * 10}, ${90 - level * 6}, ${60 - level * 4}, ${0.05 + level * 0.03})`,
                  }
            }
          >
            {level}
            {[1, 3, 5, 7, 10].includes(level) && (
              <span aria-hidden className="absolute right-1 top-0.5 text-[0.6rem] text-gold">
                ★
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="text-center text-xs text-cream-muted">{t.vsBot.levelHint}</p>
      <p className="text-center text-xs text-cream-muted">★ {t.vsBot.questHint}</p>
    </fieldset>
  );
}
