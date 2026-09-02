import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type ArmedWinSequence,
  COUNT_UP_MS,
  countUpSteps,
  scheduleWinSequence,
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
  // the burst's identity. 0.2, not 0.25 (Task 4 review round 1, M1): the
  // amended plan's own bound is 20%, and the implementation sits at 18.75% (9
  // of 48) - a looser test bound would let a future `PARTICLE_TONES` edit
  // push amber past what the plan allows and still stay green.
  assert.ok(amber / tones.length <= 0.2, "amber must stay a minority of the burst");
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

/*
 * scheduleWinSequence (Task 4 review round 1, I1): the win sequence's timer
 * schedule as a pure function of `armed` alone - MatchResult.tsx's effect now
 * depends on `armedFor` alone and captures `lines`/`calls`/`celebrating` into
 * a ref at arm time, so "a changed stat value after arming cannot restart or
 * re-time the schedule" is provable here with real timers (node:test's mock
 * timers) instead of only argued from a dependency array no test can see.
 */

function armed(overrides: Partial<ArmedWinSequence> = {}): ArmedWinSequence {
  return { celebrating: true, lines: 5, calls: 20, ...overrides };
}

test("scheduleWinSequence: celebrating runs the full cascade, burst, and count-up, then consumes exactly once at the end", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const lit: number[] = [];
  let burstOn = false;
  const shownLines: number[] = [];
  const shownCalls: number[] = [];
  let consumeCalls = 0;

  scheduleWinSequence(armed({ lines: 5, calls: 17 }), {
    setLit: (step) => lit.push(step),
    setBurst: (on) => {
      burstOn = on;
    },
    setShownLines: (value) => shownLines.push(value),
    setShownCalls: (value) => shownCalls.push(value),
    consume: () => {
      consumeCalls += 1;
    },
  });

  t.mock.timers.tick(WIN_SEQUENCE_TOTAL_MS - 1);
  assert.equal(consumeCalls, 0, "consume must not fire before the sequence ends");

  t.mock.timers.tick(1);
  assert.deepEqual(lit, [1, 2, 3, 4, 5]);
  assert.equal(burstOn, true);
  assert.equal(shownLines.at(-1), 5);
  assert.equal(shownCalls.at(-1), 17);
  assert.equal(consumeCalls, 1, "consume fires exactly once");
});

test("scheduleWinSequence: not celebrating (a defeat, reduced motion, a reconnect) touches nothing but consume, immediately", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let litCalls = 0;
  let burstCalls = 0;
  let consumeCalls = 0;

  scheduleWinSequence(armed({ celebrating: false, lines: 2, calls: 9 }), {
    setLit: () => {
      litCalls += 1;
    },
    setBurst: () => {
      burstCalls += 1;
    },
    setShownLines: () => {
      throw new Error("must not run the count-up when not celebrating");
    },
    setShownCalls: () => {
      throw new Error("must not run the count-up when not celebrating");
    },
    consume: () => {
      consumeCalls += 1;
    },
  });

  t.mock.timers.tick(0);
  assert.equal(litCalls, 0);
  assert.equal(burstCalls, 0);
  assert.equal(consumeCalls, 1);
});

test("scheduleWinSequence: the returned cleanup clears every timer - nothing fires after it runs", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let fired = false;
  const cleanup = scheduleWinSequence(armed({ lines: 5, calls: 5 }), {
    setLit: () => {
      fired = true;
    },
    setBurst: () => {
      fired = true;
    },
    setShownLines: () => {
      fired = true;
    },
    setShownCalls: () => {
      fired = true;
    },
    consume: () => {
      fired = true;
    },
  });

  cleanup();
  t.mock.timers.tick(WIN_SEQUENCE_TOTAL_MS + 1000);
  assert.equal(fired, false, "a cleaned-up schedule must never touch a setter, including consume");
});

test("scheduleWinSequence reads `armed` once, at call time - mutating the same object afterward cannot reach an in-flight schedule (I1)", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // A plain mutable object, not the readonly ArmedWinSequence type - this
  // simulates exactly what I1 flagged: a live value changing WHILE the
  // sequence is mid-flight. MatchResult.tsx never mutates its captured ref
  // this way, but the fix's whole point is that scheduleWinSequence would not
  // notice even if something did - the values are destructured once, at call
  // time, into the closures below.
  const mutable = { celebrating: true, lines: 5, calls: 20 };
  const shownLines: number[] = [];
  const shownCalls: number[] = [];

  scheduleWinSequence(mutable, {
    setLit: () => {},
    setBurst: () => {},
    setShownLines: (value) => shownLines.push(value),
    setShownCalls: (value) => shownCalls.push(value),
    consume: () => {},
  });

  mutable.lines = 999;
  mutable.calls = 999;

  t.mock.timers.tick(WIN_SEQUENCE_TOTAL_MS);

  assert.equal(shownLines.at(-1), 5, "the count-up must settle on the value armed with, not a later mutation");
  assert.equal(shownCalls.at(-1), 20, "same for calls");
  assert.ok(!shownLines.includes(999) && !shownCalls.includes(999), "the mutated value must never be shown");
});
