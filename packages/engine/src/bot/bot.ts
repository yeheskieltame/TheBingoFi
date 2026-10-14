/**
 * VS Bot AI (docs/gameplay.mdx): a pure, deterministic-when-seeded opponent for
 * solo play - 10 difficulty levels, Lv1 near-random up to Lv10 always
 * picking the locally-optimal call. Pure, no I/O - same house style as
 * ../engine (a bot "turn" is just a function from public match state to a
 * number, executed by the realtime layer exactly like a human's match:call).
 *
 * Fairness (docs/gameplay.mdx: "the bot only knows public information - it never
 * sees the player's board"): every function here takes only the bot's OWN
 * board plus calledNumbers (both already public/shared - calledNumbers is
 * MatchState-wide, and the bot's own board is naturally visible to itself the
 * same way a human sees their own board). No function in this module ever
 * takes or reads an opponent's board - that's not a policy check, it's
 * structural: there is no parameter to pass one through.
 */

import { type Board, BOARD_SIZE, MAX_NUMBER, MIN_NUMBER } from "../engine/board.ts";
import { engineError } from "../engine/error.ts";
import { countCompletedLinesForPlayer, LINES } from "../engine/lines.ts";
import type { SkillArgs, SkillInstance } from "../engine/match.ts";
import { CELL_SWAP, DOUBLE_CALL, GHOST_CALL, NULLIFY, skillNumber, WILD_DAUB } from "../engine/skills.ts";

export const MIN_BOT_LEVEL = 1;
export const MAX_BOT_LEVEL = 10;

/**
 * A repeatable stream of pseudo-random floats in [0, 1), injected rather
 * than read from a global - deterministic in tests, `Math.random` in
 * production (see realtime/rooms.ts's createBotRoom /
 * realtime/server.ts's bot-turn scheduling, which pass `Math.random`
 * directly - same shape ../daily/challenge.ts's internal PRNG produces,
 * kept as a plain function type here instead of importing that module's
 * private generator so this stays decoupled from the daily challenge).
 */
export type Rng = () => number;

/**
 * Draft-phase board arrangement for a bot: a uniformly random permutation
 * of 1-25 (Fisher-Yates, same algorithm as ../daily/challenge.ts's
 * callSequence).
 *
 * Deliberately NOT "optimized" in any way: unlike calling (pickCall below),
 * where each turn's candidates and their value depend on what's already
 * been called, board placement happens once, before any number is called
 * and before the bot has any information to react to. Every arrangement is
 * strategically equivalent at draft time - what matters is which numbers
 * end up adjacent on lines, and pickCall's greedy scoring already adapts to
 * whatever arrangement resulted, favoring calls that complete the bot's
 * own near-finished lines regardless of where their numbers happen to sit.
 * So a random arrangement is not a weaker bot, it's simply the neutral
 * choice for a step that has nothing yet to optimize against.
 */
export function arrangeBoard(rng: Rng): Board {
  const board = Array.from({ length: BOARD_SIZE }, (_, i) => i + 1);
  for (let i = board.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [board[i], board[j]] = [board[j]!, board[i]!];
  }
  return board;
}

/**
 * Epsilon-greedy explore probability for a given difficulty level (1-10):
 * Lv1 -> 0.9 (90% random), Lv10 -> 0 (always the greedy pick). Linear in
 * between. Exported mainly so it's directly testable without going through
 * pickCall's rng plumbing.
 */
export function epsilonForLevel(level: number): number {
  return (MAX_BOT_LEVEL - level) / MAX_BOT_LEVEL;
}

/**
 * Greedy value of calling `candidate` next, given the bot's own `board` and
 * what's been called so far (`calledSet`). Sums, over every one of the 12
 * LINES that passes through `candidate`'s cell on `board`: +1000 if calling
 * it would complete that line outright (every other cell on the line is
 * already marked), otherwise +(already-marked cell count on that line)^2 -
 * a quadratic reward for lines that are close to done, so the bot prefers
 * finishing a near-complete line over lightly progressing several others.
 * A cell can sit on 2-4 lines (row + column, plus 1-2 diagonals), so this
 * is a sum, not a single line's score.
 */
