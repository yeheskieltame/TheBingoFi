"use client";

import {
  KEY_FLAT_DELTA,
  KEY_FLAT_OFFSET,
  KEY_LUMA_FEATHER,
  KEY_LUMA_MARGIN,
  KEY_SATURATION_THRESHOLD,
  LEAD,
  LRU_MAX,
  MP4BOX_INTEGRITY,
  MP4BOX_SRC,
  WATCHDOG_MS,
} from "@/lib/hero";
import { keepBorderConnected } from "@/lib/keyMask";
import { lruPlan, nearestIndex } from "@/lib/scrub";

/**
 * The frame bank (reference §5e): the hero film decoded once, up front, into a
 * list of WebP stills, so scrubbing is a `drawImage` instead of a seek.
 *
 * `video.currentTime = t` on a long-GOP h264 file is a decode from the previous
 * keyframe every time; at scroll speed the element coalesces the requests and
 * the picture lurches. So this module pulls the whole MP4 down, hands it to
 * MP4Box for demuxing, feeds the samples through `VideoDecoder`, and stores
 * every frame as a WebP blob. Painting is then a nearest-timestamp lookup plus
 * a blit from a small pool of live `ImageBitmap`s.
 *
 * Phase 7b revision 4: `store()` also keys the scrub film's light-gray studio
 * floor out of every frame before it is encoded — see `keyStudioFloor` below
 * and `lib/hero.ts`'s `HERO_MEDIA_BLEND` comment for why the cut lives here
 * and not in a CSS mask or blend mode. The stored WebP carries real alpha, so
 * the fixed night-sky photo shows through the floor at paint time and the
 * figure itself is never darkened.
 *
 * Revision 6: the colour/flatness key in `keyStudioFloor` looks at each pixel
 * alone, so a bright, flat, desaturated highlight on the wings, dress or
 * shoulders can pass its gates exactly as the real floor does and gets keyed
 * out as a hole inside the figure. `lib/keyMask.ts`'s `keepBorderConnected`
 * closes that off by construction: the studio always touches the frame's own
 * border and the figure never encloses it, so any key candidate the flood
 * fill cannot reach FROM the border is restored to opaque instead of cut.
 *
 * Revision 7: that border is the top edge and the two sides only — never the
 * bottom's interior. The figure always exits the frame through the bottom in
 * this footage, so fabric there can pass the same gates, and seeding the
 * bottom used to cut ragged bites out of the hem. The bottom's own two
 * corners still seed, through the side columns, so a wide shot where the
 * floor visibly reaches them keys exactly as before.
 *
 * Everything here is best-effort. A browser without WebCodecs, a CDN that will
 * not talk to us, a codec the decoder refuses, a machine that is simply too
 * slow — every one of those ends in `revert()`, which hides the canvas and
 * leaves the `<video>` element's own seeking in charge. The hero works either
 * way; the bank only makes it smooth (and, only there, keyed rather than
 * merely graded).
 */

/* -------------------------------------------------------------- MP4Box types */

/**
 * The slice of MP4Box 0.5.2's UMD global that this module actually calls.
 * MP4Box ships no types and is loaded as a `<script>` rather than a dependency
 * (phase plan, "Dependency rules"), so the surface is declared by hand and kept
 * as narrow as the pipeline needs — nothing untyped escapes this file.
 */
interface Mp4boxDataStream {
  readonly buffer: ArrayBuffer;
}

interface Mp4boxDataStreamConstructor {
  new (buffer: ArrayBuffer | undefined, byteOffset: number, endianness: boolean): Mp4boxDataStream;
  readonly BIG_ENDIAN: boolean;
}

/** A codec-configuration box (`avcC` and friends) that can write itself to a stream. */
interface Mp4boxBox {
  write(stream: Mp4boxDataStream): void;
}

interface Mp4boxSampleEntry {
  readonly avcC?: Mp4boxBox;
  readonly hvcC?: Mp4boxBox;
  readonly vpcC?: Mp4boxBox;
  readonly av1C?: Mp4boxBox;
}

interface Mp4boxTrak {
  readonly mdia: { readonly minf: { readonly stbl: { readonly stsd: { readonly entries: Mp4boxSampleEntry[] } } } };
}

interface Mp4boxVideoTrack {
  readonly id: number;
  readonly codec: string;
  readonly video: { readonly width: number; readonly height: number };
}

interface Mp4boxSample {
  readonly cts: number;
  readonly duration: number;
  readonly timescale: number;
  readonly is_sync: boolean;
  readonly data: Uint8Array;
}

interface Mp4boxFile {
  onReady: ((info: { readonly videoTracks: readonly Mp4boxVideoTrack[] }) => void) | null;
  onSamples: ((id: number, user: unknown, samples: readonly Mp4boxSample[]) => void) | null;
  appendBuffer(buffer: ArrayBuffer): void;
  flush(): void;
  start(): void;
  /** `null` before the `moov` box has been parsed — 0.5.2 returns it, never throws. */
  getTrackById(id: number): Mp4boxTrak | null | undefined;
  setExtractionOptions(id: number, user: unknown, options: { nbSamples: number }): void;
  // No `onError`, deliberately: 0.5.2 declares `this.onError` in the `ISOFile`
  // constructor and never calls it, so a handler would be dead code documenting
  // a mechanism that does not exist. A file this parser cannot read throws
  // synchronously out of `appendBuffer`, which lands in `build()`'s own `catch`
  // and reverts — the ladder is complete without it.
}

