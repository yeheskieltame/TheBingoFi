"use client";

import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";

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
      <label htmlFor={id} className="block text-xs uppercase tracking-wide text-ice/45">
        {t.nicknameLabel}
      </label>
      <input
        id={id}
        name="nickname"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t.nicknamePlaceholder}
        autoComplete="nickname"
        className="w-full rounded-full border border-white/15 bg-night/60 px-4 py-2.5 font-display text-sm font-medium text-frost placeholder:text-ice/35 focus:border-white/35 focus:outline-none"
      />
      {empty && <p className="text-xs text-amber-200/90">{hint ?? t.nicknameRequiredHint}</p>}
    </div>
  );
}
