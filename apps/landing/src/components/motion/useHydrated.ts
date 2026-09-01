"use client";

import { useSyncExternalStore } from "react";

/**
 * The hydration flag, read through `useSyncExternalStore` - the one hook with
 * a separate server snapshot. The first client render therefore still answers
 * "not hydrated" and matches the server HTML exactly, and the real answer
 * arrives immediately afterwards with no `useEffect` + `setState` cascade.
 *
 * Every island that has to render one thing on the server and another once the
 * client can read `prefers-reduced-motion` shares this one copy: `HeroStage`,
 * `Snowfield` and `StepBoard`.
 */
const neverChanges = () => () => {};
const isHydrated = () => true;
const isNotHydrated = () => false;

/** `false` on the server and on the first client render, `true` afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(neverChanges, isHydrated, isNotHydrated);
}
