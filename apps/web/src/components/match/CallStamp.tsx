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

/**
 * How long a chip stays on screen before it starts fading. Controller ruling
 * (Task 2 review round 1, I1): the 0.35s `call-drop` (globals.css) plus a
 * ~0.2s stationary hold once it has landed, so the digit it covers is
 * readable again 650ms (this + CALL_STAMP_FADE_MS) after the call - never the
 * 920ms the first cut left on screen.
 */
const CALL_STAMP_HOLD_MS = 550;

/** The fade-out that follows the hold. 650ms hold + fade end to end (I1). */
const CALL_STAMP_FADE_MS = 100;

/**
 * Gap between chips of the same batch - a Double Call lands two numbers in
 * one snapshot and they read as a one-two, not a pile. This only delays the
 * SECOND chip's own start; each chip's own drop-hold-fade is still <= 650ms
 * measured from ITS start, never stretched by its sibling (I1).
 */
const CALL_STAMP_STAGGER_MS = 250;

/**
 * Horizontal distance between chip slots, in px. Each chip's slot is frozen
 * at mount alongside its stagger delay (M3), so a chip's position never
 * depends on how many siblings are currently alive - nothing ever moves
 * because a sibling arrived or was consumed.
 */
const CALL_STAMP_SLOT_STEP_PX = 64;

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
    <div aria-hidden className="pointer-events-none absolute inset-0 z-20">
      {calls.map((call, index) => (
        <Chip key={call.id} id={call.id} value={call.value} index={index} onDone={onDone} />
      ))}
    </div>
  );
}

interface ChipProps extends StampedCall {
  readonly index: number;
  readonly onDone: (id: number) => void;
}

/**
 * One chip. Both its stagger delay and its horizontal slot are frozen at
 * mount (`useState(index)`): the prop shifts as earlier chips are consumed,
 * and re-reading it would restart an animation that has already played, or
 * shift a chip that is already on screen (M3). The consequence is small and
 * deliberate - a call that lands while a previous chip is still on screen
 * inherits that chip's slot and waits its 250ms, which is exactly the pacing
 * we want, and the survivor of a consumed sibling never re-centres.
 */
function Chip({ id, value, index, onDone }: ChipProps) {
  const [slot] = useState(index);
  const delay = slot * CALL_STAMP_STAGGER_MS;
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
    // Two elements: the outer one owns the fade and the slot position (an
    // absolute offset, not flex layout - a delayed sibling must never
    // reserve space while invisible, and a consumed sibling must never move
    // the survivor, M3), the inner one owns the drop. A CSS animation with
    // `both` fill wins over inline styles even after it ends, so the opacity
    // fade cannot live on the animated element itself.
    <span
      className="absolute left-1/2 top-1/2 transition-opacity motion-reduce:transition-none"
      style={{
        opacity: fading ? 0 : 1,
        transform: `translate(calc(-50% + ${slot * CALL_STAMP_SLOT_STEP_PX}px), -50%)`,
        transitionDuration: `${CALL_STAMP_FADE_MS}ms`,
      }}
    >
      <span
        // Glacier body, solid frost ring. Both are needed: half the board is
        // frost white (marked) and, on my own turn, the other half is glacier
        // (callable) - so the chip has to carry an edge that separates it from
        // either. The blue body is the same "just called" colour the ticker's
        // newest chip wears. size-14 (56px, I1) sits inside one board cell
        // (the smallest cell pitch is ~61px) instead of covering it and its
        // eight neighbours. The chip is anchored to the BOARD'S centre, not to
        // the called cell - it does not track cell positions (NEW-M10).
        className="flex size-14 animate-call-drop items-center justify-center rounded-2xl bg-glacier-deep font-display text-xl font-bold tabular-nums text-frost shadow-2xl shadow-night/80 ring-4 ring-frost"
        style={{ animationDelay: `${delay}ms` }}
      >
        {value}
      </span>
    </span>
  );
}
