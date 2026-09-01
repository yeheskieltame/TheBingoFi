"use client";

import { useSyncExternalStore } from "react";

/**
 * `prefers-reduced-motion: reduce`, read the one way that is safe in a React 19
 * island: through `useSyncExternalStore`, which has a separate server snapshot.
 *
 * `matchMedia` does not exist on the server and must not be read during render
 * on the client either — the first client render has to reproduce the server
 * HTML exactly or hydration tears. So the server snapshot is a flat `false`
 * ("assume full motion"), the first client render agrees with it, and the real
 * answer arrives in the commit that follows. The subscription then keeps the
 * flag live: a visitor who flips the setting in their OS while the page is open
 * gets the hero pinned (or released) without a reload.
 *
 * Reading it costs one re-render per change of the setting and none per frame,
 * which is why the scrub engine may hold it in a closure.
 */
const QUERY = "(prefers-reduced-motion: reduce)";

/**
 * One live `MediaQueryList` for the document, created on first use. React calls
 * `getSnapshot` on every render and after every notification, and `matchMedia`
 * allocates a fresh list object each call — so reading through a singleton is
 * both cheaper and the only way `subscribe` and `getSnapshot` can be talking
 * about the same object. Lazy rather than module-eval: this module is imported
 * on the server, where `window` does not exist.
 */
let list: MediaQueryList | null = null;

function query(): MediaQueryList {
  list ??= window.matchMedia(QUERY);
  return list;
}

function subscribe(onChange: () => void): () => void {
  const media = query();
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const getSnapshot = () => query().matches;

/** Always `false` on the server and on the first client render. */
const getServerSnapshot = () => false;

export function useReducedMotionFlag(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