function scoreCandidate(board: Board, calledSet: ReadonlySet<number>, candidate: number): number {
  const cellIndex = board.indexOf(candidate);
  let total = 0;
  for (const line of LINES) {
    if (!line.includes(cellIndex)) continue;
    const markedCount = line.reduce((count, index) => count + (calledSet.has(board[index]!) ? 1 : 0), 0);
    total += markedCount === 4 ? 1000 : markedCount ** 2;
  }
  return total;
}

export interface PickCallOptions {
  /** Numbers the bot may not call and that are NOT marked on its board: rivals' Ghost Calls, numbers reserved by rivals' cards. */
  readonly excluded?: readonly number[];
  /** Numbers called only when nothing else is open: the bot's own unplayed card numbers (a plain call wastes the card). */
  readonly avoid?: readonly number[];
}

/**
 * Picks the bot's next call: candidates are every number 1-25 not yet in
 * `calledNumbers` (the bot may call ANY uncalled number, not just ones on
 * its own board - same as a human player), minus `opts.excluded`, and minus
 * `opts.avoid` while anything else is open. Epsilon-greedy over
 * `scoreCandidate` per `epsilonForLevel(level)`:
 *  - draws one `rng()` value; if it's < epsilon, calls `rng()` again to pick
 *    a uniformly random candidate (explore). Lv1 alone draws once more first
 *    and, below LV1_WEAK_SHARE, picks its lowest-scoring candidate instead.
 *  - otherwise (probability 1 - epsilon, and always at Lv10 where epsilon
 *    is exactly 0) picks the candidate with the highest scoreCandidate,
 *    ties broken uniformly at random with one more `rng()` draw.
 *
 * `rng` is injected (see Rng above) so both branches are test-deterministic
 * without touching Math.random. Throws if every number 1-25 has already
 * been called (unreachable in a real match: the engine ends the match once
 * someone completes 5 lines, always well before all 25 are called).
 */
export function pickCall(
  board: Board,
  calledNumbers: readonly number[],
  level: number,
  rng: Rng,
  /** Numbers already marked for the bot alone (its ghost calls, its daubed cells): never called again, scored as marked. */
  ownMarks: readonly number[] = [],
  opts: PickCallOptions = {},
): number {
  const calledSet = new Set([...calledNumbers, ...ownMarks]);
  const excluded = new Set(opts.excluded ?? []);
  const open: number[] = [];
  for (let n = MIN_NUMBER; n <= MAX_NUMBER; n++) {
    if (!calledSet.has(n) && !excluded.has(n)) open.push(n);
  }
  if (open.length === 0) {
    throw engineError("INTERNAL", "pickCall: no uncalled numbers remain");
  }
  const avoid = new Set(opts.avoid ?? []);
  const spare = open.filter((n) => !avoid.has(n));
  const candidates = spare.length > 0 ? spare : open;

  const epsilon = epsilonForLevel(level);
  if (rng() < epsilon) {
    // Lv1 is the onboarding opponent: most of its loose calls go to its own
    // weakest number, so a beginner tapping at random usually wins (~70% in sim).
    if (level <= MIN_BOT_LEVEL && rng() < LV1_WEAK_SHARE) {
      return pickTop(candidates, (n) => -scoreCandidate(board, calledSet, n), rng);
    }
    const index = Math.floor(rng() * candidates.length);
    return candidates[index]!;
  }

  // Ties are broken with rng: a fixed tie-break let a scripted human board exploit Lv10.
  return pickTop(candidates, (n) => scoreCandidate(board, calledSet, n), rng);
}

/** Share of Lv1's explore draws that pick its weakest number instead of a random one. */
const LV1_WEAK_SHARE = 0.6;

