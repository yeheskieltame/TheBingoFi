/**
 * Module-level session store for useSyncExternalStore: one answer to "who is
 * signed in" for React and for the API client's token getter.
 */

import { loadSession, saveSession, type AdminSession, type StorageLike } from "./session.ts";

export interface SessionStore {
  /** The session, or null when signed out. Stable reference between changes. */
  get(): AdminSession | null;
  set(next: AdminSession | null): void;
  subscribe(listener: () => void): () => void;
}

export function createSessionStore(getStorage: () => StorageLike | undefined): SessionStore {
  let current: AdminSession | null | undefined;
  const listeners = new Set<() => void>();

  const get = (): AdminSession | null => {
    if (current === undefined) current = loadSession(getStorage());
    return current;
  };

  return {
    get,
    set(next) {
      if (next === get()) return;
      current = next;
      saveSession(getStorage(), next);
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function browserStorage(): StorageLike | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

export const sessionStore = createSessionStore(browserStorage);