/**
 * What `mp4box.all.min.js` actually leaves on `window`: the `MP4Box` object is
 * only `{ createFile }`, and `DataStream` — which the codec description has to
 * be written through — is a second, separate global of its own.
 */
interface Mp4boxNamespace {
  readonly createFile: () => Mp4boxFile;
  readonly DataStream: Mp4boxDataStreamConstructor;
}

declare global {
  interface Window {
    MP4Box?: { createFile(): Mp4boxFile };
    DataStream?: Mp4boxDataStreamConstructor;
  }
}

/* ------------------------------------------------------------- public shape */

export interface FrameBankOptions {
  /** Same-origin path the bytes are read from (the Next rewrite, plan Adaptation 7). */
  readonly fetchUrl: string;
  /** The CDN URL, tried once if the proxy answers badly. Cross-origin, so CORS may end the build here. */
  readonly fallbackUrl: string;
  /** The film's duration in seconds, from the `<video>` element. */
  readonly duration: number;
  /** The canvas the bank owns: it paints it, fades it in, and hides it again on revert. */
  readonly canvas: HTMLCanvasElement;
  /** Called once the bank can paint; the host should draw the current time immediately. */
  readonly onReady: () => void;
  /** Called once if the bank gives up; the host is back on native seeking. */
  readonly onRevert: () => void;
  /** Aborts the build (unmount). */
  readonly signal: AbortSignal;
}

export interface FrameBank {
  /** Paint the frame nearest `time` (seconds). A no-op until ready, and after a revert. */
  draw(time: number): void;
  /** Whether the bank — rather than the `<video>` element — owns the picture. */
  isReady(): boolean;
  /** Release every bitmap and stop the watchdog. Call after aborting the signal. */
  dispose(): void;
}

/** Fallback frame size when a decoded frame reports none (reference §5e). */
const FALLBACK_WIDTH = 1280;
const FALLBACK_HEIGHT = 720;

/** WebP quality for the stored stills — visually lossless here, ~5× smaller than PNG. */
const WEBP_QUALITY = 0.82;

/** Share of the film the bank must actually hold before it is allowed to take the canvas. */
const MIN_COVERAGE = 0.9;

/** `(r, g, b)` in 0…255 to Rec. 709 luma in 0…1 — `keyStudioFloor`'s shared metric. */
function luma709(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/**
 * Whether `(x, y)` sits in a spatially smooth patch: every one of its four
 * `KEY_FLAT_OFFSET`-px neighbours (a pixel off the canvas is simply skipped,
 * not treated as a mismatch) has luma within `KEY_FLAT_DELTA` of `centerLuma`.
 * `lib/hero.ts`'s `KEY_FLAT_OFFSET`/`KEY_FLAT_DELTA` comment has the
 * measurements behind this: it is what actually separates the studio floor
 * from the figure's own brightest, most desaturated highlights, which colour
 * alone cannot.
 */
function isFlatNeighborhood(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  centerLuma: number,
): boolean {
  const offsets: readonly [number, number][] = [
    [KEY_FLAT_OFFSET, 0],
    [-KEY_FLAT_OFFSET, 0],
    [0, KEY_FLAT_OFFSET],
    [0, -KEY_FLAT_OFFSET],
  ];
  for (const [dx, dy] of offsets) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
    const ni = (ny * width + nx) * 4;
    const neighborLuma = luma709(data[ni]!, data[ni + 1]!, data[ni + 2]!);
    if (Math.abs(neighborLuma - centerLuma) > KEY_FLAT_DELTA) return false;
  }
  return true;
}

/** Side length (px) of each corner sample patch `measureFloorLuma` averages. */
const FLOOR_SAMPLE_PATCH = 6;

/** How far in (px) from each edge the sample patches sit, clear of the frame's outermost, noisiest pixels. */
const FLOOR_SAMPLE_INSET = 8;

/**
 * Estimate THIS frame's own studio-floor brightness by averaging a small
 * patch at each of the four corners, then taking the median of the four
 * averages. The push-in (`lib/hero.ts`'s `KEY_LUMA_MARGIN` comment) keeps all
 * four corners clear of the subject for the entire clip — confirmed by
 * sampling the source footage's final frame as well as its opening one — so
 * this is a reliable per-frame reference even though the clip's own exposure
 * drifts substantially between them. The median, not the mean, min, or max:
 * it is insensitive to any ONE corner being an outlier (a stray hair, a
 * compression artefact, a corner the vignette darkens more than the others)
 * without silently dropping to an average dragged around by one bad reading.
 */
function measureFloorLuma(data: Uint8ClampedArray, width: number, height: number): number {
  const corners: [number, number][] = [
    [FLOOR_SAMPLE_INSET, FLOOR_SAMPLE_INSET],
    [width - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH, FLOOR_SAMPLE_INSET],
    [FLOOR_SAMPLE_INSET, height - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH],
    [width - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH, height - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH],
  ];
  const patchAverages = corners.map(([startX, startY]) => {
    let total = 0;
    let count = 0;
    for (let y = startY; y < startY + FLOOR_SAMPLE_PATCH; y++) {
      for (let x = startX; x < startX + FLOOR_SAMPLE_PATCH; x++) {
        const i = (y * width + x) * 4;
        total += luma709(data[i]!, data[i + 1]!, data[i + 2]!);
        count++;
      }
    }
    return total / count;
  });
  patchAverages.sort((a, b) => a - b);
  // Even count (4): the median is the mean of the two middle values.
  return (patchAverages[1]! + patchAverages[2]!) / 2;
}

