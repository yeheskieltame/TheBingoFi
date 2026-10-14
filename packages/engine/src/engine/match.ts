/**
 * Match state machine. Pure, no I/O, no classes - a MatchState is a plain
 * immutable value and every transition returns a brand new MatchState
 * rather than mutating in place.
 *
 * Error convention: createMatch / callNumber are actions (they represent a
 * request to change match state), so they throw Error with a clear message
 * on any invalid request. validateBoard (board.ts) is a pure query used
 * internally to check board shape, and returns a result object instead -
 * see board.ts for why.
 *
 * Skill system: the skill-shaped state (loadout, daubedCells,
 * ghostNumbers, pendingSkill) lives here because
 * it's part of MatchState/MatchPlayer's shape, but the skill *actions*
 * (useSkill, respondToSkill, and per-skill effect resolution) live in
 * skills.ts to keep this file focused on the baseline turn/call/win loop.
 * skills.ts imports the types below and calls checkForWinner (exported)
 * after every skill effect (each one marks or moves a number).
 * Every new field is optional with an implied empty/false default so old
 * callers (createMatch(players), callNumber(state, id, n)) keep compiling
 * and behaving exactly as before.
 */

import { type Board, MAX_NUMBER, MIN_NUMBER, validateBoard } from "./board.ts";
import { engineError } from "./error.ts";
import { countCompletedLinesForPlayer } from "./lines.ts";
import { NULLIFY, skillNumber } from "./skills.ts";

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const LINES_TO_WIN = 5;

export type MatchStatus = "in_progress" | "finished";

/** One charge-limited copy of a skill in a player's loadout. effectType is
 *  the same string identifier the on-chain SkillRegistry uses (e.g.
 *  "WILD_DAUB") - see skills.ts for the concrete set the engine knows. */
export interface SkillInstance {
  readonly effectType: string;
  readonly chargesLeft: number;
  /** The number printed on this skill's card (1-25) - the number its effect
   *  acts on. Defaults to DEFAULT_SKILL_NUMBERS[effectType] (skills.ts). */
  readonly number?: number;
}

/** Arguments for a pending/resolving skill use. Which fields are relevant
 *  depends on effectType - see skills.ts's per-skill validation. */
export interface SkillArgs {
  /** CELL_SWAP: board index (0-24) the card's number moves to. */
  readonly cellIndex?: number;
  /** The card's number - always set by useSkill from the caster's own
   *  SkillInstance, never trusted from the client. */
  readonly number?: number;
}

/**
 * A skill use awaiting a Nullify window: `playerId` used `effectType` with
 * `args`, charge already consumed, and every opponent in `awaiting` (ids)
 * still needs to decide whether to Nullify it (see skills.ts's
 * respondToSkill). Once `awaiting` is empty the effect resolves.
 */
export interface PendingSkill {
  readonly playerId: string;
  readonly effectType: string;
  readonly args: SkillArgs;
  readonly awaiting: readonly string[];
}

/** A player entering a match: identity + their drafted board, plus
 *  optional skill state (all default to "none" - see createMatch). */
export interface MatchPlayer {
  readonly id: string;
  readonly board: Board;
  /** This player's skill loadout for the match (max 2 per CLAUDE.md,
   *  enforced upstream at matchmaking - not re-checked here). Defaults to
   *  [] (casual / no skills). */
  readonly loadout?: readonly SkillInstance[];
  /** Board indices (0-24) marked via Wild Daub, independent of the number
   *  printed there. Defaults to []. */
  readonly daubedCells?: readonly number[];
  /** Numbers taken via Ghost Call - counted for this player's lines only,
   *  never added to calledNumbers, and nobody can call them afterwards
   *  (see lockedNumbers). Defaults to []. */
  readonly ghostNumbers?: readonly number[];
  /** Left or timed out (see forfeit.ts): skipped in turn order, can't win, can't respond to a Nullify window. */
  readonly forfeited?: boolean;
}

export interface MatchState {
  readonly players: readonly MatchPlayer[];
  /** Numbers called so far, in call order. Shared/global - marking a
   *  number affects every player's board equally, there is no per-board
   *  mark list. (Ghost Call numbers are deliberately NOT added here - see
   *  MatchPlayer.ghostNumbers.) */
  readonly calledNumbers: readonly number[];
  /** Index into `players` of whoever calls next. */
  readonly currentTurnIndex: number;
  readonly status: MatchStatus;
  /** Set once status is "finished". */
  readonly winnerId?: string;
  /** Set while a skill use is waiting on opponents' Nullify decisions -
   *  see skills.ts. While set, callNumber and useSkill both reject. */
  readonly pendingSkill?: PendingSkill;
}

