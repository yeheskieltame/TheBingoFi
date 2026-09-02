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
 * The night theme's media grade (Phase 7b), shared by the `<video>`, the
 * frame bank's `<canvas>` and the overlay `<img>` so the three read as one
 * consistently-toned figure.
 *
 * `mix-blend-mode: multiply` was tried first, against the page's own
 * `#050a14` ground, and rejected: the film is a near-white studio render
 * (backdrop ~215, wings ~150, even the crown's brightest gold highlight is a
 * blown-out 255), and multiply's result can never exceed the darker of its
 * two inputs. Against a ground this close to black, every one of those
 * pixels — highlight included — lands within a few RGB values of the ground
 * colour itself, which reads as a flat black rectangle with no figure in it
 * at all, let alone a warm crown. This filter chain plus `HERO_TINT_COLOR`
 * laid over the media as a plain (non-blended) translucent layer is the
 * brief's sanctioned fallback: a `brightness`/`contrast`/`saturate` grade
 * pulls the whole image down and flat, and the flat tint pulls the hue
 * toward navy, without multiply's hard floor at "whatever the ground is".
 *
 * Even this fallback cannot make the crown read as vividly gold as the mock —
 * that would need recolouring the crown independently of the wings, and a
 * uniform filter chain cannot target one region of a flat video differently
 * from another. `saturate` is tuned as high as it goes before the studio grey
 * backdrop stops reading as flat and near-black; what is left is a muted
 * warm-bronze crown against cooler navy wings — closer than a fully desaturated
 * grade gets, not the mock's bright gold.
 */
export const HERO_MEDIA_FILTER = "brightness(0.45) contrast(1.18) saturate(0.95)";

/** The flat tint laid over the graded media — `.night-ground`'s gradient's own top stop. */
export const HERO_TINT_COLOR = "#0a1526";

/** Opacity of `HERO_TINT_COLOR`'s layer: enough to read as navy, not enough to go flat. */
export const HERO_TINT_OPACITY = 0.62;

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
