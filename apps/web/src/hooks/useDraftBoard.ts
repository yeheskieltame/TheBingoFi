"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { BOARD_SIZE, MIN_NUMBER, validateBoard, type BoardValidationResult } from "@thebingofi/engine";

/** A fresh shuffled permutation of MIN_NUMBER..MAX_NUMBER (Fisher-Yates). */
function shuffledNumbers(): number[] {
  const numbers = Array.from({ length: BOARD_SIZE }, (_, i) => MIN_NUMBER + i);
  for (let i = numbers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [numbers[i], numbers[j]] = [numbers[j]!, numbers[i]!];
  }
  return numbers;
}

/** The ordered 1..25 board - pure, so it is byte-identical on the server and the first client render. */
function orderedNumbers(): number[] {
  return Array.from({ length: BOARD_SIZE }, (_, i) => MIN_NUMBER + i);
}

/** Mount-state never changes after hydrate, so there is nothing to subscribe to (same trick as useStoredAccountId.ts / app/page.tsx's `mounted`). */
const subscribeNoop = () => () => {};

/**
 * Draft-board editing state: the 25 numbers (row-major, same layout as
 * engine's Board) plus the "select a cell, select a second cell to swap
 * them" interaction CLAUDE.md/API.md describe. Reused by both /play/match's
 * draft phase (draft:submit) and /daily (POST /daily/play) - both just
 * need "let the player arrange 1-25 on a 5x5 board", nothing room-specific
 * lives here.
 *
 * Hydration fix (phase-14 playtest report, test 8): `numbers` used to be
 * seeded with `shuffledNumbers()` via a lazy `useState` initializer, so the
 * server render and the first client render each called `Math.random()`
 * independently and produced two different permutations - a hydration
 * mismatch on every /daily load. (The match draft phase escaped it only by
 * luck: DraftBoard there is gated on `room.phase === "draft"`, a phase the
 * client only reaches after the socket connects post-hydration, so the
 * mismatched initial board was never actually rendered before hydration -
 * /daily renders its board unconditionally, so it always hit the mismatch.)
 *
 * Fix: seed state with the ORDERED board (pure, identical both renders),
 * then shuffle once, gated on the `hydrated` flag - the same
 * `useSyncExternalStore` idiom as useStoredAccountId.ts and app/page.tsx's
 * `mounted` (server snapshot `false`, client snapshot `true`, so the first
 * client pass still matches SSR and hydrates clean). The shuffle itself
 * deliberately does NOT live in a `useEffect` - `react-hooks/set-state-in-effect`
 * rejects a synchronous setState at an effect's top - it instead uses React's
 * documented "adjust state during rendering" pattern: call the setter
 * directly in the render body, inside a condition, guarded by a second piece
 * of STATE (not a ref - `react-hooks/refs` in this repo's lint forbids
 * reading `ref.current` during render) so it fires exactly once.
 * `react-hooks/set-state-in-render` (also enabled here) only flags an
 * UNCONDITIONAL setState in render; a conditionally-guarded one is the
 * sanctioned exception, since React discards and immediately re-renders
 * before anything commits to the screen - so nothing extra ever paints. Net
 * visible effect: the ordered board is what SSR and the hydration frame
 * render (the deliberate SSR-honest trade-off), and it flips to a shuffled
 * permutation in that same pass, before the user can interact with it.
 */
export function useDraftBoard() {
  const [numbers, setNumbers] = useState<number[]>(orderedNumbers);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [shuffledOnce, setShuffledOnce] = useState(false);

  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  if (hydrated && !shuffledOnce) {
    setShuffledOnce(true);
    setNumbers(shuffledNumbers());
  }

  const validation: BoardValidationResult = useMemo(() => validateBoard(numbers), [numbers]);

  const shuffle = useCallback(() => {
    setNumbers(shuffledNumbers());
    setSelectedIndex(null);
  }, []);

  /** Swap the numbers at two cell indexes (used by click-to-swap and drag & drop). */
  const swapCells = useCallback((a: number, b: number) => {
    if (a === b || a < 0 || b < 0 || a >= BOARD_SIZE || b >= BOARD_SIZE) return;
    setNumbers((prevNumbers) => {
      const next = prevNumbers.slice();
      [next[a], next[b]] = [next[b]!, next[a]!];
      return next;
    });
    setSelectedIndex(null);
  }, []);

  /**
   * Click a cell: first click selects it, second click swaps it with the
   * first (clicking the same cell twice deselects). NOTE: the swap must NOT
   * be queued from inside the setSelectedIndex updater - updaters are pure
   * and StrictMode double-invokes them, which queued the swap twice and
   * cancelled it out.
   */
  const selectCell = useCallback(
    (index: number) => {
      if (selectedIndex === null) {
        setSelectedIndex(index);
      } else if (selectedIndex === index) {
        setSelectedIndex(null);
      } else {
        swapCells(selectedIndex, index);
      }
    },
    [selectedIndex, swapCells],
  );

  return { numbers, selectedIndex, validation, shuffle, selectCell, swapCells };
}
