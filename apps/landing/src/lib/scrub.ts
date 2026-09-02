/**
 * The scroll-scrub arithmetic, reference §5b–§5c, as pure functions.
 *
 * Every number the pinned hero writes to the DOM is computed here, and nothing
 * here touches the DOM: `ScrollVideoHero` is the only caller, it runs these
 * inside a passive scroll listener and a rAF loop, and it assigns the results
 * straight to `style`. Keeping the maths out of the island is what makes the
 * engine testable at all — there is no other way to assert on motion that
 * deliberately never reaches React state.
 */

import type { FilmMaskStops } from "@/lib/hero";

/** How many beats share the pin, and therefore how many fifths follow the wordmark's. */
const BEAT_COUNT = 4;

/** How many equal parts the pin is divided into: the wordmark's, then one per beat. */
const FIFTHS = BEAT_COUNT + 1;

/** The wordmark is gone by an eighth of the pin: `1 − progress × 8`. */
const HERO_FADE_RATE = 8;

/** The overlay holds for this many pixels of scroll before it starts to go. */
const OVERLAY_HOLD_PX = 150;

/** …and is gone this many pixels later. */
const OVERLAY_FADE_PX = 30;

/** Where a beat sits, and whether it may be seen or touched. */
export interface BeatState {
  /** `1` one viewport below the pin, `0` centred, `−1` one viewport above. */
  readonly t: number;
  readonly opacity: 0 | 1;
  readonly pointerEvents: "auto" | "none";
}

/** What the frame bank should fetch and release after painting frame `index`. */
export interface LruPlan {
  /** Frame indices that should hold a live `ImageBitmap`, nearest first. */
  readonly warm: readonly number[];
  /** Frame indices to close and drop, oldest first. */
  readonly evict: readonly number[];
}

/** How far through the pinned section the page has scrolled, clamped to 0…1. */
export function progressFor(scrollY: number, start: number, end: number): number {
  const span = end - start;
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (scrollY - start) / span));
}

/** Opacity of the wordmark and the caption: full at rest, gone by progress 0.125. */
export function heroScroll(progress: number): number {
  return Math.max(0, 1 - progress * HERO_FADE_RATE);
}

/** Below this video time (s) the film is still its wide opening pose: the mask stays at `near`. */
const FILM_ZOOM_START_S = 0.5;

/** By this video time (s) the film has settled into its close, frame-filling pose: the mask is `far`. */
const FILM_ZOOM_END_S = 1;

/**
 * The hero film's edge mask — all six of `lib/hero.ts`'s `FilmMaskStops`
 * fields, i.e. the ellipse's own radii and centre as well as its fade
 * stops — linearly interpolated over `videoTime`, the film's own playback
 * position in seconds (what `ScrollVideoHero` calls `current`), not the
 * pin's scroll `progress`. Every field moves together: the mask is not just
 * fading at a fixed size, it is growing from `near`'s tight ellipse around
 * the wide-shot subject into `far`'s much larger one that only feathers the
 * close-pose frame's own outer margin (see `FILM_MASK_FAR`'s comment for why
 * that ellipse has to be bigger rather than switched off).
 *
 * `videoTime`, deliberately, not `progress` or `heroScroll`'s fraction:
 * `lib/hero.ts`'s `HERO_FILM_MASK` comment measures the film's own camera
 * settling into its close, frame-filling pose within the first second of
 * *playback* (`FILM_ZOOM_START_S`–`FILM_ZOOM_END_S`, from screenshots at a
 * matrix of scroll positions), and the mask exists to match whatever pose is
 * actually on screen. Scroll `progress` tracks that one-to-one only while
 * `current` is chasing `progress × duration` — true of ordinary scrolling,
 * false the moment `prefers-reduced-motion` pins the film to frame 0
 * forever: there `current` never leaves `0`, the wide pose never leaves the
 * screen, and a mask keyed to `progress` instead would grow itself into the
 * wide-shot ellipse from under a subject that is still the small, wide-shot
 * figure it was sized for — reintroducing the exact bare-grey-backdrop
 * failure this mask exists to prevent. Keyed to `videoTime`, reduced motion
 * needs no special case at all: `current` staying `0` forever is already
 * the input this returns `near` for forever.
 */
