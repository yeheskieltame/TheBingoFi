"use client";

import { useState } from "react";
import { LuFlag, LuVolumeX } from "react-icons/lu";

import { useLocale } from "@thebingofi/i18n/react";

import { strings } from "@/i18n";

/** What a Plaza post or reply can do about its author: report it (server-side, hides at 3 reports) or mute them (this browser only). */
export interface Moderation {
  readonly onReport: (messageId: string) => Promise<boolean>;
  readonly onMute: (author: { readonly nickname: string; readonly wallet?: string }) => void;
  /** The viewer's own name - no point reporting or muting yourself. */
  readonly self: string;
}

export default function MessageActions({
  message,
  moderation,
}: {
  readonly message: { readonly id: string; readonly nickname: string; readonly wallet?: string };
  readonly moderation: Moderation;
}) {
  const locale = useLocale();
  const t = strings[locale].clubhouse;
  const [reported, setReported] = useState(false);
  if (message.nickname === moderation.self) return null;

  return (
    <>
      <button
        type="button"
        disabled={reported}
        onClick={() => void moderation.onReport(message.id).then((ok) => ok && setReported(true))}
        className="inline-flex items-center gap-1 transition-colors hover:text-cream disabled:opacity-60"
      >
        <LuFlag aria-hidden className="size-3.5" />
        {reported ? t.reported : t.report}
      </button>
      <button
        type="button"
        onClick={() => moderation.onMute(message)}
        className="inline-flex items-center gap-1 transition-colors hover:text-cream"
      >
        <LuVolumeX aria-hidden className="size-3.5" />
        {t.mute}
      </button>
    </>
  );
}
