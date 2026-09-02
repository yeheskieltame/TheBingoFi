import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COUNT_UP_MS,
  countUpSteps,
  WIN_BURST_FALLBACK_MS,
  WIN_LETTER_COUNT,
  WIN_LETTER_STAGGER_MS,
  WIN_PARTICLE_COUNT,
  WIN_PARTICLE_END_MS,
  WIN_PARTICLE_LIMIT,
  WIN_SEQUENCE_BUDGET_MS,
  WIN_SEQUENCE_TOTAL_MS,
  winParticles,
} from "./winSequence.ts";

test("countUpSteps ends on the exact target, at the exact duration", () => {
  const steps = countUpSteps(0, 37, 800);
  const last = steps.at(-1)!;
  assert.equal(last.value, 37);
  assert.equal(last.atMs, 800);
});

test("countUpSteps never overshoots, never goes backwards, and never repeats a value", () => {
  const steps = countUpSteps(0, 37, 800);
  let previous = 0;
  let previousAt = -1;
  for (const step of steps) {
    assert.ok(step.value > previous, `${step.value} must advance past ${previous}`);
    assert.ok(step.value <= 37, `${step.value} must not overshoot the target`);
    assert.ok(step.atMs > previousAt, "ticks must be strictly ordered in time");
    previous = step.value;
    previousAt = step.atMs;
  }
});

test("countUpSteps: an awkward distance still lands exactly (no rounding drift)", () => {
  // 800 / 50 = 16 frames for 7 units: every tick rounds, and the last one is
  // computed from the target rather than accumulated, so it cannot end at 6.
  for (const to of [1, 3, 7, 13, 17, 23, 41, 75]) {
    const steps = countUpSteps(0, to, COUNT_UP_MS);
    assert.equal(steps.at(-1)!.value, to, `count-up to ${to} must settle on ${to}`);
  }
});

test("countUpSteps uses one tick per integer when the distance is smaller than the frame budget", () => {
  // 5 lines over 800ms: 5 ticks 160ms apart, not 16 ticks with repeats.
  const steps = countUpSteps(0, 5, 800);
  assert.deepEqual(
    steps.map((step) => step.value),
    [1, 2, 3, 4, 5],
  );
});

test("countUpSteps caps the tick rate at one per frame for a long distance", () => {
  const steps = countUpSteps(0, 5000, 800, 50);
  assert.equal(steps.length, 16); // floor(800 / 50)
  assert.equal(steps.at(-1)!.value, 5000);
});

test("countUpSteps: nothing to count is a single settled step", () => {
  assert.deepEqual(countUpSteps(9, 9, 800), [{ atMs: 0, value: 9 }]);
  assert.deepEqual(countUpSteps(0, 9, 0), [{ atMs: 0, value: 9 }]);
  assert.deepEqual(countUpSteps(0, 9, 800, 0), [{ atMs: 0, value: 9 }]);
});

test("countUpSteps counts down as exactly as it counts up", () => {
  const steps = countUpSteps(12, 4, 400);
  assert.equal(steps.at(-1)!.value, 4);
  assert.equal(steps.at(-1)!.atMs, 400);
  let previous = 12;
  for (const step of steps) {
    assert.ok(step.value < previous, "a downward count must keep falling");
    assert.ok(step.value >= 4, "a downward count must not undershoot");
    previous = step.value;
  }
});

test("winParticles stays inside the plan's DOM-node budget", () => {
  assert.ok(WIN_PARTICLE_COUNT <= WIN_PARTICLE_LIMIT);
  assert.equal(winParticles().length, WIN_PARTICLE_COUNT);
  // Even asked for more than the cap, the cap wins.
  assert.equal(winParticles(500).length, WIN_PARTICLE_LIMIT);
  assert.equal(winParticles(0).length, 0);
  assert.equal(winParticles(-5).length, 0);
});

test("winParticles is deterministic and evenly fanned (no Math.random, no clustering)", () => {
  assert.deepEqual(winParticles(), winParticles());

  const angles = winParticles().map((particle) => particle.angleDeg);
  assert.equal(new Set(angles).size, angles.length, "no two particles share a direction");
  for (const angle of angles) {
    assert.ok(angle >= 0 && angle < 360, `${angle} must be a real bearing`);
  }
});

test("winParticles mixes the three tones, with amber the minority", () => {
  const tones = winParticles().map((particle) => particle.tone);
  const amber = tones.filter((tone) => tone === "amber").length;
  assert.ok(tones.includes("frost") && tones.includes("glacier") && amber > 0);
  // Amber is the Nullify colour everywhere else - it is an accent here, never
  // the burst's identity.
  assert.ok(amber / tones.length <= 0.25, "amber must stay a minority of the burst");
});

test("the whole win sequence settles inside the plan's 2.5s budget", () => {
  assert.ok(
    WIN_SEQUENCE_TOTAL_MS <= WIN_SEQUENCE_BUDGET_MS,
    `win sequence takes ${WIN_SEQUENCE_TOTAL_MS}ms, budget is ${WIN_SEQUENCE_BUDGET_MS}ms`,
  );
  // The cascade itself is the plan's "5 x 120 ms".
  assert.equal((WIN_LETTER_COUNT - 1) * WIN_LETTER_STAGGER_MS, 480);
  // The burst's fallback timer must outlast the animation it is insuring,
  // or it would retire particles that are still on screen.
  assert.ok(WIN_BURST_FALLBACK_MS > WIN_PARTICLE_END_MS);
});
