"use client";

import { useCallback, useSyncExternalStore } from "react";

const KEY = "thebingofi:muted";
const EVENT = "thebingofi:muted";
const NONE = "[]";

/** The key a muted author is remembered by: their wallet, else their account's opaque key, else (older servers) their name. */
export function muteKey(author: {
  readonly nickname: string;
  readonly wallet?: string;
  readonly author?: string;
}): string {
  return author.wallet ?? (author.author ? `author:${author.author}` : `name:${author.nickname.toLowerCase()}`);
}

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? NONE;
  } catch {
    return NONE;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Players this browser chose to stop seeing in the Clubhouse - local only, nobody is told. */
export function useMutedPlayers() {
  const raw = useSyncExternalStore(subscribe, read, () => NONE);
  const muted = new Set<string>(JSON.parse(raw) as string[]);

  const toggle = useCallback((key: string) => {
    const next = new Set<string>(JSON.parse(read()) as string[]);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    try {
      localStorage.setItem(KEY, JSON.stringify([...next]));
    } catch {
      // Storage blocked: the mute just doesn't stick.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);

  const clear = useCallback(() => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing stored to clear.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return { muted, toggle, clear };
}