/**
 * The candidate mask `keyStudioFloor` builds each call, reused across frames
 * for the same reason `keyMask.ts`'s own flood-fill buffer is: one
 * `width × height` allocation for the whole bank instead of one per frame.
 * `store()` runs the whole pipeline serialised (its own comment), so there is
 * never a second call in flight to race this against.
 */
let keyCandidateMask: Uint8Array | null = null;

/**
 * Zero the alpha of the scrub film's studio floor, in place, on whatever is
 * currently painted into `context`'s `width × height` surface. Called once
 * per decoded frame from `store()`, at build time, not per paint — the cost
 * is paid once for the whole bank, not on every scroll frame.
 *
 * The floor is a flat, near-neutral light gray, so a pixel is only a KEY
 * CANDIDATE when it clears BOTH of `lib/hero.ts`'s colour gates: luma within
 * `KEY_LUMA_MARGIN` of THIS frame's own measured floor brightness
 * (`measureFloorLuma`, which is why this reads relative to `floorLuma` rather
 * than a fixed number — see its own comment and `KEY_LUMA_MARGIN`'s in
 * `lib/hero.ts` for why the footage's drifting exposure makes that
 * necessary) AND saturation below `KEY_SATURATION_THRESHOLD` — the `AND` is
 * what keeps a bright but colourful pixel (a lit gold highlight, pale skin
 * with any warmth to it) from being mistaken for floor. Colour alone is not
 * enough, though: the wings' and crown's own brightest, most desaturated
 * highlights repeatedly measure within a few luma points of the floor's own
 * measured brightness in the SAME frame (see `KEY_FLAT_OFFSET`'s comment).
 * `isFlatNeighborhood` is the third, deciding gate — only a candidate that is
 * ALSO spatially smooth actually keys, which the floor is and the figure's
 * own textured highlights are not.
 *
 * None of those three gates looks past its own pixel, though, so a bright,
 * flat, desaturated highlight INSIDE the figure's own silhouette can pass
 * all three exactly as the real floor does — Phase 7b revision 5's black
 * speckle holes in the wings, dress and shoulders. `keepBorderConnected`
 * (`lib/keyMask.ts`) is the fourth gate, and the one that actually decides:
 * the studio floor always touches this frame's own border and the figure
 * never grows large enough to enclose it, so only the candidates the flood
 * fill can reach FROM the border are really floor. Every other candidate —
 * an interior island the fill never reaches — is restored to fully opaque
 * instead, making an interior hole impossible by construction rather than
 * merely unlikely.
 *
 * The luma gate is what feathers, and only for candidates the fill keeps: a
 * flat, border-reached candidate stays fully opaque below
 * `floorLuma − margin − feather`, is fully transparent at
 * `floorLuma − margin` and above, and ramps linearly in between, so a
 * genuinely flat floor edge dissolves into the sky instead of cutting out
 * along a hard ring.
 */
function keyStudioFloor(context: CanvasRenderingContext2D, width: number, height: number): void {
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  const floorLuma = measureFloorLuma(data, width, height);
  const threshold = floorLuma - KEY_LUMA_MARGIN;
  const featherStart = threshold - KEY_LUMA_FEATHER;

  const pixelCount = width * height;
  if (keyCandidateMask === null || keyCandidateMask.length !== pixelCount) {
    keyCandidateMask = new Uint8Array(pixelCount);
  }
  const candidates = keyCandidateMask;

  // Pass 1: the original three colour/flatness gates, unchanged — but recorded
  // into a candidate mask instead of touching alpha directly, since a
  // candidate is not yet known to be real floor until the border-connectivity
  // pass below has had a say.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = p * 4;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const saturation = max === 0 ? 0 : (max - min) / max;
      if (saturation >= KEY_SATURATION_THRESHOLD) {
        candidates[p] = 0; // coloured enough to be the subject, never the floor.
        continue;
      }

      const pixelLuma = luma709(r, g, b);
      if (pixelLuma <= featherStart) {
        candidates[p] = 0; // dark or mid-toned relative to this frame's floor: not it.
        continue;
      }

      candidates[p] = isFlatNeighborhood(data, width, height, x, y, pixelLuma) ? 1 : 0; // textured: a figure highlight, not the floor.
    }
  }

  // Pass 2: keep only the candidates the flood fill can reach from the
  // border — see the function doc above for why an unreached one is always a
  // figure highlight, never real floor.
  const reachable = keepBorderConnected(candidates, width, height);

  // Pass 3: feather and cut alpha, but only for the survivors. Every other
  // pixel — never a candidate, or a candidate the fill restored — is left
  // exactly as `drawImage` painted it: fully opaque.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (reachable[p] !== 1) continue;
      const i = p * 4;
      const pixelLuma = luma709(data[i]!, data[i + 1]!, data[i + 2]!);
      const keep = pixelLuma >= threshold ? 0 : 1 - (pixelLuma - featherStart) / KEY_LUMA_FEATHER;
      data[i + 3] = Math.round(data[i + 3]! * keep);
    }
  }
  context.putImageData(image, 0, 0);
}

