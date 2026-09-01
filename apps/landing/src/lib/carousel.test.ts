import assert from "node:assert/strict";
import { test } from "node:test";

import { cardCounter, cardPose, circularOffset, MAX_DEPTH, stepBy } from "./carousel.ts";

const COUNT = 5;

test("circularOffset is 0 for the active card and signed around the ring", () => {
  assert.equal(circularOffset(2, 2, COUNT), 0);
  assert.deepEqual(
    Array.from({ length: COUNT }, (_, index) => circularOffset(index, 0, COUNT)),
    [0, 1, 2, -2, -1],
  );
  // Same ring, seen from the other side: every card keeps a distance in -2..2.
  for (let active = 0; active < COUNT; active += 1) {
    for (let index = 0; index < COUNT; index += 1) {
      const offset = circularOffset(index, active, COUNT);
      assert.ok(Math.abs(offset) <= MAX_DEPTH, `${index} from ${active} is ${offset}`);
    }
  }
});

test("circularOffset visits every offset exactly once", () => {
  const offsets = Array.from({ length: COUNT }, (_, index) => circularOffset(index, 3, COUNT)).sort((a, b) => a - b);
  assert.deepEqual(offsets, [-2, -1, 0, 1, 2]);
});

test("the active card is centred, upright and nearest", () => {
  const pose = cardPose(0);
  assert.equal(pose.x, 0);
  assert.equal(pose.rotateY, 0);
  assert.equal(pose.opacity, 1);
  assert.equal(pose.z, 220);
});

test("poses recede monotonically with distance", () => {
  const [near, mid, far] = [cardPose(0), cardPose(1), cardPose(2)];
  assert.ok(near.z > mid.z && mid.z > far.z, "z recedes");
  assert.ok(near.opacity > mid.opacity && mid.opacity > far.opacity, "opacity fades");
  assert.ok(near.zIndex > mid.zIndex && mid.zIndex > far.zIndex, "the active card paints last");
  assert.ok(Math.abs(near.x) < Math.abs(mid.x) && Math.abs(mid.x) < Math.abs(far.x), "cards spread outwards");
});

test("every pose stays above the opacity contrast floor", () => {
  // Below ~0.8 the card's `text-ice` body copy stops clearing 4.5:1 against
  // the night background, so the fan recedes with depth, not with fading.
  for (const offset of [-2, -1, 0, 1, 2]) {
    assert.ok(cardPose(offset).opacity >= 0.8, `offset ${offset}`);
  }
});

test("poses mirror around the centre", () => {
  for (const distance of [1, 2]) {
    const left = cardPose(-distance);
    const right = cardPose(distance);
    assert.equal(left.x, -right.x);
    assert.equal(left.rotateY, -right.rotateY);
    assert.equal(left.z, right.z);
    assert.equal(left.opacity, right.opacity);
  }
});

test("a card on the left turns its face towards the middle", () => {
  // Positive rotateY swings an element's face rightwards, so the card in the
  // left gutter needs a positive angle to look back at the centre.
  assert.ok(cardPose(-1).rotateY > 0);
  assert.ok(cardPose(1).rotateY < 0);
});

test("cards beyond MAX_DEPTH reuse the deepest pose", () => {
  const far = cardPose(MAX_DEPTH);
  const further = cardPose(MAX_DEPTH + 3);
  assert.deepEqual(further, far);
});

test("stepBy wraps in both directions", () => {
  assert.equal(stepBy(0, 1, COUNT), 1);
  assert.equal(stepBy(COUNT - 1, 1, COUNT), 0);
  assert.equal(stepBy(0, -1, COUNT), COUNT - 1);
  assert.equal(stepBy(2, -3, COUNT), 4);
});

test("cardCounter fills the 1-based position and the total", () => {
  assert.equal(cardCounter("Skill {i} of {n}", 0, 5), "Skill 1 of 5");
  assert.equal(cardCounter("{i}/{n}", 4, 5), "5/5");
  assert.equal(cardCounter("no placeholders", 1, 5), "no placeholders");
});
