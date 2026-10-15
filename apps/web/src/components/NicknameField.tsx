"use client";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { NICKNAME_MAX_LENGTH } from "@/lib/playerName";

export interface NicknameFieldProps {
  readonly id: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /**
   * The "you still owe a nickname" line, shown only while the field is
   * empty. Defaults to the mode-picking wording the /play hub and its
   * dialogs need; a surface that is NOT picking a mode (Home) passes its
   * own reason instead.
   */
  readonly hint?: string;
}

/**
 * Dumb: nickname input + "fill this in first" hint. Used to stand alone in the
 * landing hero, even though the nickname is only actually needed right before
 * entering a match - so now it lives inside each mode modal (and the
 * join-via-code row), next to the button that needs it. Its value stays a
 * single source of truth in lib/storage.ts, so it only needs to be filled in
 * once.
 */
export default function NicknameField({ id, value, onChange, hint }: NicknameFieldProps) {
  const locale = useLocale();
  const t = strings[locale].landing;
  const empty = value.trim().length === 0;

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs uppercase tracking-wide text-cream-muted">
        {t.nicknameLabel}
      </label>
      <input
        id={id}
        name="nickname"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t.nicknamePlaceholder}
        autoComplete="nickname"
        // Past the server's cap every room entry fails, so the field stops there.
        maxLength={NICKNAME_MAX_LENGTH}
        // A WELL, not a bordered box: the inset reads from `bg-hall-deep`
        // being darker than the card around it, and focus is a gold ring
        // rather than a brightened hairline (spec 2026-09-04 §1).
        className="w-full rounded-full bg-hall-deep px-4 py-2.5 font-display text-sm font-medium text-cream placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
      />
      {empty && <p className="text-xs text-gold">{hint ?? t.nicknameRequiredHint}</p>}
    </div>
  );
}
