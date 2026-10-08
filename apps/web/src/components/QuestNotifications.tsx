import type { QuestCompletedPayload } from "@thebingofi/protocol";
import { LuCheck } from "react-icons/lu";

import { pickText } from "@thebingofi/i18n";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

export interface QuestNotificationsProps {
  readonly notifications: readonly QuestCompletedPayload[];
}

/** Dumb: plain list of quest:completed events received this session (see /play/match). */
export default function QuestNotifications({ notifications }: QuestNotificationsProps) {
  const locale = useLocale();
  const t = strings[locale].play.quests;

  if (notifications.length === 0) return null;

  // Each completed quest lands as a gold seal, stamped in one after another.
  return (
    <section aria-live="polite" className="flex flex-col items-center gap-2.5">
      <h2 className="font-regal text-[10px] font-bold uppercase tracking-[0.3em] text-gold">{t.title}</h2>
      <ul className="flex flex-wrap justify-center gap-2">
        {notifications.map((notification, index) => (
          <li
            key={`${notification.questId}-${index}`}
            style={{ animationDelay: `${index * 120}ms` }}
            className="animate-stamp inline-flex items-center gap-2 rounded-full bg-card py-1.5 pl-1.5 pr-4 text-sm text-cream shadow-[0_0_16px_-5px_rgb(198_160_84/0.55)] ring-1 ring-gold/45 [animation-fill-mode:backwards]"
          >
            <span
              aria-hidden
              className="grid size-6 place-items-center rounded-full bg-[image:var(--gradient-gilt)] text-hall-deep"
            >
              <LuCheck className="size-3.5" strokeWidth={3} />
            </span>
            {pickText(notification.title, locale)}
          </li>
        ))}
      </ul>
    </section>
  );
}
