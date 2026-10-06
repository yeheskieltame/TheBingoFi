"use client";

import { pickText } from "@thebingofi/i18n/text";
import { useLocale } from "@thebingofi/i18n/react";

import { useAnnouncement } from "@/hooks/useAnnouncement";
import { strings } from "@/i18n";

/** The back office's game-wide announcement, closable per announcement. */
export default function AnnouncementBanner() {
  const locale = useLocale();
  const { announcement, dismiss } = useAnnouncement();
  if (!announcement) return null;

  return (
    <div
      role="status"
      className="mb-4 flex items-start justify-between gap-3 rounded-2xl bg-hall-deep px-4 py-3 text-sm text-cream"
    >
      <p className="leading-relaxed">{pickText(announcement.text, locale)}</p>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 rounded-full px-2 text-cream-muted hover:text-cream focus-visible:outline focus-visible:outline-2 focus-visible:outline-arctic"
        aria-label={strings[locale].announcement.close}
      >
        ×
      </button>
    </div>
  );
}
