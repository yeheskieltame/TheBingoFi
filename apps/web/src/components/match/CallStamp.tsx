"use client";

import { useEffect, useState } from "react";

/** One queued call chip - the id is lib/juiceQueue.ts's event id, so it is unique for the whole session. */
export interface StampedCall {
  readonly id: number;
  readonly value: number;
}

export interface CallStampProps {
  readonly calls: readonly StampedCall[];
  /** Called once the chip has finished its life; the parent drops the event. */
  readonly onDone: (id: number) => void;
}

/** How long a chip stays on screen before it starts fading (the 0.55s `call-drop` runs inside this window). */
const CALL_STAMP_HOLD_MS = 700;

/** The fade-out that follows the hold. */
const CALL_STAMP_FADE_MS = 220;

/** Gap between chips of the same batch - a Double Call lands two numbers in one snapshot and they read as a one-two, not a pile. */
const CALL_STAMP_STAGGER_MS = 250;

/**
 * The signature moment: the number that was just called drops onto the board
 * and stamps.
 *
 * Purely decorative - `pointer-events-none` so the board underneath stays
 * clickable, and `aria-hidden` because the board's own cells (`aria-pressed`)
 * and the called-number ticker already carry this information for assistive
 * tech; announcing every call again would be spam.
 */
export default function CallStamp({ calls, onDone }: CallStampProps) {
  if (calls.length === 0) return null;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2">
      {calls.map((call, index) => (
        <Chip key={call.id} id={call.id} value={call.value} delayMs={index * CALL_STAMP_STAGGER_MS} onDone={onDone} />
      ))}
    </div>
  );
}

interface ChipProps extends StampedCall {
  readonly delayMs: number;
  readonly onDone: (id: number) => void;
}

/**
 * One chip. The stagger is frozen at mount (`useState(delayMs)`): the prop
 * shifts as earlier chips are consumed, and re-reading it would restart an
 * animation that has already played. The consequence is small and deliberate
 * - a call that lands while a previous chip is still on screen inherits that
 * chip's slot and waits its 250ms, which is exactly the pacing we want.
 */
function Chip({ id, value, delayMs, onDone }: ChipProps) {
  const [delay] = useState(delayMs);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fade = setTimeout(() => setFading(true), delay + CALL_STAMP_HOLD_MS);
    const done = setTimeout(() => onDone(id), delay + CALL_STAMP_HOLD_MS + CALL_STAMP_FADE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(done);
    };
  }, [delay, id, onDone]);

  return (
    // Two elements: the outer one owns the fade, the inner one owns the drop.
    // A CSS animation with `both` fill wins over inline styles even after it
    // ends, so the opacity fade cannot live on the animated element itself.
    <span
      className="transition-opacity motion-reduce:transition-none"
      style={{ opacity: fading ? 0 : 1, transitionDuration: `${CALL_STAMP_FADE_MS}ms` }}
    >
      <span
        // Glacier body, solid frost ring. Both are needed: half the board is
        // frost white (marked) and, on my own turn, the other half is glacier
        // (callable) - so the chip has to carry an edge that separates it from
        // either. The blue body is the same "just called" colour the ticker's
        // newest chip wears.
        className="flex size-20 animate-call-drop items-center justify-center rounded-2xl bg-glacier-deep font-display text-3xl font-bold tabular-nums text-frost shadow-2xl shadow-night/80 ring-4 ring-frost sm:size-24 sm:text-4xl"
        style={{ animationDelay: `${delay}ms` }}
      >
        {value}
      </span>
    </span>
  );
}
