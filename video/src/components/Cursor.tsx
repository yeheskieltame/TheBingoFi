import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";

import { C, alpha } from "../theme";

export interface CursorStop {
  readonly f: number;
  readonly x: number;
  readonly y: number;
}

/**
 * The fake cursor that actually drives the demo: it's the one choosing the
 * cell, and the camera follows to wherever it clicks (see the camera path
 * in camera/path.ts).
 *
 * Why bother drawing a cursor instead of just lighting up a cell: the whole
 * pitch of this game is "the player calls the numbers, not the server". A
 * cell lighting up on its own actually shows the opposite. There has to be
 * a visible hand doing the choosing.
 */
export const Cursor: React.FC<{
  readonly stops: readonly CursorStop[];
  /** Local frame when a click happens; triggers the ripple and a slight press. */
  readonly clickAt: readonly number[];
  readonly hideAfter?: number;
}> = ({ stops, clickAt, hideAfter }) => {
  const frame = useCurrentFrame();

  const frames = stops.map((s) => s.f);
  const opts = {
    easing: Easing.bezier(0.5, 0, 0.3, 1),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  } as const;
  const x = interpolate(
    frame,
    frames,
    stops.map((s) => s.x),
    opts,
  );
  const y = interpolate(
    frame,
    frames,
    stops.map((s) => s.y),
    opts,
  );

  const firstStop = stops[0];
  const visible = firstStop !== undefined && frame >= firstStop.f - 8 && (hideAfter === undefined || frame < hideAfter);
  if (!visible) return null;

  /* The most recent click that has already passed: used for the ripple and cursor press. */
  const last = clickAt.filter((c) => frame >= c).at(-1);
  const since = last === undefined ? Infinity : frame - last;
  const press = since < 6 ? interpolate(since, [0, 3, 6], [1, 0.86, 1]) : 1;

  return (
    <div style={{ position: "absolute", left: x, top: y, pointerEvents: "none" }}>
      {since < 26 && (
        <div
          style={{
            position: "absolute",
            left: -60,
            top: -60,
            width: 120,
            height: 120,
            borderRadius: "50%",
            border: `4px solid ${alpha(C.frost, interpolate(since, [0, 26], [0.85, 0]))}`,
            transform: `scale(${interpolate(since, [0, 26], [0.2, 1.5])})`,
          }}
        />
      )}
      <svg width="52" height="62" viewBox="0 0 26 31" style={{ transform: `scale(${press})`, transformOrigin: "0 0" }}>
        <path
          d="M2 1.6 L2 26.5 L8.4 20.4 L12.6 29.6 L16.9 27.6 L12.8 18.6 L21.3 18.2 Z"
          fill={C.frost}
          stroke={C.glacierInk}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
