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

/** The scrubbed hero film (h264 1920×1080, 24 fps, ~10 s). The CDN sends no CORS headers. */
export const VIDEO_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260821_132241_f0feb221-ccb9-4dce-87b4-7dfa66adabb6.mp4";

/**
 * Same-origin path for the same file, served through `next.config.ts`'s
 * `rewrites()`. The `<video>` element loads the CDN URL directly (a media
 * element needs no CORS), but Task 2's frame bank has to `fetch` the bytes and
 * read them — which does — so it goes through this bridge instead.
 */
export const VIDEO_PROXY_PATH = "/hero/scrub.mp4";

/** The transparent PNG that sits above the hero type (subject cut out of frame 0). */
export const OVERLAY_URL =
  "https://thus-sweat-74219310.figma.site/_assets/v11/00ad4deaa54b762c872a70c72f90c221ddf982e9.png";

/**
 * How much scroll the pinned hero owns. Five viewports: one for the wordmark,
 * one for each of the four editorial beats (Task 2's `applyPositions` splits
 * the progress into fifths on exactly this assumption).
 */
export const HERO_HEIGHT_VH = 500;