/**
 * Whether `context`'s surface holds a genuinely decoded frame, not a blank one.
 *
 * The bug this exists to catch (found by instrumenting a flaky p100-scrub
 * repro, not by inspection — see `paintKeyedStill`'s own comment): a `<video>`
 * can report `readyState === HAVE_ENOUGH_DATA` and real `videoWidth`/
 * `videoHeight` while the compositor texture behind it is not actually
 * sample-able yet, and `drawImage()` on it neither throws nor no-ops — it
 * paints solid black, silently, as if that were the frame. `keyStudioFloor`
 * cannot tell that apart from a genuinely dark shot: an all-black image has
 * luma 0 at every pixel including its four "floor" corners, so `floorLuma`
 * measures 0 too, nothing clears the darkness gate, the flood fill finds the
 * whole frame flat and border-connected, and every pixel keys fully
 * transparent — turning a bad draw into a confidently blank canvas instead of
 * an obviously-wrong black one. The four corners sampled here are the same
 * ones `measureFloorLuma` reads; the real studio floor is a light gray in
 * every frame of this footage, at every corner, so a corner that reads as
 * pure black is a frame that never actually decoded, not a dim real one.
 */
function hasDecodedContent(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  const corners: [number, number][] = [
    [FLOOR_SAMPLE_INSET, FLOOR_SAMPLE_INSET],
    [width - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH, FLOOR_SAMPLE_INSET],
    [FLOOR_SAMPLE_INSET, height - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH],
    [width - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH, height - FLOOR_SAMPLE_INSET - FLOOR_SAMPLE_PATCH],
  ];
  return corners.some(([x, y]) => {
    const { data } = context.getImageData(x, y, FLOOR_SAMPLE_PATCH, FLOOR_SAMPLE_PATCH);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 2 || data[i + 1]! > 2 || data[i + 2]! > 2) return true;
    }
    return false;
  });
}

/**
 * Scratch canvas `paintKeyedStill` draws and keys onto before the display
 * canvas is ever touched — one instance, reused across calls, the same
 * pattern `store()` below uses for the bank's own build-time scratch. Sized
 * lazily to whatever the display canvas turns out to be; `ScrollVideoHero`'s
 * canvas has fixed `width`/`height` attributes for the life of the page, so
 * in practice this is allocated once and never resized again.
 */
let stillScratch: HTMLCanvasElement | null = null;
let stillScratchContext: CanvasRenderingContext2D | null = null;

/**
 * Draw one frame from `source` (the `<video>` element, seeked to whatever
 * time is wanted) into `canvas` and key its studio floor out, exactly like
 * every still the frame bank itself stores — but as a single, synchronous
 * paint, with no WebP round trip.
 *
 * This exists because `mix-blend-mode: multiply` on the `<video>` element
 * (`lib/hero.ts`'s `HERO_MEDIA_BLEND`) turned out not to be the reliable
 * fallback it was meant to be: measured directly, repeatedly, across
 * multiple independent page loads, the blend does not resolve against the
 * fixed sky at all in some fraction of them — the same bright, ungraded
 * studio frame the frame bank exists to remove. That is not a rare edge
 * case: it is what every visitor sees for the ~15–20s the bank takes to
 * build (frame 0, the visible resting pose, is on this path for the WHOLE of
 * that window on every page load), for the full session under
 * `prefers-reduced-motion`, and permanently on a browser without WebCodecs.
 * `ScrollVideoHero` calls this whenever the `<video>` settles on a frame the
 * bank is not yet ready to paint instead, and shows the canvas in the
 * video's place — the same keyed-canvas-over-the-fixed-sky compositing the
 * bank itself relies on, which plain alpha compositing (not a blend mode)
 * resolves correctly.
 *
 * Not called on every scrub frame while the film is actively moving without
 * a bank — `keyStudioFloor`'s per-pixel pass is too expensive for 60Hz — only
 * when the `<video>` element itself reports a new decoded frame (its own
 * `seeked` event), which is naturally throttled to however fast the element
 * can actually seek.
 *
 * Everything up through the key runs on the SCRATCH canvas, never the
 * display one — draw, validate, key, all off-screen. The display canvas is
 * touched only in the last two lines, and only once every step before them
 * has actually succeeded: cleared and repainted in the same synchronous
 * pair, from a scratch surface that is already a complete, keyed frame. A
 * failure anywhere upstream — no context, a black non-frame
 * (`hasDecodedContent`), a tainted canvas — returns `false` with the display
 * canvas exactly as it was; the previous frame stays up rather than a torn
 * or blank one replacing it (found live: an instant scrub to the pin's end
 * could catch this function between `drawImage` and the key, on the video's
 * own black-frame race described in `hasDecodedContent`'s comment, and leave
 * the canvas fully transparent — the fixed night sky with no figure at all —
 * for as long as the video stayed wedged on that non-frame).
 *
 * Returns whether it actually painted. `false` if the canvas could not hand
 * back a 2D context, if the source has not really decoded yet even though it
 * claims to have, or if `getImageData` throws — a cross-origin `<video>`
 * without a CORS-clean fetch taints the canvas this way (`ScrollVideoHero`'s
 * `<video>` sets `crossOrigin="anonymous"` specifically so it does not; this
 * catch is the second line of defence, for a CDN response that stops sending
 * `Access-Control-Allow-Origin` some day). Either way the caller must not
 * swap the `<video>` out for a canvas it never painted into — that would show
 * a blank or stale frame instead of a merely ungraded one.
 */