/** The candidate with the highest `value`, ties broken with one `rng()` draw. */
function pickTop(candidates: readonly number[], value: (n: number) => number, rng: Rng): number {
  let best: number[] = [];
  let bestValue = -Infinity;
  for (const candidate of candidates) {
    const v = value(candidate);
    if (v > bestValue) {
      best = [candidate];
      bestValue = v;
    } else if (v === bestValue) {
      best.push(candidate);
    }
  }
  return best[Math.floor(rng() * best.length)]!;
}

// -- skills (Standard-mode VS Bot) --------------------------------------
//
// Same fairness rule as above: the bot plans from its OWN board and marks plus
// public facts (calledNumbers, opponents' line counts) - never a rival board.

/** The bot's own view of itself: exactly what a human sees of their own seat. */
export interface BotSelf {
  readonly board: Board;
  readonly loadout: readonly SkillInstance[];
  readonly daubedCells: readonly number[];
  readonly ghostNumbers: readonly number[];
}

export interface BotSkillMove {
  readonly effectType: string;
  readonly args: SkillArgs;
}

/** Starter skills a bot carries: none below Lv4, one at Lv4-7, one plus Nullify at Lv8+. One charge each. */
export function botLoadout(level: number, rng: Rng): SkillInstance[] {
  if (level < 4) return [];
  const active = [WILD_DAUB, DOUBLE_CALL, GHOST_CALL, CELL_SWAP];
  const loadout = [{ effectType: active[Math.floor(rng() * active.length)]!, chargesLeft: 1 }];
  if (level >= 8) loadout.push({ effectType: NULLIFY, chargesLeft: 1 });
  return loadout;
}

function linesOf(self: BotSelf, board: Board, called: ReadonlySet<number>, daubed: readonly number[]): number {
  return countCompletedLinesForPlayer(board, called, new Set(self.ghostNumbers), daubed);
}

/**
 * The skill the bot plays this turn, or null. It plays a skill only when the
 * card's number finishes a line on the spot: Wild Daub / Ghost Call / Double
 * Call when marking that number does it, Cell Swap when moving it to the best
 * cell does. `locked` is the public list of numbers taken by Ghost Calls.
 * Lower levels skip a good moment with the same epsilon pickCall explores with.
 */
export function pickBotSkill(
  self: BotSelf,
  calledNumbers: readonly number[],
  level: number,
  rng: Rng,
  locked: readonly number[] = [],
): BotSkillMove | null {
  const ready = self.loadout.filter((s) => s.chargesLeft > 0 && s.effectType !== NULLIFY);
  if (ready.length === 0 || rng() < epsilonForLevel(level)) return null;

  const called = new Set(calledNumbers);
  const base = linesOf(self, self.board, called, self.daubedCells);
  const taken = (n: number) => called.has(n) || locked.includes(n) || self.ghostNumbers.includes(n);

  for (const instance of ready) {
    const { effectType } = instance;
    const n = skillNumber(instance);
    const at = self.board.indexOf(n);
    if (effectType === CELL_SWAP) {
      let best = -1;
      let bestGain = 0;
      for (let target = 0; target < BOARD_SIZE; target++) {
        if (target === at) continue;
        const board = self.board.slice();
        [board[at], board[target]] = [board[target]!, n];
        const gain = linesOf(self, board, called, self.daubedCells) - base;
        if (gain > bestGain) [best, bestGain] = [target, gain];
      }
      if (best >= 0) return { effectType, args: { cellIndex: best } };
    } else if (!taken(n) && !self.daubedCells.includes(at)) {
      if (linesOf(self, self.board, called, [...self.daubedCells, at]) > base) return { effectType, args: {} };
    }
  }
  return null;
}

/** Whether the bot spends its Nullify on a rival's pending skill: only once that rival is close to winning (3+ public lines). */
export function botShouldNullify(casterLineCount: number, level: number, rng: Rng): boolean {
  return casterLineCount >= 3 && rng() >= epsilonForLevel(level);
}

/** `bot:<uuid>` - see realtime/rooms.ts's createBotRoom. A tiny shared predicate so any layer (views, quest wiring) can recognize a bot player id without importing rooms.ts's Room shape. */
export function isBotPlayerId(playerId: string): boolean {
  return playerId.startsWith("bot:");
}
