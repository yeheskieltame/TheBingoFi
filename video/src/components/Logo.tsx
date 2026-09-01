import React from "react";

import { C, alpha } from "../theme";

/**
 * Logo is redrawn as boxes rather than mounted as a PNG.
 *
 * Reason: the hook scene needs those nine boxes to animate one at a time
 * (scattered numbers settling into the logo). A PNG can only fade. The shape
 * is identical to assets/logo.png - a 3x3 grid, five boxes lit in a
 * diagonal-cross pattern, four boxes dark.
 */

/** Which cells are lit in the 3x3 grid, in row order. */
export const LOGO_ON: readonly boolean[] = [true, false, true, false, true, false, true, false, true];

/** Rounded corner per cell; the logo's outer corners are more blunt, exactly like the original. */
const RADIUS = [
  "44% 18% 18% 18%",
  "18%",
  "18% 44% 18% 18%",
  "18%",
  "18%",
  "18%",
  "18% 18% 18% 44%",
  "18%",
  "18% 18% 44% 18%",
];

export const LogoMark: React.FC<{
  readonly size?: number;
  /** Opacity per cell, used by the hook scene to light boxes up one at a time. */
  readonly cells?: readonly number[];
  readonly glow?: number;
}> = ({ size = 220, cells, glow = 1 }) => {
  const gap = size * 0.055;
  const cell = (size - gap * 2) / 3;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(3, ${cell}px)`,
        gap,
        filter: glow > 0 ? `drop-shadow(0 0 ${28 * glow}px ${alpha(C.glacier, 0.55 * glow)})` : undefined,
      }}
    >
      {LOGO_ON.map((on, i) => (
        <div
          key={i}
          style={{
            width: cell,
            height: cell,
            borderRadius: RADIUS[i],
            background: on ? C.glacier : alpha(C.frost, 0.05),
            border: on ? "none" : `1px solid ${alpha(C.frost, 0.08)}`,
            opacity: cells?.[i] ?? 1,
          }}
        />
      ))}
    </div>
  );
};

export const Wordmark: React.FC<{ readonly size?: number }> = ({ size = 92 }) => (
  <span
    style={{
      fontFamily: '"Baloo 2", system-ui, sans-serif',
      fontWeight: 800,
      fontSize: size,
      letterSpacing: -1.5,
      color: C.frost,
      lineHeight: 1,
    }}
  >
    TheBingoFi
  </span>
);
