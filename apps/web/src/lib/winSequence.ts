/**
 * The win sequence's timing and geometry, as data.
 *
 * Everything the result card does after a win is scheduled from the constants
 * below, so "the whole sequence settles inside the plan's 2.5s budget" is a
 * property a test can assert (see winSequence.test.ts) rather than a claim
 * about numbers scattered across a component. Pure - no React, no DOM, no
 * timers; components/MatchResult.tsx owns the timers and the markup.
 *
 * The timeline, in ms from the moment the result card mounts:
 *
 *   0     B lights          |  the cascade steps BingoLetters' `count` 0 -> 5,
 *   120   I lights          |  120ms apart, so each letter plays the existing
 *   240   N lights          |  `letter-pop` (0.5s) exactly as it does mid-match
 *   360   G lights          |
 *   480   O lights          -> last pop ends at 980
 *   620   win-burst ring + the particle batch  -> ring ends at 1520
 *   760   the winner's name springs in
 *   900   the stat count-up starts (800ms)     -> ends at 1700
 *   1770  the last particle is gone            = WIN_SEQUENCE_TOTAL_MS
 */

/** B-I-N-G-O. Not derived from BingoLetters (that component owns its own letters); this is the number of cascade steps. */
export const WIN_LETTER_COUNT = 5;

/** Gap between two letters lighting up (the plan's "5 x 120 ms stagger"). */
export const WIN_LETTER_STAGGER_MS = 120;

/** `letter-pop` in app/globals.css - kept here so the cascade's end can be computed rather than guessed. */
export const WIN_LETTER_POP_MS = 500;

/** When the burst fires: just after the last letter has landed, not on top of it. */
export const WIN_BURST_DELAY_MS = 620;

/** `win-burst` in app/globals.css (the plan's 0.9s ring). */
export const WIN_BURST_MS = 900;

/** When the winner's name springs in. */
export const WIN_NAME_DELAY_MS = 760;

/** When the stat count-up starts. */
export const WIN_COUNT_UP_DELAY_MS = 900;

/** How long a count-up runs (the plan's ~800ms). */
export const COUNT_UP_MS = 800;

/**
 * Shortest gap between two count-up ticks. 50ms (20fps) is deliberately
 * coarser than the display: a counter that changes every frame is a blur, and
 * one timer per tick per stat stays a handful of timers instead of hundreds.
 */
export const COUNT_UP_FRAME_MS = 50;

/** One tick of a count-up: "at `atMs` after the count-up started, show `value`". */
export interface CountUpStep {
  readonly atMs: number;
  readonly value: number;
}

/**
 * The ticks that walk `from` to `to` over `ms`, oldest first. The caller
 * renders `from` itself and then applies each step on schedule.
 *
 * Guarantees (all pinned by winSequence.test.ts):
 *  - the LAST step is exactly `{ atMs: ms, value: to }` - the final number is
 *    computed as `from + (to - from)`, never accumulated from rounded
 *    increments, so a count-up can never settle one short of the real value;
 *  - one step per integer at most (a 0 -> 5 count-up is 5 ticks, not 16
 *    repeats of the same digit), and one step per `frameMs` at most;
 *  - monotonic: values never overshoot `to` and never move backwards
 *    (counting DOWN is supported the same way, mirrored);
 *  - a zero-distance or zero-length count-up is a single settled step, so the
 *    caller needs no special case for "nothing to count".
 */
export function countUpSteps(
  from: number,
  to: number,
  ms: number,
  frameMs: number = COUNT_UP_FRAME_MS,
): readonly CountUpStep[] {
  const distance = Math.abs(to - from);
  if (distance === 0 || ms <= 0 || frameMs <= 0) return [{ atMs: 0, value: to }];

  const steps = Math.max(1, Math.min(distance, Math.floor(ms / frameMs)));
  const ticks: CountUpStep[] = [];
  for (let i = 1; i <= steps; i++) {
    ticks.push({ atMs: Math.round((i * ms) / steps), value: from + Math.round((i * (to - from)) / steps) });
  }
  return ticks;
}

