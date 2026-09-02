"use client";

import { useEffect } from "react";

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

/**
 * A frost bar sweeping along each line that was just completed, over the
 * board grid.
 *
 * The overlay must be the grid box itself (not the padded panel around it),
 * so the percentages in lib/lineGeometry.ts land on the right cells; it is
 * `pointer-events-none` and `aria-hidden` - the BINGO letters are the
 * accessible signal that a line completed.
 */
export default function LineSweep({ lines, onDone }: LineSweepProps) {
  if (lines.length === 0) return null;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-xl">
      {lines.map((line) => (
        // One event can complete two lines at once (a Double Call), so the
        // event id alone is not a unique key - the pair is.
        <Bar key={`${line.id}-${line.lineIndex}`} id={line.id} lineIndex={line.lineIndex} onDone={onDone} />
      ))}
    </div>
  );
}

interface BarProps extends SweptLine {
  readonly onDone: (id: number) => void;
}

function Bar({ id, lineIndex, onDone }: BarProps) {
  useEffect(() => {
    // Reduced motion removes the sweep outright (globals.css sets
    // `display: none`), and a removed element fires no `animationend` - so
    // the timer, not the event, is what guarantees the moment is retired.
    const timer = setTimeout(() => onDone(id), LINE_SWEEP_MS + LINE_SWEEP_GRACE_MS);
    return () => clearTimeout(timer);
  }, [id, onDone]);

  const style = lineBarStyle(lineIndex);
  if (!style) return null;

  return (
    <span className="absolute overflow-hidden rounded-full" style={style} onAnimationEnd={() => onDone(id)}>
      <span className="block size-full animate-line-sweep" />
    </span>
  );
}
