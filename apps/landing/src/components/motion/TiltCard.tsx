"use client";

import { useEffect, type PointerEvent, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";

/** The plan's tilt ceiling: 10° on each axis, never more. */
const MAX_TILT = 10;

/** The plan's motion vocabulary, used verbatim. */
const SPRING = { stiffness: 120, damping: 20 } as const;

/**
 * How deep the card sits in its own perspective. Shallower than the skill
 * deck's 1000px (`.card-stage` in globals.css) because a tilt this small needs
 * a strong vanishing point to read at all.
 */
const PERSPECTIVE = 900;

export interface TiltCardProps {
  readonly children: ReactNode;
  /** Layout classes for the tilt wrapper; the card itself styles its own surface. */
  readonly className?: string;
  /**
   * Hold the card flat and ignore the pointer. The skill deck uses it so only
   * the card in front tilts; the mode and community grids never pass it.
   */
  readonly disabled?: boolean;
}

/**
 * A card that leans towards the pointer. The wrapper owns the perspective and
 * the two rotations; its child keeps its own hover lift, so a keyboard or
 * touch visitor - who never produces a mouse pointermove - still gets the full
 * hover state and loses only the parallax.
 *
 * Under `prefers-reduced-motion: reduce` the handlers return immediately and
 * the springs stay at 0, so the card is simply flat.
 */
export function TiltCard({ children, className = "", disabled = false }: TiltCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const tiltX = useMotionValue(0);
  const tiltY = useMotionValue(0);
  const rotateX = useSpring(tiltX, SPRING);
  const rotateY = useSpring(tiltY, SPRING);

  // A card that is turned away mid-tilt would otherwise keep the angle it had
  // when the pointer left it.
  useEffect(() => {
    if (!disabled) return;
    tiltX.set(0);
    tiltY.set(0);
  }, [disabled, tiltX, tiltY]);

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    // Touch and pen "hover" is a tap: it would snap the card to one angle and
    // leave it there, so only a real mouse drives the tilt.
    if (disabled || prefersReducedMotion || event.pointerType !== "mouse") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const fromCentreX = (event.clientX - bounds.left) / bounds.width - 0.5;
    const fromCentreY = (event.clientY - bounds.top) / bounds.height - 0.5;
    // Pointer below the middle pushes the card's bottom edge away, which is a
    // NEGATIVE rotateX - the card leans into the cursor rather than away.
    tiltX.set(-fromCentreY * 2 * MAX_TILT);
    tiltY.set(fromCentreX * 2 * MAX_TILT);
  }

  function handleLeave() {
    tiltX.set(0);
    tiltY.set(0);
  }

  return (
    <div
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={{ perspective: PERSPECTIVE }}
      className={className}
    >
      <motion.div style={{ rotateX, rotateY }} className="h-full">
        {children}
      </motion.div>
    </div>
  );
}