export interface CreateMatchOptions {
  /** Starting skill loadout per player id. Players not present in this map
   *  (or when the map itself is omitted) start with an empty loadout, i.e.
   *  casual/no-skills - unchanged behavior from before the skill system. */
  readonly loadouts?: Readonly<Record<string, readonly SkillInstance[]>>;
  /** Index into `players` of who calls first. Defaults to 0; the server randomizes it so the host has no first-move edge. */
  readonly firstTurnIndex?: number;
}

/**
 * Starts a match once draft phase is done: validates player count (2-5)
 * and that every player's board is a valid, fully-drafted 5x5 board.
 * Throws on any violation. `opts.loadouts` seeds each player's skill
 * loadout (see CreateMatchOptions); omitted entirely, every player starts
 * with no skills, identical to calling createMatch(players) before the
 * skill system existed.
 */
export function createMatch(players: readonly MatchPlayer[], opts: CreateMatchOptions = {}): MatchState {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw engineError(
      "INVALID_PLAYER_COUNT",
      `A match requires between ${MIN_PLAYERS} and ${MAX_PLAYERS} players, got ${players.length}`,
    );
  }

  const seenIds = new Set<string>();
  for (const player of players) {
    if (seenIds.has(player.id)) {
      throw engineError("INVALID_PLAYER_COUNT", `Duplicate player id: ${player.id}`);
    }
    seenIds.add(player.id);

    const result = validateBoard(player.board);
    if (!result.valid) {
      throw engineError("INVALID_BOARD", `Invalid board for player ${player.id}: ${result.error}`);
    }
  }

  const matchPlayers: MatchPlayer[] = players.map((player) => ({
    id: player.id,
    board: player.board,
    loadout: opts.loadouts?.[player.id] ?? [],
    daubedCells: [],
    ghostNumbers: [],
  }));

  const firstTurnIndex = opts.firstTurnIndex ?? 0;
  if (!Number.isInteger(firstTurnIndex) || firstTurnIndex < 0 || firstTurnIndex >= players.length) {
    throw engineError("INVALID_PLAYER_COUNT", `firstTurnIndex must be within 0..${players.length - 1}`);
  }

  return {
    players: matchPlayers,
    calledNumbers: [],
    currentTurnIndex: firstTurnIndex,
    status: "in_progress",
  };
}

/** Index of the next non-forfeited player after `fromIndex`, wrapping around. */
export function nextActiveTurnIndex(state: MatchState, fromIndex: number): number {
  const total = state.players.length;
  for (let offset = 1; offset <= total; offset++) {
    const index = (fromIndex + offset) % total;
    if (!state.players[index]!.forfeited) return index;
  }
  return fromIndex;
}

/**
 * Ids of every player who has reached LINES_TO_WIN completed lines given
 * calledSet, ordered by turn order starting from `actingIndex` (the player
 * whose action - a call, or a skill effect - just changed marking). Per
 * game rule: if several players cross the threshold on the same action,
 * the one first in that order - the actor themselves, then whoever is next
 * to act - wins. The first element of the returned array is the winner.
 * Skill-aware: each player's own ghostNumbers/daubedCells count toward
 * their own lines only (see lines.ts's countCompletedLinesForPlayer).
 */
function winners(state: MatchState, calledSet: ReadonlySet<number>, actingIndex: number): readonly string[] {
  const total = state.players.length;
  const result: string[] = [];
  for (let offset = 0; offset < total; offset++) {
    const player = state.players[(actingIndex + offset) % total]!;
    if (player.forfeited) continue;
    const ghostSet = new Set(player.ghostNumbers ?? []);
    const daubedCells = player.daubedCells ?? [];
    if (countCompletedLinesForPlayer(player.board, calledSet, ghostSet, daubedCells) >= LINES_TO_WIN) {
      result.push(player.id);
    }
  }
  return result;
}

/**
 * Recomputes every player's completed-line count against `state.calledNumbers`
 * (each player's own ghostNumbers/daubedCells included) and finishes the
 * match if anyone has reached LINES_TO_WIN, tie-breaking by turn order
 * starting from `actingPlayerId` - the player whose action just changed
 * marking. Returns `state` unchanged (same reference) if nobody has won,
 * or if the match is already finished. Exported for skills.ts: Wild Daub
 * and Cell Swap can complete a line without a callNumber, so they call
 * this after mutating the acting player's daubedCells/board.
 */
export function checkForWinner(state: MatchState, actingPlayerId: string): MatchState {
  if (state.status === "finished") return state;

  const actingIndex = state.players.findIndex((player) => player.id === actingPlayerId);
  if (actingIndex === -1) {
    throw engineError("UNKNOWN_PLAYER", `Unknown player id: ${actingPlayerId}`);
  }

  const calledSet = new Set(state.calledNumbers);
  const matchWinners = winners(state, calledSet, actingIndex);
  if (matchWinners.length > 0) {
    return { ...state, status: "finished", winnerId: matchWinners[0] };
  }
  return state;
}

