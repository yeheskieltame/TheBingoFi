"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";

/** The hard ceiling on particles, whatever the viewport size. */
const MAX_FLAKES = 120;
/** …and the floor, so a phone still gets weather. */
const MIN_FLAKES = 28;
/** One flake per this many CSS pixels of viewport width. */
const PIXELS_PER_FLAKE = 12;

/** Retina is enough; a 3x canvas costs three times the fill for no gain here. */
const MAX_DPR = 2;

const MIN_RADIUS = 0.7;
const MAX_RADIUS = 2.1;
/** Fall speed in CSS pixels per second. */
const MIN_FALL = 8;
const MAX_FALL = 26;
/** Sideways drift: amplitude in pixels and how fast the flake sways. */
const MAX_SWAY = 18;
const MAX_SWAY_SPEED = 0.7;
const MIN_ALPHA = 0.18;
const MAX_ALPHA = 0.6;

/** A frame this long means the tab was asleep; don't teleport the snow. */
const MAX_FRAME_MS = 64;

/** The hydration flag - the same server/client snapshot pair HeroStage uses. */
const neverChanges = () => () => {};
const isHydrated = () => true;
const isNotHydrated = () => false;

interface Flake {
  x: number;
  y: number;
  radius: number;
  fall: number;
  sway: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
}

/**
 * Ambient snow over the whole page: a fixed, decorative canvas behind every
 * section and above the background photograph. It never takes a pointer event,
 * it is `aria-hidden`, and it stops entirely when the tab is hidden.
 *
 * Nothing is rendered on the server and nothing under
 * `prefers-reduced-motion: reduce` - the canvas is mounted only once the
 * client knows motion is welcome, so a reduced-motion visitor never has the
 * element in their DOM at all rather than having it hidden after the fact.
 */
export function Snowfield() {
  const prefersReducedMotion = useReducedMotion();
  const hydrated = useSyncExternalStore(neverChanges, isHydrated, isNotHydrated);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const active = hydrated && !prefersReducedMotion;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let width = 0;
    let height = 0;
    let flakes: Flake[] = [];
    let frame = 0;
    let last = 0;

    const random = (min: number, max: number) => min + Math.random() * (max - min);

    const seed = (count: number) => {
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: random(MIN_RADIUS, MAX_RADIUS),
        fall: random(MIN_FALL, MAX_FALL),
        sway: random(0, MAX_SWAY),
        swaySpeed: random(0.1, MAX_SWAY_SPEED),
        phase: Math.random() * Math.PI * 2,
        alpha: random(MIN_ALPHA, MAX_ALPHA),
      }));
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(MIN_FLAKES, Math.min(MAX_FLAKES, Math.round(width / PIXELS_PER_FLAKE)));
      if (flakes.length !== count) seed(count);
    };

    const draw = (now: number) => {
      // Clamp the step so a backgrounded tab resumes where it left off.
      const elapsed = Math.min(now - last, MAX_FRAME_MS) / 1000;
      last = now;
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#f8fbff";
      for (const flake of flakes) {
        flake.y += flake.fall * elapsed;
        flake.phase += flake.swaySpeed * elapsed;
        if (flake.y - flake.radius > height) {
          flake.y = -flake.radius;
          flake.x = Math.random() * width;
        }
        context.globalAlpha = flake.alpha;
        context.beginPath();
        context.arc(flake.x + Math.sin(flake.phase) * flake.sway, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    const start = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };

    const stop = () => {
      if (!frame) return;
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };

    resize();
    start();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      stop();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [active]);

  if (!active) return null;
  // `-z-10` puts it in the same layer as the background photograph in
  // layout.tsx; it is mounted after that element, so it paints over the photo
  // and under every section.
  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 -z-10 size-full" />;
}
