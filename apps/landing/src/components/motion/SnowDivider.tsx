"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import snowdrift from "@/assets/snowdrift.webp";
import { useReducedMotionFlag } from "@/components/motion/useReducedMotionFlag";

/** The drift art is 2048×360; the SVG trail is drawn in the same units so it rides the ridge. */
const W = 2048;
const H = 360;

/**
 * The trail follows a quadratic curve laid just below the ridge's silhouette:
 * the crest sits near y 143 and the shoulders lower, and the prints are
 * pressed well into the snow below that line, never above it.
 */
const P0 = { x: 560, y: 222 };
const P1 = { x: 1024, y: 140 };
const P2 = { x: 1480, y: 222 };
const PRINTS = 16;

function point(t: number) {
  const u = 1 - t;
  return {
    x: u * u * P0.x + 2 * u * t * P1.x + t * t * P2.x,
    y: u * u * P0.y + 2 * u * t * P1.y + t * t * P2.y,
  };
}

function heading(t: number) {
  const dx = 2 * (1 - t) * (P1.x - P0.x) + 2 * t * (P2.x - P1.x);
  const dy = 2 * (1 - t) * (P1.y - P0.y) + 2 * t * (P2.y - P1.y);
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/**
 * Left-right-left paw prints walking up to the bear-cat on the crest. The two
 * nearest the crest are skipped so the prints stop at the creature's feet.
 */
const PAWS = Array.from({ length: PRINTS }, (_, i) => {
  const t = 0.04 + (i / (PRINTS - 1)) * 0.92;
  const { x, y } = point(t);
  const angle = heading(t);
  const side = i % 2 === 0 ? -1 : 1;
  const rad = ((angle + 90) * Math.PI) / 180;
  return { x: x + Math.cos(rad) * 9 * side, y: y + Math.sin(rad) * 9 * side, angle, t };
}).filter((paw) => Math.abs(paw.t - 0.5) > 0.06);

/**
 * The seam between two sections: a painted snowdrift ridge (transparent art)
 * with a trail of paw prints walking over it to the round bear-cat from the
 * How to Play corner, now sat on the crest. It overlaps both sections by
 * negative margins in % of the width (so it scales with the art) and hides the
 * cut where the section above clips its corner art.
 *
 * The prints fade in one after another the first time the divider scrolls
 * into view. They render visible on the server, so without JavaScript — or
 * with reduced motion — the trail is simply there.
 */
export function SnowDivider() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotionFlag();
  const [state, setState] = useState<"static" | "waiting" | "shown">("static");

  useEffect(() => {
    const node = ref.current;
    if (!node || reduced) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setState("shown");
          observer.disconnect();
        } else {
          setState((current) => (current === "static" ? "waiting" : current));
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduced]);

  const hidden = state === "waiting";

  return (
    <div ref={ref} aria-hidden className="pointer-events-none relative z-10 -mt-[8.8%] -mb-[8.8%] w-full select-none">
      <Image src={snowdrift} alt="" sizes="100vw" className="h-auto w-full" />
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" fill="#8A94A0">
        {PAWS.map((paw, i) => (
          <g
            key={i}
            transform={`translate(${paw.x} ${paw.y}) rotate(${paw.angle + 90})`}
            className="transition-opacity duration-500 ease-out"
            style={{ opacity: hidden ? 0 : 0.55, transitionDelay: state === "shown" ? `${i * 90}ms` : "0ms" }}
          >
            <ellipse cx={0} cy={2} rx={5} ry={6} />
            <circle cx={-6} cy={-6} r={2.2} />
            <circle cx={0} cy={-8.5} r={2.2} />
            <circle cx={6} cy={-6} r={2.2} />
          </g>
        ))}
        {/* The bear-cat on the crest, seen from behind: a round body, a
            smaller head, two rounded ears. */}
        <g transform="translate(1024 124)" fill="#1B1D21">
          <ellipse cx={0} cy={4} rx={19} ry={17} />
          <circle cx={0} cy={-16} r={12} />
          <circle cx={-9} cy={-26} r={4.5} />
          <circle cx={9} cy={-26} r={4.5} />
        </g>
      </svg>
    </div>
  );
}