export function filmMaskStops(videoTime: number, near: FilmMaskStops, far: FilmMaskStops): FilmMaskStops {
  const span = FILM_ZOOM_END_S - FILM_ZOOM_START_S;
  const t = Math.min(1, Math.max(0, (videoTime - FILM_ZOOM_START_S) / span));
  const lerp = (from: number, to: number) => from + (to - from) * t;
  return {
    rx: lerp(near.rx, far.rx),
    ry: lerp(near.ry, far.ry),
    cx: lerp(near.cx, far.cx),
    cy: lerp(near.cy, far.cy),
    black: lerp(near.black, far.black),
    transparent: lerp(near.transparent, far.transparent),
  };
}

/** Opacity of the cut-out overlay: solid for 150px of scroll, then out over 30. */
export function overlayOpacity(scrollPx: number): number {
  return Math.max(0, 1 - Math.max(0, scrollPx - OVERLAY_HOLD_PX) / OVERLAY_FADE_PX);
}

/**
 * Where beat `index` (0…3) stands at `progress`. Beat `i` owns fifth `i + 1` of
 * the pin — the wordmark owns fifth 0 — and travels one full viewport upwards
 * across it, entering from below at `t = 1` and leaving at the top at `t = −1`.
 */
export function beatState(index: number, progress: number): BeatState {
  // `progress × 5 − (index + 1)`, not `(progress − (index + 1)/5) ÷ (1/5)`.
  // The two are the same number in exact arithmetic and not in floating point:
  // the second form leaves dust at every fifth (0.3 − 0.2 is not 0.1), which
  // would leave the last beat one ten-thousandth of a percent on screen — and
  // exposed to a screen reader — at the very bottom of the pin.
  const local = progress * FIFTHS - (index + 1);
  const t = local < 0 ? 1 : local > 1 ? -1 : 1 - 2 * local;
  const inFrame = Math.abs(t) < 1;
  return { t, opacity: inFrame ? 1 : 0, pointerEvents: inFrame ? "auto" : "none" };
}

/**
 * The share of the remaining gap to close this frame: `1 − e^(−dt × tau)`.
 * Framerate-independent, so a 30 Hz display and a 120 Hz one settle in the same
 * wall-clock time rather than the same number of frames.
 */
export function smoothingFor(dt: number, tau: number): number {
  return 1 - Math.exp(-dt * tau);
}

/**
 * Index of the frame whose timestamp is nearest `tMicro` (both in microseconds)
 * in an ascending list, by binary search. Ties take the earlier frame, so the
 * picture never runs ahead of the scroll. `−1` when the bank is empty.
 */
export function nearestIndex(tsList: readonly number[], tMicro: number): number {
  if (tsList.length === 0) return -1;
  let low = 0;
  let high = tsList.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (tsList[mid]! < tMicro) low = mid + 1;
    else high = mid;
  }
  // `low` is the first timestamp at or after `tMicro`; its predecessor is the
  // only other candidate, and wins a tie because it is the earlier frame.
  const previous = low - 1;
  if (previous < 0) return low;
  return tMicro - tsList[previous]! <= tsList[low]! - tMicro ? previous : low;
}

/**
 * Which bitmaps to hold around frame `index` of a `count`-frame bank, given the
 * LRU's current `keys` in insertion order (oldest first) and its cap.
 *
 * The window reaches one frame back and two forward — scrubbing is usually
 * forward, and one frame of history covers a small reversal — and eviction only
 * ever takes entries outside it, so the plan can never close the bitmap the
 * next paint needs.
 */
export function lruPlan(index: number, count: number, keys: readonly number[], max: number): LruPlan {
  const warm: number[] = [];
  for (let i = index - 1; i <= index + 2; i++) if (i >= 0 && i < count) warm.push(i);

  const kept = new Set(warm);
  const evict: number[] = [];
  let overflow = new Set([...keys, ...warm]).size - max;
  for (const key of keys) {
    if (overflow <= 0) break;
    if (kept.has(key)) continue;
    evict.push(key);
    overflow--;
  }
  return { warm, evict };
}
