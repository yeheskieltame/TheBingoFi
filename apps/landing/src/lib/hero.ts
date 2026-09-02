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
 * The night theme's hero treatment (Phase 7b revision 4 — the ellipse mask is
 * gone).
 *
 * Revisions 1–3 tried to hide the scrub film's light-gray studio floor by
 * darkening or masking the *whole rendered frame*: first a flat dark tint
 * (which dimmed the subject too, rejected), then a `mask-image` ellipse that
 * kept the studio floor ungraded-bright inside the subject's own silhouette
 * and faded to the fixed night-sky photo only at the frame's edge. That mask
 * produced a *worse* failure than either: a soft gray-white halo sitting on
 * the night page — the "white blob spotlight" — because the ellipse
 * necessarily kept the studio floor fully opaque wherever the subject's own
 * bright wingtips reached, and a bright floor next to a bright subject reads
 * as one blob, not two.
 *
 * The correction (revision 4) is narrower than any of those: the studio floor
 * is the *only* problem, and the figure itself should stay exactly as bright
 * as the footage renders it, never darkened. So the fix is per-pixel, not a
 * frame-wide grade or a fixed-shape mask:
 *
 * - The frame bank (`frameBank.ts`) is the primary picture whenever WebCodecs
 *   is available — it already decodes every frame to a canvas before storing
 *   it, so that is where a real cutout happens: `keyStudioFloor` there reads
 *   each decoded frame's pixels and zeroes the alpha of ones that are both
 *   bright and near-neutral (the flat gray floor), leaving the figure's own
 *   colour and brightness untouched. The keyed stills are stored as WebP
 *   *with* alpha, so the fixed night-sky photo (`layout.tsx`, `z-[-10]`)
 *   shows through the true cutout at paint time — no blend maths, no darkened
 *   figure, no mask geometry to size against a moving push-in.
 * - The `<video>` element is never shown directly either, even before the
 *   bank exists: `ScrollVideoHero`'s `paintVideoFrame` keys every frame the
 *   element decodes into the SAME canvas the bank paints into
 *   (`frameBank.ts`'s `paintKeyedStill`, which reuses `keyStudioFloor`) and
 *   shows the canvas in the video's place. `HERO_MEDIA_BLEND`/
 *   `HERO_FILM_FILTER` below were the first attempt at this — `multiply`ing
 *   the raw video into the night sky as a cheap per-frame approximation, no
 *   per-pixel work required — and were dropped as the *primary* mechanism
 *   because they were not reliable: measured directly, repeatedly, across
 *   independent page loads, the blend simply did not always resolve against
 *   the fixed sky at all, painting the video's full bright studio frame with
 *   no grading whatsoever — the exact "white blob" failure this revision
 *   exists to remove, and on the highest-visibility path in the whole
 *   component (frame 0, at rest, is what a `<video>` without a ready bank
 *   shows on literally every page load, for the ~15–20s the bank takes to
 *   build). `HERO_MEDIA_BLEND`/`HERO_FILM_FILTER` still exist, applied to the
 *   `<video>` element in JSX, only as the last-resort styling for the one
 *   case `paintVideoFrame` cannot key: no 2D canvas context at all. That case
 *   has never been observed.
 * - The overlay `<img>` gets neither: its own alpha channel already cuts the
 *   subject out with nothing behind it, so it paints unfiltered.
 */
export const HERO_MEDIA_BLEND = "multiply";

/**
 * The `<video>` element's own last-resort grade, layered on top of
 * `HERO_MEDIA_BLEND` there — see that constant's comment for why this is a
 * defensive fallback now, not the normal path. Never applied to the frame
 * bank's canvas or the overlay.
 */
export const HERO_FILM_FILTER = "contrast(1.1) brightness(1.05)";

/**
 * `keyStudioFloor`'s gates (`frameBank.ts`), as luma/saturation thresholds in
 * 0…1, plus a spatial one. The studio floor is a flat, near-neutral light
 * gray, so a pixel is only a KEY CANDIDATE when it is BOTH close to the
 * floor's OWN measured brightness in THIS frame AND less saturated than
 * `KEY_SATURATION_THRESHOLD` — the `AND` is what keeps a bright but colourful
 * pixel (a lit gold highlight, pale skin with any warmth to it) from being
 * mistaken for floor.
 *
 * "This frame's own measured brightness," not a fixed number: the footage's
 * exposure drifts as the push-in proceeds — the floor itself measures
 * luma ≈ 0.9 in the opening pose and only ≈ 0.65–0.75 by the close pose,
 * confirmed by sampling actual frames across the clip. A single fixed
 * threshold tuned for the opening pose therefore keys the opening floor
 * perfectly and keys NOTHING at all by the close pose (every floor pixel
 * simply reads as "too dark to be floor"), which is a total-failure
 * regression, not just a soft edge — `frameBank.ts`'s `measureFloorLuma`
 * exists to prevent exactly that: every stored frame samples its OWN floor
 * brightness (small patches at the four corners, which stay clear of the
 * subject for the entire clip — confirmed at the final frame too — taking
 * their maximum so one corner brushed by hair or a wingtip cannot drag the
 * estimate down) and keys relative to it. `KEY_LUMA_MARGIN` is how far below
 * that measured floor brightness a pixel may sit and still be a key
 * candidate; `KEY_LUMA_FEATHER` softens only that edge, over the band
 * `[floorLuma − margin − feather, floorLuma − margin]`, so the cut has a
 * soft edge on hair and feather tips instead of a hard cutout ring.
 *
 * Colour alone is not enough even with that fix: sampled directly against
 * the source footage, the wings' own brightest highlights and the crown's
 * specular gold repeatedly measure within a few luma points of the floor's
 * own measured brightness in the SAME frame, at saturation ≈ 0.00–0.01 —
 * statistically identical to the floor. No luma/saturation gate can separate
 * "bright white feather" from "bright gray floor" when their colour values
 * coincide; only `KEY_FLAT_OFFSET`/`KEY_FLAT_DELTA` can, because they differ
 * in a THIRD way colour ignores: the floor is smooth (near-zero local luma
 * variance across a 7px window, even allowing for compression noise), while
 * every one of those bright figure regions carries visible texture
 * (barb-to-barb feather detail, hair strands, the crown's facets) at local
 * variance an order of magnitude higher. A key candidate is only actually
 * keyed if it also passes this flatness check — comparing its luma to the
 * four neighbours `KEY_FLAT_OFFSET` px away and requiring every difference to
 * stay under `KEY_FLAT_DELTA`.
 *
 * All are measured starting points, not exact science — the crown's own
 * brightest facets in particular measure so close to the floor, in both
 * colour and local flatness, that some loss there is an accepted trade-off
 * rather than something these five numbers can fully solve. Tune by eye
 * against `night-mock-target.png` and a full scroll of the pin, not just its
 * opening frame: loosen `KEY_FLAT_DELTA` (or shrink `KEY_FLAT_OFFSET`) if
 * floor residue survives near feather tips; tighten either, or narrow
 * `KEY_LUMA_MARGIN`, if a smooth, flatly-lit patch of fabric or hair gets
 * eaten.
 */
export const KEY_LUMA_MARGIN = 0.11;
export const KEY_LUMA_FEATHER = 0.06;
export const KEY_SATURATION_THRESHOLD = 0.12;
export const KEY_FLAT_OFFSET = 3;
export const KEY_FLAT_DELTA = 0.04;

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
