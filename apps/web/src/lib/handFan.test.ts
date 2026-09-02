import assert from "node:assert/strict";
import { test } from "node:test";

import { handCardTransform, HAND_FAN_MAX_DEGREES, HAND_FAN_MAX_DROP_PX } from "./handFan.ts";

test("handCardTransform: a single card is never tilted", () => {
  assert.deepEqual(handCardTransform(0, 1), { rotation: 0, drop: 0 });
  assert.deepEqual(handCardTransform(0, 0), { rotation: 0, drop: 0 });
});

test("handCardTransform: a two-card hand leans out symmetrically", () => {
  // The real case: CLAUDE.md caps a loadout at 2 skills.
  assert.deepEqual(handCardTransform(0, 2), { rotation: -HAND_FAN_MAX_DEGREES, drop: HAND_FAN_MAX_DROP_PX });
  assert.deepEqual(handCardTransform(1, 2), { rotation: HAND_FAN_MAX_DEGREES, drop: HAND_FAN_MAX_DROP_PX });
});

test("handCardTransform: the middle card of an odd hand sits flat and highest", () => {
  const middle = handCardTransform(1, 3);
  assert.deepEqual(middle, { rotation: 0, drop: 0 });
  assert.equal(handCardTransform(0, 3).rotation, -HAND_FAN_MAX_DEGREES);
  assert.equal(handCardTransform(2, 3).rotation, HAND_FAN_MAX_DEGREES);
  // The arc dips at the edges rather than sloping one way.
  assert.ok(handCardTransform(0, 3).drop > middle.drop);
  assert.equal(handCardTransform(0, 3).drop, handCardTransform(2, 3).drop);
});

test("handCardTransform: rotation increases monotonically across the hand", () => {
  const rotations = [0, 1, 2, 3, 4].map((index) => handCardTransform(index, 5).rotation);
  for (let i = 1; i < rotations.length; i++) {
    assert.ok(rotations[i]! > rotations[i - 1]!, `card ${i} must lean further right than card ${i - 1}`);
  }
  assert.equal(rotations[0], -HAND_FAN_MAX_DEGREES);
  assert.equal(rotations.at(-1), HAND_FAN_MAX_DEGREES);
});

test("handCardTransform: an out-of-range index stays inside the arc", () => {
  assert.deepEqual(handCardTransform(9, 2), { rotation: HAND_FAN_MAX_DEGREES, drop: HAND_FAN_MAX_DROP_PX });
  assert.deepEqual(handCardTransform(-3, 2), { rotation: -HAND_FAN_MAX_DEGREES, drop: HAND_FAN_MAX_DROP_PX });
});

test("handCardTransform: values are rounded to 2 decimals (they end up in a style attribute)", () => {
  for (const { rotation, drop } of [0, 1, 2, 3, 4, 5, 6].map((index) => handCardTransform(index, 7))) {
    assert.equal(rotation, Math.round(rotation * 100) / 100);
    assert.equal(drop, Math.round(drop * 100) / 100);
  }
});
