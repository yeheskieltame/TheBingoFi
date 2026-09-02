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
 * The night theme's hero mask (Phase 7b revision 2), shared by the `<video>`
 * and the frame bank's `<canvas>` so the two hide the same region the same
 * way — never the overlay `<img>`, whose own alpha channel already cuts the
 * subject out and needs no help.
 *
 * The scrub film is a studio render on a light-gray floor. Revision 1 hid
 * that floor behind a flat `#0a1526` tint over the *whole* frame plus a
 * `brightness(0.45)` grade — which darkened the subject too, and that is
 * exactly the direction rejected: the figure has to read bright and warm, not
 * dimmed to match a near-black ground. This mask hides the floor with alpha
 * instead of darkness: a radial ellipse roughly centred on the subject (which
 * occupies about x 381–1554, y 164–1080 of the film's opening frame,
 * 1920×1080 — half extents of ~30.5% of the width and ~42.5% of the height
 * from that centre) stays fully opaque — the film shows there, ungraded-dark
 * — and fades to fully transparent past its edge, so `layout.tsx`'s fixed
 * night-sky photo shows through at the frame's margins instead of a flat
 * grey studio floor.
 *
 * A first cut sized the ellipse to a starting-point 62%/85% with a wide
 * 55%–78% fade band and produced exactly the failure this is meant to avoid:
 * because both numbers were large relative to the frame, the "faded" band
 * covered a huge fraction of it, so the alpha-blended grey-studio-into-navy-
 * sky read as one big soft halo around the figure rather than a clean edge.
 * `FILM_MASK_ELLIPSE` sizes the ellipse only a little past the subject's own
 * half-extents (46%/58%, vs. the subject's 30.5%/42.5% — margin enough that
 * the wingtips stay inside the opaque zone), and `FILM_MASK_NEAR` pushes the
 * fade itself (75%→92% of that smaller radius) close to the ellipse's own
 * edge, so the transparent band is narrow in absolute frame pixels: sky
 * starts reading as sky within roughly a tenth of the frame past the
 * subject, not nearly half of it.
 *
 * That ellipse is sized for the film's *opening* pose only. The footage
 * itself is a push-in: within its first second or so of *playback* (not of
 * scroll — screenshots at video time 0.01–0.5s hold the opening pose, 1s+ is
 * already the close one; see `scrub.ts`'s `FILM_ZOOM_START_S`/
 * `FILM_ZOOM_END_S`) the camera settles into a tight, frame-filling shot it
 * holds for the rest of the ~10s clip, and at that scale the subject reaches
 * past `FILM_MASK_ELLIPSE`'s edge on every side — an ellipse sized for the
 * wide shot recreates the same halo around the close one, just bigger,
 * because there the "background" the mask fades into is mostly the
 * subject's own hair and wings. `FILM_MASK_NEAR`/`FILM_MASK_FAR` and
 * `scrub.ts`'s `filmMaskStops` are what let `ScrollVideoHero`'s `paint` fade
 * the mask itself out over that same window, keyed to the film's own
 * playback position rather than scroll progress — see `filmMaskStops`'s own
 * comment for why that distinction is what keeps `prefers-reduced-motion`
 * correct too, and for why `FILM_MASK_FAR`'s numbers put the mask past the
 * ellipse's own corner reach, i.e. off. `HERO_FILM_MASK` below is only
 * `FILM_MASK_NEAR`'s CSS, for the server-rendered opening frame (video time
 * 0, before hydration) — `ScrollVideoHero.paint` overwrites it from there.
 *
 * `black`/`transparent` (not `rgba(...)`) because a CSS mask reads its
 * image's *alpha* channel by default: opaque black is fully unmasked,
 * `transparent` is alpha 0 and fully hidden — the keywords are the mask's own
 * on/off switch, not a colour that paints anything.
 */
const FILM_MASK_ELLIPSE = "ellipse 46% 58% at 50% 56%";

/** `FILM_MASK_ELLIPSE`'s stops before the film's zoom starts — its opening pose. See `HERO_FILM_MASK`'s comment. */
export const FILM_MASK_NEAR = { black: 75, transparent: 92 };

/**
 * `FILM_MASK_ELLIPSE`'s stops once the film's zoom has settled — pushed past
 * the ellipse's own furthest reach (its corner, at
 * `√((50/46)² + (50/58)²) ≈ 139%` of its own radius) so that, in effect, the
 * mask no longer does anything anywhere in frame: the film's close pose
 * fills the frame past the wide-shot ellipse's edge in every direction, so
 * "off" is the only setting that does not cut it.
 */
export const FILM_MASK_FAR = { black: 150, transparent: 170 };

/** Builds the mask's CSS from a `{ black, transparent }` stop pair — `FILM_MASK_NEAR`/`FILM_MASK_FAR`, or `scrub.ts`'s `filmMaskStops` interpolation between them. */
export function buildFilmMask(stops: { readonly black: number; readonly transparent: number }): string {
  return `radial-gradient(${FILM_MASK_ELLIPSE}, black ${stops.black}%, transparent ${stops.transparent}%)`;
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
