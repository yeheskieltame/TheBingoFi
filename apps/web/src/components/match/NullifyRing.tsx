"use client";

import type { CSSProperties, ReactNode } from "react";

export interface NullifyRingProps {
  /** How long the server's Nullify window is, in ms - see the honesty note below. */
  readonly windowMs: number;
  /** Whole seconds left, from SkillPanel's existing interval. `null` hides the digit but keeps the banner. */
  readonly secondsLeft: number | null;
  /** The banner's headline: "Awaiting a Nullify decision: Wild Daub". */
  readonly label: string;
  /** The banner's existing Nullify / Pass buttons, passed through untouched. */
  readonly children?: ReactNode;
}

/** SVG user units. The viewBox is 40x40, so a radius of 17 leaves room for the 4-unit stroke. */
const RING_RADIUS = 17;

/** Derived, never hardcoded: the CSS keyframe animates `stroke-dashoffset` from 0 to exactly this. */
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * The Nullify window: the existing amber `pulse-glow` banner, now wrapped
 * around a ring that visibly drains.
 *
 * HONESTY (the plan's server-authoritative rules). The ring is an
 * APPROXIMATION and decoration, nothing more:
 *
 *  - the 15s it draws is the server's real window
 *    (DEFAULT_NULLIFY_TIMEOUT_MS, apps/server/src/realtime/server.ts) - not a
 *    number invented to make a timer look good;
 *  - it starts when THIS CLIENT received the pending skill (the `skill:pending`
 *    broadcast and the `match:state` that carries `pendingSkill` are sent in
 *    the same tick, and this component mounts on that view), so it is already
 *    behind by one network hop, and clock skew can move it further. It will
 *    reach empty slightly after the server does, and the last second is a lie
 *    either way;
 *  - the AUTHORITY over when the window ends is the server's broadcast alone.
 *    That is why nothing here acts on reaching zero: when the window really
 *    closes, `view.pendingSkill` disappears and this whole banner unmounts -
 *    with whatever the ring still had left to draw. A ring at 4 seconds and a
 *    resolved skill is not a bug, it is the server being right.
 *
 * `aria-hidden` on the ring itself: the banner's text and its buttons are the
 * accessible content, and a decorative circle announcing itself would be
 * noise. The seconds digit is real text and stays readable.
 */
export default function NullifyRing({ windowMs, secondsLeft, label, children }: NullifyRingProps) {
  return (
    <div
      role="alert"
      className="animate-pulse-slow space-y-3 rounded-2xl border-2 border-amber-400/70 bg-amber-500/15 p-4 text-center shadow-[0_0_30px_-5px_rgba(251,191,36,0.45)]"
    >
      <p className="flex flex-wrap items-center justify-center gap-2 font-display text-base font-bold text-amber-200">
        {label}
        {secondsLeft !== null && (
          <span className="relative inline-flex size-11 shrink-0 items-center justify-center">
            <svg viewBox="0 0 40 40" aria-hidden className="absolute inset-0 size-full -rotate-90">
              <circle cx="20" cy="20" r={RING_RADIUS} fill="none" stroke="rgba(251, 191, 36, 0.25)" strokeWidth="3.5" />
              <circle
                cx="20"
                cy="20"
                r={RING_RADIUS}
                fill="none"
                stroke="#fbbf24"
                strokeWidth="3.5"
                strokeLinecap="round"
                className="animate-nullify-ring"
                style={
                  {
                    strokeDasharray: RING_CIRCUMFERENCE,
                    // The duration is driven from the caller's constant rather
                    // than the stylesheet's own 15s default, so the two can
                    // never drift; the circumference is handed to the keyframe
                    // for the same reason (it is derived from RING_RADIUS).
                    animationDuration: `${windowMs}ms`,
                    "--nullify-ring-circumference": RING_CIRCUMFERENCE,
                  } as CSSProperties
                }
              />
            </svg>
            <span className="relative font-display text-sm font-bold tabular-nums text-amber-100">{secondsLeft}</span>
          </span>
        )}
      </p>
      {children}
    </div>
  );
}
