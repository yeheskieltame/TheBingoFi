"use client";

import { useEffect, useRef, type ReactNode } from "react";

export interface Tilt3DProps {
  readonly children: ReactNode;
  /** Sizing/placement of the perspective box. */
  readonly className?: string;
  /** Corner radius class shared by the face and the volume slabs, e.g. "rounded-3xl". */
  readonly radius?: string;
  /** Pointer tilt range in degrees: left-right and up-down. The Animated Cards reference uses 15 / 12. */
  readonly maxY?: number;
  readonly maxX?: number;
  /** Resting rotateX in degrees - a board lies back like a table top. */
  readonly baseX?: number;
  /** "element": follow the pointer over this box (a card in a grid). "window": follow it anywhere (the one board on the stage). */
  readonly track?: "element" | "window";
  /** Thickness in px, drawn as gold-deep slabs behind the face (the reference's stacked layers). 0 = flat. */
  readonly depth?: number;
}

/** The reference's inertia: each frame closes 8% of the gap to the pointer. */
const DAMPING = 0.08;
/** The reference's camera distance. */
const PERSPECTIVE = 1350;

/**
 * Dumb: the Animated Cards reference's 3D treatment for any box - CSS
 * perspective, a pointer-driven tilt that lags the cursor with inertia
 * damping, and real volume from stacked slabs. Children are the front face
 * and keep `preserve-3d`, so a 3D board (match/Tile3D.tsx) stays 3D inside it.
 *
 * Adapted from the reference: the rAF loop sleeps once the tilt has settled
 * instead of running forever, and reduced motion keeps the resting pose with
 * no pointer tilt.
 */
export default function Tilt3D({
  children,
  className = "",
  radius = "",
  maxY = 15,
  maxX = 12,
  baseX = 0,
  track = "element",
  depth = 0,
}: Tilt3DProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const body = bodyRef.current;
    if (!box || !body || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const m = { x: 0, y: 0, targetX: 0, targetY: 0 };
    let frame = 0;
    const tick = () => {
      m.x += (m.targetX - m.x) * DAMPING;
      m.y += (m.targetY - m.y) * DAMPING;
      body.style.transform = `rotateX(${(baseX - m.y * maxX).toFixed(2)}deg) rotateY(${(m.x * maxY).toFixed(2)}deg)`;
      const settled = Math.abs(m.targetX - m.x) + Math.abs(m.targetY - m.y) < 0.001;
      frame = settled ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const onMove = (e: PointerEvent) => {
      // The untransformed box, never the tilting body: its rect would move under the pointer.
      const r =
        track === "window" ? new DOMRect(0, 0, window.innerWidth, window.innerHeight) : box.getBoundingClientRect();
      m.targetX = clamp(((e.clientX - r.left) / r.width) * 2 - 1);
      m.targetY = clamp(((e.clientY - r.top) / r.height) * 2 - 1);
      wake();
    };
    const onLeave = () => {
      m.targetX = 0;
      m.targetY = 0;
      wake();
    };

    const target = track === "window" ? window : box;
    const leaveTarget = track === "window" ? document.documentElement : box;
    target.addEventListener("pointermove", onMove as EventListener);
    leaveTarget.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      target.removeEventListener("pointermove", onMove as EventListener);
      leaveTarget.removeEventListener("pointerleave", onLeave);
    };
  }, [baseX, maxX, maxY, track]);

  const slabs = depth > 0 ? Math.max(2, Math.round(depth / 1.5)) : 0;
  return (
    <div ref={boxRef} className={className} style={{ perspective: PERSPECTIVE }}>
      <div
        ref={bodyRef}
        className="relative h-full w-full [transform-style:preserve-3d]"
        style={{ transform: `rotateX(${baseX}deg)` }}
      >
        {Array.from({ length: slabs }, (_, i) => (
          <span
            key={i}
            aria-hidden
            className={`absolute inset-0 bg-gold-deep ${radius}`}
            style={{ transform: `translateZ(${(-depth / 2 + (i * depth) / slabs).toFixed(2)}px)` }}
          />
        ))}
        <div
          className={`relative h-full w-full [transform-style:preserve-3d] ${radius}`}
          style={depth > 0 ? { transform: `translateZ(${depth / 2}px)` } : undefined}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
