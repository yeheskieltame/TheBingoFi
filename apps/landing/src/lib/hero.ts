/**
 * The hero film and its overlay. Both are the OBSIDIAN reference's own assets,
 * hotlinked as-is while the design is reviewed; a Remotion-rendered brand asset
 * replaces them later (phase plan, "Assets"). Keep the URLs byte-exact — the
 * `<video src>` is asserted in the Playwright suite and the rewrite below is
 * built from the same constant.
 *
 * Pure data, relative-import only: `next.config.ts` imports it the same way it
 * imports `env.ts`, so the proxy path and its destination cannot drift.
 */

/**
 * The scrubbed hero film (h264 1920×1080, 24 fps, ~10 s, 11.7 MB). The CDN does
 * send `Access-Control-Allow-Origin: *` today, so a cross-origin `fetch` of it
 * works — but the frame bank asks for the same-origin proxy below first, which
 * is the rung that survives the host tightening its headers.
 */
export const VIDEO_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260821_132241_f0feb221-ccb9-4dce-87b4-7dfa66adabb6.mp4";

/**
 * Same-origin path for the same file, served through `next.config.ts`'s
 * `rewrites()`. The `<video>` element loads the CDN URL directly (a media
 * element needs no CORS), but the frame bank has to `fetch` the bytes and read
 * them — which does — so it goes through this bridge instead. The element is
 * rendered `preload="metadata"` so that this fetch is the visit's only full
 * download of the film (plan Adaptation 10).
 */
export const VIDEO_PROXY_PATH = "/hero/scrub.mp4";

/** The transparent PNG that sits above the hero type (subject cut out of frame 0). */
export const OVERLAY_URL =
  "https://thus-sweat-74219310.figma.site/_assets/v11/00ad4deaa54b762c872a70c72f90c221ddf982e9.png";

