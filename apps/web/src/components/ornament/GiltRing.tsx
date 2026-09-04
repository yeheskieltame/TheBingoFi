import { useId } from "react";

import { GiltGradients } from "@/components/ornament/GiltFrame";

/**
 * GILT ornament kit (spec 2026-09-04 §2) - the jewelled avatar frame: a
 * gradient ring with a hairline inner rule and four compass finials, with
 * whatever the caller already renders (the tinted initial disc, an <Image>)
 * sitting inside it.
 *
 * The ring is DECORATION drawn on top: `children` are centred in a box of
 * exactly `size` px, the SVG is `pointer-events-none` and `aria-hidden`, so
 * an interactive avatar underneath keeps its own hit area and accessible name.
 */

/** Ring geometry in the 100-unit viewBox (a lozenge straddles the ring at each cardinal point). */
const COMPASS_ROTATIONS = [0, 90, 180, 270] as const;

export interface GiltRingProps {
  /** Rendered diameter in CSS pixels - the ring is vector, so any size stays crisp. */
  readonly size: number;
  readonly children?: React.ReactNode;
  readonly className?: string;
}

export default function GiltRing({ size, children, className }: GiltRingProps) {
  const id = useId();
  const metalId = `${id}-metal`;
  const armId = `${id}-arm`;

  return (
    <span
      className={`relative grid shrink-0 place-items-center ${className ?? ""}`}
      style={{ width: size, height: size }}
    >
      {/* The disc is inset by ~14% so the ring and its finials never crop it. */}
      <span className="grid place-items-center" style={{ width: size * 0.78, height: size * 0.78 }}>
        {children}
      </span>
      <svg
        viewBox="0 0 100 100"
        fill="none"
        aria-hidden
        focusable="false"
        // LUMEN (spec 2026-09-04 §5): `gilt-bloom-strong`, not the flat
        // `--shadow-gilt` aura it used to carry. A ring is the launcher's
        // most jewelled ornament (avatars, the logo emblem, the level
        // medallion) and the one place a second, wider halo is earned.
        className="gilt-bloom-strong pointer-events-none absolute inset-0 size-full"
      >
        <defs>
          <GiltGradients metalId={metalId} armId={armId} />
        </defs>
        {/* 1 - the band. MIDNIGHT: 4 units, up from 3 - the same ~32% the rest
            of the kit thickened by, so a ring and a corner filigree still read
            as the same metal at the same distance. */}
        <circle cx="50" cy="50" r="45" stroke={`url(#${metalId})`} strokeWidth="4" />
        {/* 2 - an inner hairline, the bevel that makes the band read as metal rather than as a border. */}
        <circle cx="50" cy="50" r="40" stroke={`url(#${metalId})`} strokeWidth="1.3" opacity="0.6" />
        {/* 3 - four compass finials straddling the band. */}
        {COMPASS_ROTATIONS.map((deg) => (
          <path
            key={deg}
            d="M50 0.4 55.2 5 50 9.6 44.8 5z"
            fill={`url(#${metalId})`}
            transform={`rotate(${deg} 50 50)`}
          />
        ))}
      </svg>
    </span>
  );
}
