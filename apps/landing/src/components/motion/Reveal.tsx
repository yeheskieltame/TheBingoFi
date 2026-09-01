"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";

/** How far a section's content rises as it enters. */
const RISE = 24;
const DURATION = 0.5;
/** Ease-out: fast off the mark, settles without a bounce. */
const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
/**
 * How much of the block has to be on screen before it plays. `"some"` rather
 * than a fraction: a fraction is measured against the ELEMENT, so a section
 * taller than the viewport could never reach it and would stay at `opacity: 0`
 * forever - a trap that only springs once someone writes longer copy.
 */
const IN_VIEW_AMOUNT = "some" as const;

export interface RevealProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * The one scroll animation below the hero: a section's content fades and rises
 * once, the first time it comes into view. Everything else on the page is
 * still until you touch it (plan, "Design system" - the signature is the
 * stage, the rest stays quiet).
 *
 * The server renders the content VISIBLE - no `opacity: 0` reaches the HTML,
 * so a crawler and a JS-less visitor see the whole page. The hidden start
 * state is armed after hydration and only for blocks that are below the fold
 * at that moment (`getBoundingClientRect().top > innerHeight`), which is why
 * a section already on screen never flashes: it simply stays where it is.
 * Arming is instant (`duration: 0`) because it happens off screen; only the
 * reveal itself is animated.
 */
export function Reveal({ children, className }: RevealProps) {
  const prefersReducedMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: IN_VIEW_AMOUNT });
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const element = ref.current;
    if (element && element.getBoundingClientRect().top > window.innerHeight) setArmed(true);
  }, [prefersReducedMotion]);

  const hidden = armed && !inView;

  return (
    <motion.div
      ref={ref}
      // No initial state: the element mounts exactly as the server drew it.
      initial={false}
      animate={hidden ? { opacity: 0, y: RISE } : { opacity: 1, y: 0 }}
      transition={hidden ? { duration: 0 } : { duration: DURATION, ease: EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
