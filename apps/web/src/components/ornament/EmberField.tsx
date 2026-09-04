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
       * THE AURORA (LUMEN, spec 2026-09-04 §5). The GILT pass lit this canvas
       * with two patches and a vignette, and it still read flat: the light
       * all came from below-left, so the top half of every page had no
       * source. Four soft patches now, layered front-to-back, plus a deeper
       * well at the edges - nebula depth, never a pattern.
       *
       * They are PLAIN GRADIENTS on this one existing layer: no extra DOM, no
       * keyframes, nothing for `prefers-reduced-motion` to have an opinion
       * about (only the fourteen specks below ever move, and reduced motion
       * freezes those in globals.css). Every radius is measured in `rem`, so
       * the patches stay the same physical size at any viewport and never
       * turn into visible circles on a phone.
       *
       * 1. The GOLD BLOOM, upper right - the room's main lamp, and the light
       *    every lit card edge and every ornament bloom is now consistent
       *    with. It is the strongest patch and the reason it sits opposite
       *    the left rail: nothing bright ends up behind chrome.
       * 2. An ARCTIC/TEAL MIST, lower right - the cool counterweight. Cold
       *    against the gold is what makes the canvas read as depth rather
       *    than as a yellow tint; teal rather than the action `arctic` so it
       *    never looks like an interactive surface bleeding through.
       * 3. The original WARM PATCH, low and left, softened - it keeps the
       *    bottom of a long page from going dead under the gold.
       * 4. A faint COOL WASH, upper left, so the top-left corner is not the
       *    one dark quadrant.
       * 5. The VIGNETTE. MIDNIGHT: 0.82 at the corners over a near-black
       *    `rgb(2 4 9)`, from LUMEN's 0.68, and it starts falling at 26%
       *    rather than 32% - so the darkness reaches further in and the page
       *    edges sample DARKER than the `hall` token itself.
       *
       * MIDNIGHT rebalanced every alpha above, roughly halving them
       * (0.23/0.17/0.11/0.10 -> 0.13/0.09/0.06/0.055). THE REASON, and the
       * trap to avoid if these are ever retuned: an additive patch over a
       * near-black ground lifts the canvas much further in RELATIVE terms
       * than the same patch over a medium navy did. Left at their LUMEN
       * values the four patches alone put the sampled canvas back above the
       * acceptance gate's 0.012 luminance ceiling - the tokens would have
       * been near-black and the rendered page would not. The patches keep
       * their SHAPE and their job (four directions of light, gold opposite
       * the left rail, cold against warm); they simply no longer set the
       * page's overall lightness.
       */}
      <div className="absolute inset-0 bg-[radial-gradient(80rem_56rem_at_88%_-6%,rgb(198_160_84/0.13),transparent_64%),radial-gradient(72rem_54rem_at_96%_92%,rgb(46_130_150/0.09),transparent_62%),radial-gradient(90rem_60rem_at_12%_108%,rgb(198_160_84/0.06),transparent_60%),radial-gradient(64rem_46rem_at_4%_6%,rgb(47_111_174/0.055),transparent_62%),radial-gradient(120%_120%_at_50%_44%,transparent_26%,rgb(2_4_9/0.82)_100%)]" />

      {SPECKS.map((speck) => (
        <span
          key={`${speck.x}-${speck.y}`}
          className="animate-ember absolute rounded-full bg-gold-bright shadow-[0_0_8px_2px_rgb(198_160_84/0.6)]"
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