export function paintKeyedStill(canvas: HTMLCanvasElement, source: CanvasImageSource): boolean {
  if (!stillScratch || stillScratch.width !== canvas.width || stillScratch.height !== canvas.height) {
    stillScratch = document.createElement("canvas");
    stillScratch.width = canvas.width;
    stillScratch.height = canvas.height;
    stillScratchContext = stillScratch.getContext("2d", { alpha: true, willReadFrequently: true });
  }
  const scratch = stillScratch;
  const scratchContext = stillScratchContext;
  if (!scratchContext) return false; // no 2D context available; let the caller keep its own fallback showing.

  try {
    scratchContext.clearRect(0, 0, scratch.width, scratch.height);
    scratchContext.drawImage(source, 0, 0, scratch.width, scratch.height);
    if (!hasDecodedContent(scratchContext, scratch.width, scratch.height)) return false;
    keyStudioFloor(scratchContext, scratch.width, scratch.height);
  } catch {
    return false; // most likely a tainted canvas (see the comment above); the raw video is the fallback.
  }

  const context = canvas.getContext("2d", { alpha: true });
  if (!context) return false; // no 2D context available; let the caller keep its own fallback showing.
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(scratch, 0, 0);
  return true;
}

/** One injection per document, shared by every bank built on the page. */
let mp4boxLoader: Promise<Mp4boxNamespace> | null = null;

/** Both globals, or nothing — the pipeline needs the pair. */
function readGlobals(): Mp4boxNamespace | null {
  const mp4box = window.MP4Box;
  const dataStream = window.DataStream;
  if (!mp4box || !dataStream) return null;
  return { createFile: () => mp4box.createFile(), DataStream: dataStream };
}

function injectMp4Box(): Promise<Mp4boxNamespace> {
  return new Promise<Mp4boxNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = MP4BOX_SRC;
    script.async = true;
    script.integrity = MP4BOX_INTEGRITY;
    script.crossOrigin = "anonymous"; // required for SRI; jsdelivr sends access-control-allow-origin: *
    script.addEventListener("load", () => {
      const namespace = readGlobals();
      if (namespace) resolve(namespace);
      else reject(new Error("MP4Box loaded but registered no usable global"));
    });
    script.addEventListener("error", () => reject(new Error("MP4Box script failed to load")));
    document.head.appendChild(script);
  });
}

function loadMp4Box(): Promise<Mp4boxNamespace> {
  const existing = readGlobals();
  if (existing) return Promise.resolve(existing);
  // One `<script>` per document — but a *rejected* load is deliberately not
  // kept. A jsdelivr blip would otherwise disqualify the frame bank for the
  // lifetime of the document, including every later mount; clearing the slot
  // on rejection lets the next mount try the CDN again.
  mp4boxLoader ??= injectMp4Box().catch((error: unknown) => {
    mp4boxLoader = null;
    throw error;
  });
  return mp4boxLoader;
}

/**
 * The decoder's `description`: the raw codec-configuration box, header removed.
 * `VideoDecoder` wants the box's payload (SPS/PPS for h264), and MP4Box can only
 * hand it over by serialising the box — hence the round trip through a
 * big-endian `DataStream` and the 8-byte slice past `size` + `type`.
 */
function codecDescription(mp4box: Mp4boxNamespace, file: Mp4boxFile, trackId: number): Uint8Array | undefined {
  const trak = file.getTrackById(trackId);
  for (const entry of trak?.mdia.minf.stbl.stsd.entries ?? []) {
    const box = entry.avcC ?? entry.hvcC ?? entry.vpcC ?? entry.av1C;
    if (!box) continue;
    const stream = new mp4box.DataStream(undefined, 0, mp4box.DataStream.BIG_ENDIAN);
    box.write(stream);
    return new Uint8Array(stream.buffer, 8);
  }
  return undefined;
}

/**
 * Start decoding the film into `options.canvas`. Returns immediately; the build
 * runs in the background and reports through `onReady` / `onRevert`.
 */