/**
 * The night theme's hero mask (Phase 7b revision 3), shared by the `<video>`
 * and the frame bank's `<canvas>` so the two hide the same region the same
 * way — never the overlay `<img>`, whose own alpha channel already cuts the
 * subject out and needs no help.
 *
 * The scrub film is a studio render on a light-gray floor. Revision 1 hid
 * that floor behind a flat `#0a1526` tint over the *whole* frame plus a
 * `brightness(0.45)` grade — which darkened the subject too, and that is
 * exactly the direction rejected: the figure has to read bright and warm, not
 * dimmed to match a near-black ground. This mask hides the floor with alpha
 * instead of darkness: a radial ellipse roughly centred on the subject stays
 * fully opaque — the film shows there, ungraded-dark — and fades to fully
 * transparent past its edge, so `layout.tsx`'s fixed night-sky photo shows
 * through at the frame's margins instead of a flat grey studio floor.
 *
 * A first cut sized the ellipse to a starting-point 62%/85% with a wide
 * 55%–78% fade band and produced exactly the failure this is meant to avoid:
 * because both numbers were large relative to the frame, the "faded" band
 * covered a huge fraction of it, so the alpha-blended grey-studio-into-navy-
 * sky read as one big soft halo around the figure rather than a clean edge.
 *
 * A `FilmMaskStops` value is a full ellipse — its own radii and centre, not
 * just its stops — because a single ellipse cannot fit the whole film: the
 * footage is a push-in (camera settling from a wide establishing shot into a
 * tight, frame-filling close pose within the first second or so of
 * *playback*, not of scroll — see `scrub.ts`'s `FILM_ZOOM_START_S`/
 * `FILM_ZOOM_END_S`) that keeps drifting for the rest of the ~10s clip, and
 * the subject's own on-screen extent grows the whole time. `FILM_MASK_NEAR`
 * is sized only a little past the *opening* frame's subject (which occupies
 * about x 381–1554, y 164–1080 of that frame, 1920×1080 — half extents of
 * ~30.5% of the width and ~42.5% of the height from centre): margin enough
 * that the wingtips stay inside the opaque zone, with the fade itself
 * (70%→95% of that radius) pushed close to the ellipse's own edge so the
 * transparent band is narrow in absolute frame pixels.
 *
 * `FILM_MASK_FAR` is sized for the close pose instead — revision 2 pushed the
 * far stops past the ellipse's own corner reach and turned the mask off
 * there instead, which was itself the bug this revision fixes: "off" left
 * the mask painting nothing at all once the film settled, so the light-gray
 * studio floor filled the whole frame edge-to-edge and the wordmark's bar
 * text (`SEASON 01`, `FREE TO PLAY`) washed out over it. Rather than turning
 * off, `FILM_MASK_FAR` is its own much larger ellipse (measured, not
 * guessed: every pixel of the subject's silhouette was sampled off the
 * actual close-pose frames at scroll 50% and 100% against their studio-gray
 * background, and `rx`/`ry`/`cx`/`cy` chosen so the ellipse's opaque zone —
 * its `black` stop — clears every one of those sampled subject pixels with
 * margin to spare) that only reaches the *outer* frame margin: the wide
 * establishing shot's whole "background" is gone by the close pose (most of
 * what used to be gray floor is now the subject's own hair and wings, which
 * still must never fade), so `FILM_MASK_FAR`'s opaque zone alone already
 * covers essentially the whole frame — what's left for its 80%→100% fade
 * band is only the true perimeter margin still clear of the subject at both
 * sampled poses: the frame's four corners (strongest at the top, since both
 * poses keep some clear gray above the crown/hair) and a sliver past them.
 * That is still enough for the night sky to read at the frame's edge and for
 * the bar text above it to sit on dark again, without the fade band ever
 * touching a feather (Adaptation note above `filmMaskStops`).
 *
 * `scrub.ts`'s `filmMaskStops` is what lets `ScrollVideoHero`'s `paint`
 * interpolate every one of `FILM_MASK_NEAR`'s six numbers toward
 * `FILM_MASK_FAR`'s over that same window, keyed to the film's own playback
 * position rather than scroll progress — see `filmMaskStops`'s own comment
 * for why that distinction is what keeps `prefers-reduced-motion` correct
 * too. `HERO_FILM_MASK` below is only `FILM_MASK_NEAR`'s CSS, for the
 * server-rendered opening frame (video time 0, before hydration) —
 * `ScrollVideoHero.paint` overwrites it from there.
 *
 * `black`/`transparent` (not `rgba(...)`) because a CSS mask reads its
 * image's *alpha* channel by default: opaque black is fully unmasked,
 * `transparent` is alpha 0 and fully hidden — the keywords are the mask's own
 * on/off switch, not a colour that paints anything.
 */
export interface FilmMaskStops {
  /** Horizontal radius, percent of the mask box's own width — the ellipse's `rx`. */
  readonly rx: number;
  /** Vertical radius, percent of the box's height — the ellipse's `ry`. */
  readonly ry: number;
  /** Ellipse centre, percent of the box's width. */
  readonly cx: number;
  /** Ellipse centre, percent of the box's height. */
  readonly cy: number;
  /** Where the gradient reaches fully opaque black, percent of the ellipse's own radius. */
  readonly black: number;
  /** Where the gradient reaches fully transparent, percent of the ellipse's own radius. */
  readonly transparent: number;
}

/**
 * The film's opening-pose mask: a little past the wide shot's own subject
 * half-extents (see `HERO_FILM_MASK`'s comment), softened and enlarged a
 * touch past revision 2's `46%/58%` at `75%→92%` so a narrow mobile crop
 * (390px wide, most of the source frame's width cropped away by
 * `object-cover`) reads the boundary as a glow rather than a visible oval —
 * confirmed against `rev3-hero-p0-390.png`.
 */
export const FILM_MASK_NEAR: FilmMaskStops = { rx: 50, ry: 62, cx: 50, cy: 55, black: 70, transparent: 95 };

