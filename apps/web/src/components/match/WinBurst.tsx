"use client";

import { type CSSProperties, useEffect, useRef } from "react";

import { WIN_BURST_FALLBACK_MS, winParticles, type WinParticleTone } from "@/lib/winSequence";

export interface WinBurstProps {
  /** Called once, when every animation has finished (or the fallback deadline passed) - the parent unmounts the burst. */
  readonly onDone: () => void;
}

/** Frost and glacier are the app's own palette; amber is the minority gold accent (see lib/winSequence.ts's WinParticleTone). */
const TONE_CLASS: Record<WinParticleTone, string> = {
  frost: "bg-frost shadow-[0_0_12px_2px_rgba(248,251,255,0.9)]",
  glacier: "bg-glacier shadow-[0_0_12px_2px_rgba(120,190,255,0.85)]",
  amber: "bg-amber-300 shadow-[0_0_12px_2px_rgba(252,211,77,0.85)]",
};

const PARTICLES = winParticles();

/**
 * The winning moment's burst: one expanding `win-burst` ring plus a fan of
 * DOM particles, both centred on the result card.
 *
 * Decoration only - `aria-hidden` and `pointer-events-none`, over a card
 * whose content is already complete and readable underneath (the plan's
 * readability rule). The parent renders it for the length of the sequence
 * and drops it again, so the settled card carries ZERO extra DOM nodes.
 *
 * Retirement is "`animationend` AND a timer", the same rule LineSweep
 * follows: `animationend` bubbles, so this element counts one per child and
 * reports as soon as all of them are in; the timer is what covers an
 * animation that never runs at all (reduced motion sets `display: none` on
 * both keyframes, and a removed element fires no event) or one interrupted
 * by a tab going to the background.
 */
export default function WinBurst({ onDone }: WinBurstProps) {
  // Refs, not state: counting completions must not re-render the burst
  // mid-flight, and `done` makes the two paths (event, timer) idempotent.
  const finishedRef = useRef(0);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  // Kept current by its own effect rather than written during render, so the
  // timer below can depend on nothing and never restart mid-burst.
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDoneRef.current();
    }, WIN_BURST_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, []);

  function handleAnimationEnd() {
    finishedRef.current += 1;
    // 1 ring + every particle. Anything less and the last dots would be
    // yanked out of the DOM mid-flight.
    if (doneRef.current || finishedRef.current < PARTICLES.length + 1) return;
    doneRef.current = true;
    onDoneRef.current();
  }

  return (
    <div
      aria-hidden
      onAnimationEnd={handleAnimationEnd}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      <span className="absolute left-1/2 top-1/2 size-40 -translate-x-1/2 -translate-y-1/2 animate-win-burst rounded-full border-[3px] border-frost/90 shadow-[0_0_40px_rgba(120,190,255,0.45)]" />
      {PARTICLES.map((particle, index) => {
        const radians = (particle.angleDeg * Math.PI) / 180;
        return (
          <span
            key={index}
            className={`absolute left-1/2 top-1/2 animate-win-particle rounded-full ${TONE_CLASS[particle.tone]}`}
            style={
              {
                width: `${particle.sizePx}px`,
                height: `${particle.sizePx}px`,
                // The keyframe reads these three; the trigonometry stays here so
                // lib/winSequence.ts can be pure data (a bearing and a distance).
                "--particle-x": `${Math.round(Math.sin(radians) * particle.distancePx)}px`,
                "--particle-y": `${Math.round(-Math.cos(radians) * particle.distancePx)}px`,
                "--particle-delay": `${particle.delayMs}ms`,
                "--particle-duration": `${particle.durationMs}ms`,
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