export function buildFrameBank(options: FrameBankOptions): FrameBank {
  const { canvas, signal } = options;

  /**
   * The host's `signal` covers only the unmount case (I-4). A watchdog or
   * error revert has to stop the in-flight `fetch` too, or the abandoned
   * request keeps streaming the 11.7MB file to nowhere and the visit pays
   * for it twice — on exactly the connections Adaptation 10 exists to
   * protect (N-1). This controller is the one thing both `revert()` and the
   * host's own signal can abort; `loadBytes` reads only this one, and
   * aborting it also aborts an in-progress `response.arrayBuffer()` read,
   * not just the request (the Fetch spec ties body consumption to the same
   * signal).
   */
  const internal = new AbortController();
  if (signal.aborted) internal.abort();
  else signal.addEventListener("abort", () => internal.abort(), { once: true });

  /**
   * Every still is stored at the size it will be painted at — the hero canvas's
   * own — and never at the film's. A 1920×1080 still is 2.25× the pixels of
   * anything that can ever be seen: 2.25× the WebP bytes held for the page's
   * lifetime, and 2.25× the memory of every live `ImageBitmap` in the LRU.
   */
  const stillWidth = canvas.width || FALLBACK_WIDTH;
  const stillHeight = canvas.height || FALLBACK_HEIGHT;

  const frames: { ts: number; blob: Blob }[] = [];
  let timestamps: number[] = [];
  const lru = new Map<number, ImageBitmap | null>();

  let context: CanvasRenderingContext2D | null = null;
  let scratch: HTMLCanvasElement | null = null;
  let scratchContext: CanvasRenderingContext2D | null = null;

  let ready = false;
  let reverted = false;
  let painted = false;
  let drawnIndex = -1;
  /** The index the LRU plan was last run for; nothing can change it but a move. */
  let plannedIndex = -1;
  /** The most recent time the host asked for, so `onReady` can paint the right frame. */
  let wanted = 0;
  /** Set while a decode pass is running: how to unwind it from the outside. */
  let abandonPass: ((error: Error) => void) | null = null;

  const watchdog = setTimeout(() => revert("watchdog"), WATCHDOG_MS);

  function releaseBitmaps(): void {
    for (const bitmap of lru.values()) bitmap?.close();
    lru.clear();
    drawnIndex = -1;
    plannedIndex = -1;
  }

  /**
   * Every checkpoint in `build()` runs through here. Once the signal is aborted
   * or the bank has reverted, whatever has been decoded so far is memory nobody
   * will ever paint — and carrying on would repopulate a bank that has already
   * told its host it gave up, and could still reach `onReady()` after
   * `onRevert()`. So the build stops dead, and drops what it was holding.
   */
  function buildAbandoned(): boolean {
    if (!signal.aborted && !reverted) return false;
    frames.length = 0;
    timestamps = [];
    return true;
  }

  /**
   * Give up, once. The canvas goes back to transparent and the `<video>`
   * element's own seeking — which never stopped working — takes the picture
   * again. One line in the console, deliberately: this is a degradation, not an
   * error, and it must not read as a broken page.
   */
  function revert(reason: string): void {
    if (reverted) return;
    reverted = true;
    ready = false;
    clearTimeout(watchdog);
    // Stop the bytes first, before `onRevert()` promotes the element to
    // `preload="auto"` below — otherwise the element's fresh download and
    // the bank's abandoned one overlap on the wire (N-1).
    internal.abort();
    // A pass parked on its backpressure gate would otherwise wait for outputs
    // that are no longer wanted, holding the decoder and its frames for as long
    // as the page lives. Unwinding it lets `build()` reach its next checkpoint
    // and drop everything.
    abandonPass?.(new Error("reverted"));
    releaseBitmaps();
    frames.length = 0;
    timestamps = [];
    canvas.style.opacity = "0";
    console.warn(`[hero] frame bank unavailable (${reason}); scrubbing the video element directly.`);
    options.onRevert();
  }

  /* ------------------------------------------------------------------ bytes */

  async function loadBytes(): Promise<ArrayBuffer> {
    try {
      const response = await fetch(options.fetchUrl, { signal: internal.signal });
      if (response.ok) return await response.arrayBuffer();
    } catch (error) {
      if (internal.signal.aborted) throw error;
      // The proxy is unreachable rather than unhappy; the CDN is still worth a try.
    }
    // One retry against the origin. It is cross-origin, so it only works while
    // that host chooses to send `Access-Control-Allow-Origin` (today's CDN
    // does); when it stops, this throws and the ladder ends in `revert()`.
    const direct = await fetch(options.fallbackUrl, { signal: internal.signal });
    if (!direct.ok) throw new Error(`fallback responded ${direct.status}`);
    return await direct.arrayBuffer();
  }

  /* ---------------------------------------------------------------- storage */

  /**
   * One decoded frame → one WebP blob. Runs serialised (see the output chain),
   * so the single scratch canvas is never written by two frames at once.
   */
  async function store(frame: VideoFrame): Promise<void> {
    // A frame that arrives after the bank has given up is worth nothing but the
    // ~3MB it holds. Close it and drop it rather than re-filling a bank whose
    // host is already back on native seeking.
    if (reverted || signal.aborted) {
      frame.close();
      return;
    }
    // Source rectangle: display-space coordinates throughout, because that is
    // what it *is* — the visible picture, not a crop of one. A 1080p h264
    // frame is coded at 1920×1088 (macroblocks are 16 rows tall and 1080 is
    // not a multiple of 16), but a VideoFrame's intrinsic size for `drawImage`
    // is its *display* size, which already excludes that padding. Mixing
    // `codedWidth` in for the width (as an earlier version did) happened to
    // work only because 1920 is itself a multiple of 16; any asset whose
    // coded width exceeds its display width would over-read into padding and
    // letterbox the still.
    //
    // Destination: the hero canvas's own size, so nothing is stored that the
    // blit would only throw away again.
    const sourceWidth = frame.displayWidth || FALLBACK_WIDTH;
    const sourceHeight = frame.displayHeight || FALLBACK_HEIGHT;
    const ts = frame.timestamp;
    try {
      if (!scratch) {
        scratch = document.createElement("canvas");
        scratch.width = stillWidth;
        scratch.height = stillHeight;
      }
      // `{ alpha: true }` (Phase 7b revision 4): the studio floor key below
      // writes real per-pixel transparency into this surface, and a
      // `{ alpha: false }` context would discard it silently on `toBlob`.
      // `willReadFrequently` because `keyStudioFloor` calls `getImageData` on
      // this exact context once per decoded frame — the browser otherwise
      // optimises the surface for GPU compositing instead of CPU readback,
      // which is the wrong trade-off for a canvas whose entire job is that
      // readback.
      scratchContext ??= scratch.getContext("2d", { alpha: true, willReadFrequently: true });
      if (!scratchContext) throw new Error("no 2D canvas context for the frame store");
      scratchContext.drawImage(frame, 0, 0, sourceWidth, sourceHeight, 0, 0, stillWidth, stillHeight);
      keyStudioFloor(scratchContext, stillWidth, stillHeight);
    } finally {
      frame.close();
    }
    const surface = scratch;
    // WebP's own alpha channel carries the key — no separate mask asset, and
    // Chromium's/Firefox's WebP encoder keeps alpha lossless regardless of
    // `WEBP_QUALITY`, so the cutout edge is exact even though the RGB is not.
    const blob = await new Promise<Blob | null>((resolve) => {
      surface.toBlob(resolve, "image/webp", WEBP_QUALITY);
    });
    if (blob && !reverted) frames.push({ ts, blob });
  }

  /* ---------------------------------------------------------------- decoding */

  /**
   * Feed every sample through one `VideoDecoder` pass, with backpressure: no
   * more than `LEAD` chunks may be in flight ahead of the frames that have been
   * stored, or a ten-second film queues a thousand frames at once and the tab
   * is killed for memory.
   */
  async function decodePass(config: VideoDecoderConfig, samples: readonly Mp4boxSample[]): Promise<void> {
    frames.length = 0;

    /**
     * Frames that have been **stored** — drawn, closed and encoded — not frames
     * the decoder has emitted. The difference is the whole point of the
     * backpressure: WebP encoding is 2–3× slower than decoding, so a counter
     * that advanced on emission let the feed run a whole film ahead of the
     * encoder, and every frame queued behind the promise chain is a live
     * `VideoFrame` holding ~3MB. Counting stored frames is what makes `LEAD`
     * mean what §5e says it means.
     */
    let stored = 0;
    let waiter: { count: number; resolve: () => void } | null = null;
    const release = () => {
      if (waiter && stored >= waiter.count) {
        waiter.resolve();
        waiter = null;
      }
    };
    const until = (count: number) =>
      stored >= count
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            waiter = { count, resolve };
          });

    let chain: Promise<void> = Promise.resolve();
    let failure: Error | null = null;
    // Deadlock safety: a decoder error, an abort, or a failed store all land
    // here, and here the counter is taken past any count the feed loop can be
    // waiting for — so the pending `until()` always resolves.
    const fail = (error: unknown) => {
      failure ??= error instanceof Error ? error : new Error(String(error));
      stored = Number.MAX_SAFE_INTEGER;
      release();
    };

    const decoder = new VideoDecoder({
      output: (frame) => {
        chain = chain
          .then(() => store(frame))
          .then(() => {
            stored++;
            release();
          }, fail);
      },
      error: fail,
    });
    const onAbort = () => fail(new Error("aborted"));
    signal.addEventListener("abort", onAbort);
    abandonPass = fail;

    try {
      decoder.configure(config);
      for (let index = 0; index < samples.length; index++) {
        if (failure || reverted) break;
        const sample = samples[index]!;
        decoder.decode(
          new EncodedVideoChunk({
            type: sample.is_sync ? "key" : "delta",
            timestamp: (sample.cts * 1e6) / sample.timescale,
            duration: (sample.duration * 1e6) / sample.timescale,
            data: sample.data,
          }),
        );
        if (index >= LEAD) await until(index - LEAD);
      }
      if (failure) throw failure;
      await decoder.flush();
      await chain;
      if (failure) throw failure;
    } finally {
      abandonPass = null;
      signal.removeEventListener("abort", onAbort);
      if (decoder.state !== "closed") decoder.close();
      // Drain whatever the output chain still holds before the next pass (or
      // the caller) touches `frames`, and so that every straggling VideoFrame
      // is closed rather than left to the collector.
      await chain.catch(() => {});
    }
  }

  /* --------------------------------------------------------------- assembly */

  async function build(): Promise<void> {
    const [bytes, mp4box] = await Promise.all([loadBytes(), loadMp4Box()]);
    if (buildAbandoned()) return;

    // MP4Box reads the offset of the chunk it is given off the buffer itself.
    (bytes as ArrayBuffer & { fileStart: number }).fileStart = 0;

    const file = mp4box.createFile();
    const samples: Mp4boxSample[] = [];
    let track: Mp4boxVideoTrack | undefined;
    let description: Uint8Array | undefined;

    file.onSamples = (_id, _user, delivered) => {
      for (const sample of delivered) samples.push(sample);
    };
    file.onReady = (info) => {
      track = info.videoTracks[0];
      if (!track) return;
      description = codecDescription(mp4box, file, track.id);
      file.setExtractionOptions(track.id, null, { nbSamples: Number.POSITIVE_INFINITY });
      file.start();
    };

    // Synchronous: a file MP4Box cannot parse throws out of `appendBuffer` and
    // is caught by this build's own `catch` (see the note by `Mp4boxFile`).
    file.appendBuffer(bytes);
    file.flush();

    if (buildAbandoned()) return;
    if (!track) throw new Error("the file carries no video track");
    if (samples.length === 0) throw new Error("no samples were extracted");

    const config: VideoDecoderConfig = {
      codec: track.codec,
      codedWidth: track.video.width,
      codedHeight: track.video.height,
      description,
    };

    try {
      await decodePass(config, samples);
    } catch (hardwareError) {
      if (buildAbandoned()) return;
      // One retry down the ladder: some GPUs refuse this profile, and their
      // software decoder does not.
      console.info(`[hero] hardware decode failed (${String(hardwareError)}); retrying in software.`);
      await decodePass({ ...config, hardwareAcceleration: "prefer-software" }, samples);
    }

    if (buildAbandoned()) return;
    if (frames.length === 0) throw new Error("the decoder produced no frames");

    frames.sort((a, b) => a.ts - b.ts);
    timestamps = frames.map((frame) => frame.ts);

    // A bank that stops short of the film would freeze on its last still for
    // the rest of the pin, which looks like a bug rather than a fallback. A
    // truncated decode therefore reverts instead: the video element seeks the
    // whole file, always.
    const covered = (timestamps[timestamps.length - 1] ?? 0) / 1e6;
    if (covered < options.duration * MIN_COVERAGE) {
      throw new Error(`decoded only ${covered.toFixed(2)}s of ${options.duration.toFixed(2)}s`);
    }

    const first = nearestIndex(timestamps, wanted * 1e6);
    const entry = frames[first];
    if (entry) {
      const bitmap = await createImageBitmap(entry.blob);
      // The bank can be torn down or reverted while a bitmap is being made, and
      // one that never reaches the LRU is nobody else's to close.
      if (buildAbandoned()) {
        bitmap.close();
        return;
      }
      lru.set(first, bitmap);
    }

    clearTimeout(watchdog);
    ready = true;
    options.onReady();
    draw(wanted);
  }

  /* --------------------------------------------------------------- painting */

  async function warm(index: number): Promise<void> {
    const entry = frames[index];
    if (!entry) return;
    try {
      const bitmap = await createImageBitmap(entry.blob);
      // The entry may have been evicted, or the whole bank torn down, while the
      // bitmap was being made; in either case it is ours to close.
      if (!reverted && lru.get(index) === null) lru.set(index, bitmap);
      else bitmap.close();
    } catch {
      lru.delete(index);
      // A key left the map without a plan; let the next draw make a new one.
      plannedIndex = -1;
    }
  }

  function draw(time: number): void {
    wanted = time;
    if (!ready || reverted) return;

    const index = nearestIndex(timestamps, time * 1e6);
    if (index < 0) return;

    const bitmap = lru.get(index);
    // Audited for the p100-scrub blank canvas (`paintKeyedStill`'s own comment
    // has the actual cause, which was there, not here): this `clearRect` is
    // already strictly inside the `bitmap &&` branch below, so an LRU miss on
    // a jump to an un-warmed index takes neither branch and leaves whatever
    // was last drawn on screen — a stale frame, never a cleared one.
    if (bitmap && index !== drawnIndex) {
      // `{ alpha: true }` (Phase 7b revision 4): each bitmap now carries the
      // keyed studio floor as real transparency, and the display canvas has
      // to preserve it so the fixed night-sky photo beneath the page shows
      // through. `clearRect` first, or a pixel the new bitmap keys out would
      // still show the *previous* bitmap's opaque pixel underneath it —
      // `drawImage`'s default `source-over` composite blends onto whatever
      // is already there, it does not replace it.
      context ??= canvas.getContext("2d", { alpha: true });
      context?.clearRect(0, 0, canvas.width, canvas.height);
      context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      drawnIndex = index;
      if (!painted) {
        painted = true;
        // The canvas carries `transition-opacity duration-200`, so the bank
        // dissolves into the video rather than cutting to it.
        canvas.style.opacity = "1";
        // `data-picture-source` — see `ScrollVideoHero.tsx`'s `paintVideoFrame`
        // for why this exists (it sets the same attribute to `"video"`) and
        // who reads it (the e2e suite, not this app's own styling).
        canvas.dataset.pictureSource = "bank";
      }
    }

    // The warm/evict plan cannot change while the index does not: `lruPlan`
    // copies the key list and builds two Sets, and the map's key set only ever
    // changes because a plan changed it. Repeating one at 60Hz on a still
    // scroll is pure garbage collection.
    if (index === plannedIndex) return;
    plannedIndex = index;

    const plan = lruPlan(index, frames.length, [...lru.keys()], LRU_MAX);
    for (const candidate of plan.warm) {
      if (lru.has(candidate)) continue;
      lru.set(candidate, null);
      void warm(candidate);
    }
    for (const candidate of plan.evict) {
      lru.get(candidate)?.close();
      lru.delete(candidate);
      if (candidate === drawnIndex) drawnIndex = -1;
    }
  }

  void build().catch((error: unknown) => {
    if (signal.aborted) return;
    revert(String(error));
  });

  return {
    draw,
    isReady: () => ready && !reverted,
    dispose: () => {
      clearTimeout(watchdog);
      ready = false;
      releaseBitmaps();
      frames.length = 0;
      timestamps = [];
      // Nothing will repaint this canvas, so it must not be left showing the
      // last frame it painted — a mid-session switch to reduced motion tears
      // the bank down while the hero stays on screen.
      canvas.style.opacity = "0";
    },
  };
}
