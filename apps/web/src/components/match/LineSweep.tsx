"use client";

import { useCallback, useEffect, useState } from "react";

import { lineBarStyle } from "@/lib/lineGeometry";

/** One line that was just completed - `lineIndex` is an engine `LINES` index, `id` a lib/juiceQueue.ts event id. */
export interface SweptLine {
  readonly id: number;
  readonly lineIndex: number;
}

export interface LineSweepProps {
  readonly lines: readonly SweptLine[];
  readonly onDone: (id: number) => void;
}

/** Matches the 0.65s `line-sweep` keyframe in globals.css. */
const LINE_SWEEP_MS = 650;

/** Slack so the fallback timer never cuts an animation that is still running. */
const LINE_SWEEP_GRACE_MS = 120;

/** `${id}-${lineIndex}` - the identity one Bar retires by (I4: an event id alone is not unique when a snapshot completes more than one line). */
function barKey(id: number, lineIndex: number): string {
  return `${id}-${lineIndex}`;
}

/**
 * A frost bar sweeping along each line that was just completed, over the
 * board grid.
 *
 * The overlay must be the grid box itself (not the padded panel around it),
 * so the percentages in lib/lineGeometry.ts land on the right cells; it is
 * `pointer-events-none` and `aria-hidden` - the BINGO letters are the
 * accessible signal that a line completed.
 *
 * Retirement is per BAR, not per event (I4): a `lines_completed` event can
 * carry several `lineIndexes` (a Double Call, or a call completing a row and
 * a diagonal at once), each rendered as its own Bar. A finished bar hides
 * only itself here (`hiddenKeys`, keyed on the `(id, lineIndex)` pair); the
 * juice queue's event - and with it every sibling bar the parent still has
 * in `lines` - is only consumed via the real `onDone(id)` once ALL of that
 * event's bars have reported. Today every bar of one event starts together
 * and shares one duration, so this settles in the same frame either way -
 * but the aggregation is what keeps that true if a future stagger (per-line
 * delay on a multi-line completion) makes the bars finish at different times.
 */
export default function LineSweep({ lines, onDone }: LineSweepProps) {
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(new Set());

  const handleBarDone = useCallback((id: number, lineIndex: number) => {
    // Idempotent by construction (a Bar reports via `animationend` AND its
    // own fallback timer): setting a key that is already hidden is a no-op
    // update, so React bails out rather than re-rendering or re-checking
    // completion a second time.
    setHiddenKeys((prev) => {
      const key = barKey(id, lineIndex);
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  useEffect(() => {
    // Group the bars the parent still owes us by event id, and retire the id
    // - calling the real `onDone`, never a local setState - the moment every
    // bar in its group is hidden. `hiddenKeys` itself is not pruned here: a
    // whole match completes at most twelve lines total across every player
    // before someone wins BINGO, and LineSweep remounts at the next phase
    // boundary (play/page.tsx's `key={room.phase}`), so the set's lifetime
    // is one match, not the session.
    const byId = new Map<number, readonly SweptLine[]>();
    for (const line of lines) byId.set(line.id, [...(byId.get(line.id) ?? []), line]);

    for (const [id, bars] of byId) {
      if (bars.every((bar) => hiddenKeys.has(barKey(id, bar.lineIndex)))) onDone(id);
    }
  }, [lines, hiddenKeys, onDone]);

  const visible = lines.filter((line) => !hiddenKeys.has(barKey(line.id, line.lineIndex)));
  if (visible.length === 0) return null;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-xl">
      {visible.map((line) => (
        <Bar key={barKey(line.id, line.lineIndex)} id={line.id} lineIndex={line.lineIndex} onBarDone={handleBarDone} />
      ))}
    </div>
  );
}

interface BarProps extends SweptLine {
  readonly onBarDone: (id: number, lineIndex: number) => void;
}

function Bar({ id, lineIndex, onBarDone }: BarProps) {
  useEffect(() => {
    // Reduced motion removes the sweep outright (globals.css sets
    // `display: none`), and a removed element fires no `animationend` - so
    // the timer, not the event, is what guarantees THIS bar is retired.
    const timer = setTimeout(() => onBarDone(id, lineIndex), LINE_SWEEP_MS + LINE_SWEEP_GRACE_MS);
    return () => clearTimeout(timer);
  }, [id, lineIndex, onBarDone]);

  const style = lineBarStyle(lineIndex);
  if (!style) return null;

  return (
    <span
      className="absolute overflow-hidden rounded-full"
      style={style}
      onAnimationEnd={() => onBarDone(id, lineIndex)}
    >
      <span className="block size-full animate-line-sweep" />
    </span>
  );
}