/**
 * Every player at LINES_TO_WIN+ lines right now (forfeited seats left out), in
 * seat order. More than one at the end of a match means a same-call tie,
 * which turn order broke (see winners).
 */
export function playersWithBingo(state: MatchState): readonly string[] {
  return winners(state, new Set(state.calledNumbers), 0);
}

/** Numbers no one can call any more because a Ghost Call took them (every player's ghostNumbers). Public. */
export function lockedNumbers(state: MatchState): readonly number[] {
  return state.players.flatMap((player) => player.ghostNumbers ?? []);
}

/** How many numbers a match has called: calledNumbers plus Ghost Calls, which take a number out of play too. */
export function callCount(state: MatchState): number {
  return state.calledNumbers.length + lockedNumbers(state).length;
}

/** The numbers `player`'s unplayed cards hold back. NULLIFY holds none: it can only answer a rival's skill, so it may never be played at all. */
function heldCardNumbers(player: MatchPlayer): number[] {
  return (player.loadout ?? []).filter((s) => s.chargesLeft > 0 && s.effectType !== NULLIFY).map(skillNumber);
}

/**
 * Numbers `playerId` may not call because they sit on an opponent's unplayed
 * skill card: a card's number belongs to its holder until the card is played.
 * Reactive cards (NULLIFY) hold nothing back, and a number on one of
 * `playerId`'s own cards is never reserved from them. Empty when honouring
 * that would leave `playerId` nothing to call at all.
 */
export function reservedNumbersFor(state: MatchState, playerId: string): readonly number[] {
  const self = state.players.find((player) => player.id === playerId);
  const own = new Set(self ? heldCardNumbers(self) : []);
  const taken = new Set([...state.calledNumbers, ...lockedNumbers(state)]);
  const reserved = new Set(
    state.players
      .filter((player) => player.id !== playerId && !player.forfeited)
      .flatMap(heldCardNumbers)
      .filter((n) => !taken.has(n) && !own.has(n)),
  );
  for (let n = MIN_NUMBER; n <= MAX_NUMBER; n++) if (!taken.has(n) && !reserved.has(n)) return [...reserved];
  return [];
}

/**
 * Plays one turn: `playerId` calls `calledNumber`. Validates, in order,
 * that the match is still running, that no skill is pending a Nullify
 * decision, that it is `playerId`'s turn, and that `calledNumber` is a
 * fresh integer in [1, 25] (not called yet, not locked by a Ghost Call,
 * not on an opponent's unplayed skill card - see reservedNumbersFor).
 * The number is marked on every board, every player is checked for a win
 * (turn-order tie-break, see `winners`/`checkForWinner`), and the turn
 * advances. Returns a new MatchState; throws on any invalid call.
 */
export function callNumber(state: MatchState, playerId: string, calledNumber: number): MatchState {
  if (state.status === "finished") {
    throw engineError("MATCH_FINISHED", "Match has already finished, no more numbers can be called");
  }
  if (state.pendingSkill) {
    throw engineError(
      "SKILL_PENDING",
      "A skill is pending a Nullify decision, no numbers can be called until it resolves",
    );
  }

  const callerIndex = state.players.findIndex((player) => player.id === playerId);
  if (callerIndex === -1) {
    throw engineError("UNKNOWN_PLAYER", `Unknown player id: ${playerId}`);
  }
  if (callerIndex !== state.currentTurnIndex) {
    const expectedId = state.players[state.currentTurnIndex]!.id;
    throw engineError("NOT_YOUR_TURN", `It is not ${playerId}'s turn, expected ${expectedId}`);
  }

  if (!Number.isInteger(calledNumber) || calledNumber < MIN_NUMBER || calledNumber > MAX_NUMBER) {
    throw engineError(
      "INVALID_NUMBER",
      `Called number must be an integer between ${MIN_NUMBER} and ${MAX_NUMBER}, got ${calledNumber}`,
    );
  }
  if (state.calledNumbers.includes(calledNumber)) {
    throw engineError("NUMBER_ALREADY_CALLED", `Number ${calledNumber} has already been called`);
  }
  if (lockedNumbers(state).includes(calledNumber)) {
    throw engineError("NUMBER_ALREADY_CALLED", `Number ${calledNumber} was taken by a Ghost Call`);
  }
  if (reservedNumbersFor(state, playerId).includes(calledNumber)) {
    throw engineError("NUMBER_RESERVED", `Number ${calledNumber} is on an opponent's skill card`);
  }

  const calledNumbers = [...state.calledNumbers, calledNumber];
  const resolved = checkForWinner({ ...state, calledNumbers }, playerId);
  if (resolved.status === "finished") return resolved;

  return {
    ...resolved,
    currentTurnIndex: nextActiveTurnIndex(resolved, callerIndex),
  };
}
