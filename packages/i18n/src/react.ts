"use client";

import { useSyncExternalStore } from "react";

import { DEFAULT_LOCALE, type Locale } from "./locale.ts";
import { getLocale, subscribeLocale } from "./store.ts";

/**
 * Reactive current locale. The server snapshot is always DEFAULT_LOCALE so
 * server-rendered HTML matches the first client paint (no hydration mismatch);
 * the client re-renders to the stored preference right after mount.
 */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, () => DEFAULT_LOCALE);
}