/**
 * Which palette a particle is drawn in. Frost and glacier are the app's own
 * night/frost identity; `amber` is a deliberate minority (every 5th particle)
 * for the gold-confetti reading a win wants.
 *
 * Amber is otherwise reserved for the Nullify interrupt (the plan's design
 * system), and this is the one scoped exception: it appears on the RESULT
 * card, a surface where no skill window can exist and nothing is waiting on
 * the player, so it cannot be misread as an interrupt.
 */
export type WinParticleTone = "frost" | "glacier" | "amber";

/** One DOM particle in the burst - the component turns this into inline CSS custom properties. */
export interface WinParticle {
  /** Travel direction, degrees clockwise from "up". */
  readonly angleDeg: number;
  /** How far it travels from the card's centre, in px (the card clips its own overflow). */
  readonly distancePx: number;
  /** Dot diameter in px. */
  readonly sizePx: number;
  /** ms after the burst starts. */
  readonly delayMs: number;
  readonly durationMs: number;
  readonly tone: WinParticleTone;
}

/** The plan's hard cap on particle DOM nodes. */
export const WIN_PARTICLE_LIMIT = 60;

/** How many are actually rendered - comfortably under the cap, and enough to read as a burst. */
export const WIN_PARTICLE_COUNT = 48;

/** The golden angle: successive particles land as far from each other as possible, so a plain index makes an even fan with no random numbers involved. */
const GOLDEN_ANGLE_DEG = 137.508;

const PARTICLE_TONES: readonly WinParticleTone[] = ["frost", "glacier", "frost", "glacier", "amber"];

/**
 * The burst, computed from the index alone: DETERMINISTIC on purpose. A
 * `Math.random()` here would make the same card differ between renders (and
 * between server and client, if this ever rendered during SSR) for no gain -
 * an evenly fanned batch reads better than a random one anyway.
 *
 * Clamped to WIN_PARTICLE_LIMIT so a future caller cannot quietly exceed the
 * plan's DOM-node budget.
 */
export function winParticles(count: number = WIN_PARTICLE_COUNT): readonly WinParticle[] {
  const total = Math.max(0, Math.min(Math.floor(count), WIN_PARTICLE_LIMIT));
  const particles: WinParticle[] = [];
  for (let i = 0; i < total; i++) {
    particles.push({
      angleDeg: Number(((i * GOLDEN_ANGLE_DEG) % 360).toFixed(2)),
      distancePx: 96 + (i % 3) * 58,
      sizePx: 6 + (i % 4) * 2,
      delayMs: (i % 6) * 24,
      durationMs: 760 + (i % 4) * 90,
      tone: PARTICLE_TONES[i % PARTICLE_TONES.length]!,
    });
  }
  return particles;
}

/** When the last particle of the default batch has finished, measured from the burst's start. */
export const WIN_PARTICLE_END_MS = winParticles().reduce(
  (latest, particle) => Math.max(latest, particle.delayMs + particle.durationMs),
  0,
);

/**
 * The fallback deadline for retiring the burst. `animationend` is the fast
 * path, but an animation that never runs (reduced motion sets `display: none`
 * on both keyframes, and a removed element fires no event) or one interrupted
 * mid-flight would otherwise leave the particles in the DOM forever - the
 * same "event AND timer" rule LineSweep already follows.
 */
export const WIN_BURST_FALLBACK_MS = Math.max(WIN_BURST_MS, WIN_PARTICLE_END_MS) + 200;

/** When the whole sequence has settled: the last of the five strands above. */
export const WIN_SEQUENCE_TOTAL_MS = Math.max(
  (WIN_LETTER_COUNT - 1) * WIN_LETTER_STAGGER_MS + WIN_LETTER_POP_MS,
  WIN_BURST_DELAY_MS + WIN_BURST_MS,
  WIN_BURST_DELAY_MS + WIN_PARTICLE_END_MS,
  WIN_COUNT_UP_DELAY_MS + COUNT_UP_MS,
);

/** The plan's budget for the whole win sequence ("<= 2.5 s total, readable throughout"). */
export const WIN_SEQUENCE_BUDGET_MS = 2500;

/**
 * The defeat card's dim: a night wash over the card that lifts as it rises.
 * Short and quiet on purpose - the plan asks for "the winner's board moment
 * stays readable", so this only ever darkens, never covers.
 */
export const LOSE_DIM_MS = 700;

/** How opaque that wash starts. */
export const LOSE_DIM_OPACITY = 0.55;
