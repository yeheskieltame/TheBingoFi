import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";

import { HEIGHT, WIDTH, WORLD } from "../timeline";
import { CAMERA, type CamKey } from "./path";

/** This film's standard ease: slow to start and land, fast in the middle. */
const EASE = Easing.bezier(0.62, 0, 0.32, 1);

interface CamState {
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

/**
 * Finds the camera position at a given frame.
 *
 * What matters here: SCALE is interpolated in logarithmic space, not
 * linear. Zoom is multiplicative, not additive - a 0.25 -> 1.0 journey
 * interpolated linearly spends half its duration between 0.6 and 1.0, so
 * it starts feeling like it's racing then suddenly feels stuck. In log
 * space, "doubling in size" takes the same amount of time no matter where
 * in the range it falls, and that's what the eye reads as constant zoom
 * speed.
 */
export const cameraAt = (frame: number, keys: readonly CamKey[] = CAMERA): CamState => {
  const first = keys[0];
  if (!first) throw new Error("empty camera path");
  if (frame <= first.f) return { x: first.x, y: first.y, s: first.s };

  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (!a || !b) break;
    if (frame > b.f) continue;

    const range: [number, number] = [a.f, b.f];
    const opts = { easing: EASE, extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
    return {
      x: interpolate(frame, range, [a.x, b.x], opts),
      y: interpolate(frame, range, [a.y, b.y], opts),
      s: Math.exp(interpolate(frame, range, [Math.log(a.s), Math.log(b.s)], opts)),
    };
  }

  const last = keys[keys.length - 1];
  if (!last) throw new Error("empty camera path");
  return { x: last.x, y: last.y, s: last.s };
};

/**
 * World canvas + camera. Its children are mounted at absolute world
 * coordinates (see `Station`), and this component is what shifts and
 * scales the entire world so the point the camera targets lands at the
 * center of the frame.
 *
 * The order of the transforms matters and must not be reversed: shift to
 * the center of the screen first, then scale, then shift to the world
 * point. If the scale were placed last, it would also scale the shift, and
 * the camera would drift further off target the deeper it goes.
 */
export const Camera: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const frame = useCurrentFrame();
  const { x, y, s } = cameraAt(frame);

  /*
   * A subtle handheld-camera-style shake. Its amplitude is divided by scale
   * so its size stays constant on screen: without that, when the camera is
   * pulled far back the shake would turn into jumps of hundreds of world
   * pixels.
   */
  const driftX = (Math.sin(frame / 57) * 5) / s;
  const driftY = (Math.cos(frame / 41) * 4) / s;

  return (
    <div style={{ position: "absolute", width: WIDTH, height: HEIGHT, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          width: WORLD.w,
          height: WORLD.h,
          transformOrigin: "0 0",
          transform: `translate(${WIDTH / 2}px, ${HEIGHT / 2}px) scale(${s}) translate(${-(x + driftX)}px, ${-(y + driftY)}px)`,
          willChange: "transform",
        }}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * Places one screen-sized (1920x1080) content block centered on a given
 * world point. Every scene uses this so "scale: 1" in the camera path
 * genuinely means "exactly one full screen".
 */
export const Station: React.FC<{
  at: { x: number; y: number };
  children: React.ReactNode;
}> = ({ at, children }) => (
  <div
    style={{
      position: "absolute",
      left: at.x - WIDTH / 2,
      top: at.y - HEIGHT / 2,
      width: WIDTH,
      height: HEIGHT,
    }}
  >
    {children}
  </div>
);
