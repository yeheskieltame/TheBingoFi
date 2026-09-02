import assert from "node:assert/strict";
import { test } from "node:test";

import { FILM_MASK_FAR, FILM_MASK_NEAR, LERP_TAU, LRU_MAX, SNAP } from "./hero.ts";
import {
  beatState,
  filmMaskStops,
  heroScroll,
  lruPlan,
  nearestIndex,
  overlayOpacity,
  progressFor,
  smoothingFor,
} from "./scrub.ts";

/** The pinned hero as the engine measures it: a 500vh section on a 900px viewport. */
const START = 200;
const END = START + 5 * 900 - 900;

/**
 * Progress is a ratio of two floats, so a beat's `t` carries the usual binary
 * dust (0.3 − 0.2 is not 0.1). Every `t` assertion is therefore approximate;
 * `opacity` and `pointerEvents` are derived through a comparison and stay exact.
 */
function closeTo(actual: number, expected: number, message: string): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} is not ≈ ${expected}`);
}

test("progressFor maps the pinned range onto 0…1 and clamps outside it", () => {
  assert.equal(progressFor(START, START, END), 0);
  assert.equal(progressFor(END, START, END), 1);
  assert.equal(progressFor(START + (END - START) / 2, START, END), 0.5);
  assert.equal(progressFor(START - 5_000, START, END), 0, "above the section, nothing has scrolled yet");
  assert.equal(progressFor(END + 5_000, START, END), 1, "past the section, the hero is finished");
});

test("progressFor returns 0 for a degenerate range instead of NaN or Infinity", () => {
  // A viewport taller than the section (or a measure() before layout) makes
  // `end <= start`; the raw division would be NaN or Infinity and would poison
  // every style write downstream of it.
  assert.equal(progressFor(500, 200, 200), 0);
  assert.equal(progressFor(500, 200, 100), 0);
});

test("heroScroll fades the wordmark out eight times faster than the scroll", () => {
  assert.equal(heroScroll(0), 1);
  assert.equal(heroScroll(0.0625), 0.5);
  assert.equal(heroScroll(0.125), 0, "gone exactly one eighth of the way through the pin");
  assert.equal(heroScroll(0.5), 0);
  assert.equal(heroScroll(1), 0);
});

test("filmMaskStops is FILM_MASK_NEAR before the film's zoom starts and FILM_MASK_FAR once it has settled", () => {
  assert.deepEqual(
    filmMaskStops(0, FILM_MASK_NEAR, FILM_MASK_FAR),
    FILM_MASK_NEAR,
    "frame 0 — reduced motion's forever",
  );
  assert.deepEqual(filmMaskStops(0.5, FILM_MASK_NEAR, FILM_MASK_FAR), FILM_MASK_NEAR, "still the wide pose");
  assert.deepEqual(filmMaskStops(1, FILM_MASK_NEAR, FILM_MASK_FAR), FILM_MASK_FAR, "the close pose has settled");
  assert.deepEqual(filmMaskStops(10, FILM_MASK_NEAR, FILM_MASK_FAR), FILM_MASK_FAR, "long past the zoom");
});

test("filmMaskStops is linear between FILM_ZOOM_START_S and FILM_ZOOM_END_S, across every field", () => {
  const midpoint = filmMaskStops(0.75, FILM_MASK_NEAR, FILM_MASK_FAR);
  closeTo(midpoint.rx, (FILM_MASK_NEAR.rx + FILM_MASK_FAR.rx) / 2, "rx halfway through the zoom");
  closeTo(midpoint.ry, (FILM_MASK_NEAR.ry + FILM_MASK_FAR.ry) / 2, "ry halfway through the zoom");
  closeTo(midpoint.cx, (FILM_MASK_NEAR.cx + FILM_MASK_FAR.cx) / 2, "cx halfway through the zoom");
  closeTo(midpoint.cy, (FILM_MASK_NEAR.cy + FILM_MASK_FAR.cy) / 2, "cy halfway through the zoom");
  closeTo(midpoint.black, (FILM_MASK_NEAR.black + FILM_MASK_FAR.black) / 2, "black halfway through the zoom");
  closeTo(
    midpoint.transparent,
    (FILM_MASK_NEAR.transparent + FILM_MASK_FAR.transparent) / 2,
    "transparent halfway through the zoom",
  );
});

test("filmMaskStops's far ellipse never fades inside its own black stop — the fade band is a real, ≥15-point span", () => {
  // Requirement (Phase 7b revision 3): the transition itself must stay wide
  // and soft, never collapse into the halo-producing narrow band revision 1
  // shipped.
  assert.ok(FILM_MASK_FAR.transparent - FILM_MASK_FAR.black >= 15, "far stop span is wide enough to avoid a halo");
  assert.ok(FILM_MASK_NEAR.transparent - FILM_MASK_NEAR.black >= 15, "near stop span is wide enough to avoid a halo");
});

test("overlayOpacity holds the cut-out for 150px, then drops it over the next 30", () => {
  assert.equal(overlayOpacity(0), 1);
  assert.equal(overlayOpacity(150), 1);
  assert.equal(overlayOpacity(165), 0.5);
  assert.equal(overlayOpacity(180), 0);
  assert.equal(overlayOpacity(4_000), 0);
});

test("beatState slides each beat up through the viewport across its own fifth", () => {
  for (const index of [0, 1, 2, 3]) {
    const fifth = (index + 1) / 5;

    // Before its fifth: parked one viewport below, invisible, inert.
    const before = beatState(index, fifth - 0.05);
    closeTo(before.t, 1, `beat ${index} before its fifth`);
    assert.equal(before.opacity, 0);
    assert.equal(before.pointerEvents, "none");

    // Halfway through it: centred, fully lit, interactive.
    const centre = beatState(index, fifth + 0.1);
    closeTo(centre.t, 0, `beat ${index} at the midpoint of its fifth`);
    assert.equal(centre.opacity, 1);
    assert.equal(centre.pointerEvents, "auto");

    // Past it: one viewport above, invisible, inert again.
    const after = beatState(index, fifth + 0.25);
    closeTo(after.t, -1, `beat ${index} past its fifth`);
    assert.equal(after.opacity, 0);
    assert.equal(after.pointerEvents, "none");
  }
});

test("beatState is linear inside the fifth, and only one beat is centred at a time", () => {
  // A quarter of the way in, still half a screen low; three quarters, half high.
  closeTo(beatState(0, 0.25).t, 0.5, "quarter of the way through beat 1's fifth");
  closeTo(beatState(0, 0.35).t, -0.5, "three quarters of the way through beat 1's fifth");

  // At progress 0.5 the second beat owns the frame; the first has left, the
  // third and fourth have not arrived.
  const centres = [0, 1, 2, 3].map((index) => beatState(index, 0.5));
  closeTo(centres[0]!.t, -1, "beat 1 has exited");
  closeTo(centres[1]!.t, 0, "beat 2 is centred");
  closeTo(centres[2]!.t, 1, "beat 3 is still below");
  closeTo(centres[3]!.t, 1, "beat 4 is still below");
  assert.deepEqual(
    centres.map((state) => state.opacity),
    [0, 1, 0, 0],
  );
});

test("beatState is exact at every fifth: no beat is left a sliver on screen", () => {
  // `progress × 5 − (index + 1)` is exact at each fifth where the naive
  // `(progress − k/5) ÷ (1/5)` is not, so these are `deepEqual`, not `closeTo`.
  // The last one is the one that matters: at the very bottom of the pin the
  // FIND beat must be gone, opacity 0, and unread by a screen reader.
  const gone = { t: -1, opacity: 0, pointerEvents: "none" } as const;
  const waiting = { t: 1, opacity: 0, pointerEvents: "none" } as const;
  const centred = { t: 0, opacity: 1, pointerEvents: "auto" } as const;

  assert.deepEqual(beatState(0, 0.2), waiting);
  assert.deepEqual(beatState(0, 0.3), centred);
  assert.deepEqual(beatState(0, 0.4), gone);
  assert.deepEqual(beatState(1, 0.5), centred);
  assert.deepEqual(beatState(2, 0.7), centred);
  assert.deepEqual(beatState(3, 0.9), centred);
  assert.deepEqual(beatState(3, 1), gone);
});

test("smoothingFor is the framerate-independent exponential factor", () => {
  assert.ok(Math.abs(smoothingFor(0.016, LERP_TAU) - 0.148) < 0.0005);
  assert.ok(Math.abs(smoothingFor(0.008, LERP_TAU) - 0.0769) < 0.0005, "half the frame, about half the step");
  assert.equal(smoothingFor(0, LERP_TAU), 0, "no elapsed time, no movement");
  assert.ok(smoothingFor(0.1, LERP_TAU) < 1, "even the longest admitted frame never overshoots");
  assert.ok(SNAP > 0 && SNAP < 0.01, "the snap threshold is well under one frame at 24 fps");
});

test("nearestIndex binary-searches the timestamp list and breaks ties low", () => {
  const ts = [0, 100, 200, 300, 400];
  assert.equal(nearestIndex(ts, 0), 0);
  assert.equal(nearestIndex(ts, 99), 1);
  assert.equal(nearestIndex(ts, 149), 1);
  assert.equal(nearestIndex(ts, 150), 1, "an exact tie takes the earlier frame");
  assert.equal(nearestIndex(ts, 151), 2);
  assert.equal(nearestIndex(ts, 400), 4);
});

test("nearestIndex clamps out-of-range times and reports an empty bank", () => {
  const ts = [0, 100, 200];
  assert.equal(nearestIndex(ts, -5_000), 0);
  assert.equal(nearestIndex(ts, 5_000), 2);
  assert.equal(nearestIndex([], 0), -1, "nothing decoded yet");
  assert.equal(nearestIndex([42], 0), 0);
});

test("lruPlan warms i−1…i+2 and keeps the window inside the bank", () => {
  assert.deepEqual(lruPlan(5, 100, [], LRU_MAX).warm, [4, 5, 6, 7]);
  assert.deepEqual(lruPlan(0, 100, [], LRU_MAX).warm, [0, 1, 2], "there is no frame before the first");
  assert.deepEqual(lruPlan(99, 100, [], LRU_MAX).warm, [98, 99], "there is no frame after the last");
  assert.deepEqual(lruPlan(0, 1, [], LRU_MAX).warm, [0]);
  assert.deepEqual(lruPlan(0, 0, [], LRU_MAX), { warm: [], evict: [] }, "an empty bank plans nothing");
});

test("lruPlan evicts the oldest entries once the map would exceed the cap", () => {
  const held = Array.from({ length: LRU_MAX }, (_, index) => index);

  // 28 held + the 4 warmed (29…32, none of them held) = 32 projected, cap 28.
  const plan = lruPlan(30, 100, held, LRU_MAX);
  assert.deepEqual(plan.warm, [29, 30, 31, 32]);
  assert.deepEqual(plan.evict, [0, 1, 2, 3], "oldest first, exactly as many as the overflow");

  // Under the cap nothing is evicted.
  assert.deepEqual(lruPlan(30, 100, held.slice(0, 10), LRU_MAX).evict, []);
});

test("lruPlan never evicts a frame it is about to warm", () => {
  // The warm window sits at the head of the map — i.e. its entries are the
  // oldest — and the map is well over the cap. Evicting them would close the
  // very bitmap the next drawImage needs and flash the canvas.
  const held = Array.from({ length: 34 }, (_, index) => index);
  const { warm, evict } = lruPlan(1, 100, held, LRU_MAX);
  assert.deepEqual(warm, [0, 1, 2, 3]);
  for (const index of warm) assert.ok(!evict.includes(index), `${index} is inside the warm window`);
  assert.deepEqual(evict, [4, 5, 6, 7, 8, 9]);
});