/**
 * The film's close-pose mask, once the zoom has settled — see
 * `HERO_FILM_MASK`'s comment for how `rx`/`ry`/`cx`/`cy` were measured off
 * the actual close-pose frames rather than guessed. The 80%→100% fade band
 * is 20 points wide (≥ the 15-point floor a narrower band already proved too
 * abrupt at, revision 1's halo) and its `black` stop clears every sampled
 * subject pixel with a small margin, so the whole band sits in plain
 * studio-gray — no ring, because there is no partly-lit subject edge for one
 * to form on.
 */
export const FILM_MASK_FAR: FilmMaskStops = { rx: 80, ry: 80, cx: 54, cy: 62, black: 80, transparent: 100 };

/** Builds the mask's CSS from a `FilmMaskStops` value — `FILM_MASK_NEAR`/`FILM_MASK_FAR`, or `scrub.ts`'s `filmMaskStops` interpolation between them. */
export function buildFilmMask(stops: FilmMaskStops): string {
  return `radial-gradient(ellipse ${stops.rx}% ${stops.ry}% at ${stops.cx}% ${stops.cy}%, black ${stops.black}%, transparent ${stops.transparent}%)`;
}

/** The server-rendered mask at video time 0, the film's opening frame — see `HERO_FILM_MASK`'s comment above. */
export const HERO_FILM_MASK = buildFilmMask(FILM_MASK_NEAR);

/**
 * The film's own grade — deliberately gentle, now that the mask above (not
 * darkness) is what hides the studio floor. Revision 1's `brightness(0.45)`
 * had to pull the *whole* frame down far enough to read against a flat
 * `#0a1526` tint; the mask needs none of that, so this is just enough to
 * settle the near-white studio backdrop inside the masked ellipse without
 * dimming the figure it shares the frame with.
 */
export const HERO_FILM_FILTER = "brightness(0.92)";

/**
 * How much scroll the pinned hero owns. Five viewports: one for the wordmark,
 * one for each of the four editorial beats (Task 2's `applyPositions` splits
 * the progress into fifths on exactly this assumption).
 */
export const HERO_HEIGHT_VH = 500;

/* ------------------------------------------------------------ scrub engine */

/**
 * The time constant of the playback-time smoothing, in reciprocal seconds
 * (reference §5b). `current` closes `1 − e^(−dt × 10)` of the remaining gap to
 * the scroll target every frame: ~15 % at 60 Hz, i.e. a ~100 ms tail that reads
 * as weight rather than lag, and framerate-independent by construction.
 */
export const LERP_TAU = 10;

/** Below this gap (seconds) the smoothing is over and `current` snaps to the target. */
export const SNAP = 0.002;

/** How many decoded frames the bank keeps as live `ImageBitmap`s at once. */
export const LRU_MAX = 28;

/** How many encoded chunks may be in flight ahead of the decoder's completed outputs. */
export const LEAD = 20;

/** The whole bank build has this long (ms) to reach `ready` before the hero reverts to native seeking. */
export const WATCHDOG_MS = 45_000;

/** The pinned MP4Box build the frame bank loads from jsdelivr — see `MP4BOX_INTEGRITY` below. */
export const MP4BOX_SRC = "https://cdn.jsdelivr.net/npm/mp4box@0.5.2/dist/mp4box.all.min.js";

/**
 * Subresource-integrity hash for `MP4BOX_SRC`, so a compromised CDN can't run
 * arbitrary script on this origin — jsdelivr pins the version but not the
 * bytes. A hash mismatch fires the frame bank's own `error` listener, which
 * reverts to native seeking with one `console.warn`; nothing crashes.
 *
 * Recompute whenever `MP4BOX_SRC`'s pinned version changes:
 *   curl -s <MP4BOX_SRC> | openssl dgst -sha384 -binary | openssl base64 -A
 * then prefix the output with "sha384-".
 */
export const MP4BOX_INTEGRITY = "sha384-9oK16t6TCKqCB5OpB/LwRkNa48prlRFQPTYw8tb9uj699JvQ1wjxIq7YO8Z4hn3a";
