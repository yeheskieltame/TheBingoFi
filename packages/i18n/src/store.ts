/**
 * Tiny reactive locale store (en/ko), backed by localStorage - SSR-safe reads
 * (falls back to DEFAULT_LOCALE off the main thread / before hydration), plus
 * a minimal pub-sub so ./react.ts's useLocale can re-render every subscriber
 * the instant a language switcher changes it, without needing a React Context
 * provider wrapping the whole tree.
 */

import { DEFAULT_LOCALE, isLocale, type Locale } from "./locale.ts";

/** The localStorage key the preference lives under - also read by the app's pre-paint <html lang> script. */
export const LOCALE_STORAGE_KEY = "thebingofi:locale";

type Listener = () => void;

const listeners = new Set<Listener>();

let current: Locale = DEFAULT_LOCALE;
let initialized = false;

function readStored(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;
  current = readStored();
  // A returning player's stored locale, not just a manual switch, decides <html lang>.
  syncDocumentLang();
}

function syncDocumentLang(): void {
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

/** Current locale - DEFAULT_LOCALE during SSR/before hydration, per readStored above. */
export function getLocale(): Locale {
  ensureInitialized();
  return current;
}

export function setLocale(locale: Locale): void {
  ensureInitialized();
  if (current === locale) return;
  current = locale;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Storage unavailable - locale still switches for this tab/session.
    }
  }
  syncDocumentLang();
  for (const listener of listeners) listener();
}

export function subscribeLocale(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
