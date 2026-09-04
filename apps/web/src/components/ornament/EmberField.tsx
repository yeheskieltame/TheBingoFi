/**
 * GILT ornament kit (spec 2026-09-04 §2) - the launcher's ambient layer:
 * a deep radial vignette plus fourteen gold specks drifting through it.
 *
 * Constraints it is built to, and why:
 * - CSS/SVG only, no canvas and no photography: the launcher canvas stays
 *   flat (spec 2026-09-04 §1) and the depth comes from a gradient.
 * - ONE shared keyframe (`ember-drift`, globals.css) and only `transform` and
 *   `opacity`, so every speck composites on the GPU and the layer never
 *   triggers layout or paint. Each speck's position, size, travel, duration
 *   and delay are inline custom properties.
 * - Positions are a fixed table, NOT `Math.random()`: the server and the
 *   client must render the same specks or hydration would mismatch.
 * - `prefers-reduced-motion` freezes the field entirely (globals.css drops
 *   the animation and the specks keep their resting opacity) - it is never
 *   removed, because a still field is the resting state of this decoration.
 * - `fixed` + `pointer-events-none` + `-z-10`: it sits behind every page and
 *   catches no clicks.
 *
 * Mounted ONCE, by GameShell's non-immersive branch: a live match keeps its
 * own night world and gets no ember dust.
 */

interface Speck {
  /** Viewport position, in %. */
  readonly x: number;
  readonly y: number;
  /** Diameter in px. */
  readonly size: number;
  /** Travel over one cycle, in px (specks rise, so `dy` is negative). */
  readonly dx: number;
  readonly dy: number;
  readonly duration: number;
  readonly delay: number;
  readonly peak: number;
}

/**
 * Fourteen specks, hand-placed so they read as scattered rather than as a
 * grid. They may drift under the rails (the field sits at -z-10 and is
 * pointer-transparent, so that's harmless glow behind chrome, not clutter).
 */
const SPECKS: readonly Speck[] = [
  { x: 9, y: 82, size: 3, dx: 14, dy: -120, duration: 19, delay: 0, peak: 0.72 },
  { x: 17, y: 34, size: 2, dx: -10, dy: -90, duration: 23, delay: 3.5, peak: 0.55 },
  { x: 24, y: 91, size: 4, dx: 22, dy: -150, duration: 26, delay: 7, peak: 0.61 },
  { x: 31, y: 58, size: 2, dx: -16, dy: -104, duration: 21, delay: 11, peak: 0.49 },
  { x: 38, y: 18, size: 3, dx: 12, dy: -78, duration: 25, delay: 1.5, peak: 0.43 },
  { x: 44, y: 74, size: 2, dx: 18, dy: -132, duration: 18, delay: 9, peak: 0.67 },
  { x: 52, y: 42, size: 3, dx: -20, dy: -96, duration: 24, delay: 5, peak: 0.52 },
  { x: 58, y: 95, size: 2, dx: 8, dy: -160, duration: 28, delay: 13, peak: 0.64 },
  { x: 65, y: 27, size: 4, dx: -12, dy: -86, duration: 20, delay: 6, peak: 0.46 },
  { x: 71, y: 67, size: 2, dx: 16, dy: -118, duration: 27, delay: 15, peak: 0.58 },
  { x: 78, y: 12, size: 3, dx: -8, dy: -70, duration: 22, delay: 2.5, peak: 0.41 },
  { x: 84, y: 86, size: 2, dx: 20, dy: -142, duration: 19, delay: 10, peak: 0.7 },
  { x: 90, y: 49, size: 3, dx: -14, dy: -108, duration: 26, delay: 4, peak: 0.51 },
  { x: 96, y: 71, size: 2, dx: 10, dy: -126, duration: 23, delay: 12.5, peak: 0.55 },
];

export default function EmberField() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {/*
       * The vignette: a warm gold bloom low and left, and a deep well at the
       * edges. It is what turns the flat `hall` canvas into a room without
       * adding a photograph.
       */}
      <div className="absolute inset-0 bg-[radial-gradient(90rem_60rem_at_15%_110%,rgb(201_168_106/0.14),transparent_60%),radial-gradient(70rem_50rem_at_85%_-10%,rgb(47_111_174/0.14),transparent_62%),radial-gradient(120%_120%_at_50%_50%,transparent_35%,rgb(6_10_18/0.55)_100%)]" />

      {SPECKS.map((speck) => (
        <span
          key={`${speck.x}-${speck.y}`}
          className="animate-ember absolute rounded-full bg-gold-bright shadow-[0_0_8px_2px_rgb(201_168_106/0.6)]"
          style={
            {
              left: `${speck.x}%`,
              top: `${speck.y}%`,
              width: speck.size,
              height: speck.size,
              "--ember-x": `${speck.dx}px`,
              "--ember-y": `${speck.dy}px`,
              "--ember-duration": `${speck.duration}s`,
              "--ember-delay": `${speck.delay}s`,
              "--ember-peak": speck.peak,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
