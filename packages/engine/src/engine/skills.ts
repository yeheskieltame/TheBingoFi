/**
 * Skill actions: useSkill (apply a skill, opening a Nullify window when
 * opponents can respond) and respondToSkill (an opponent's Nullify
 * decision). Pure, no I/O - see match.ts for why the skill-shaped state
 * itself (SkillInstance, PendingSkill, MatchPlayer/MatchState fields)
 * lives there instead of here.
 *
 * Every skill acts on the number printed on its card (SkillInstance.number,
 * defaulting to DEFAULT_SKILL_NUMBERS) - call it N. effectType strings match
 * the on-chain SkillRegistry's `effectType` identifier:
 *   - WILD_DAUB   {}            - N is marked on your board now.
 *   - DOUBLE_CALL {}            - N is called for everyone, and it's still
 *                                 your turn (you make your normal call too).
 *   - GHOST_CALL  {}            - N is marked on your board only, and nobody
 *                                 can call it any more.
 *   - CELL_SWAP   { cellIndex } - N moves to `cellIndex` on your board (the
 *                                 two numbers swap places).
 *   - NULLIFY     (none)        - reaction only (respondToSkill): cancels the
 *                                 pending skill and marks N on your board.
 *
 * Counterplay: WILD_DAUB, DOUBLE_CALL and GHOST_CALL open a Nullify window
 * (any opponent holding a NULLIFY charge can cancel them). CELL_SWAP
 * resolves immediately, no window.
 *
 * Error convention matches match.ts: these are actions, so they throw
 * Error with a clear message on any invalid request rather than returning
 * a result object.
 */

import { BOARD_SIZE } from "./board.ts";
import { engineError } from "./error.ts";
import { markedCellsFor } from "./lines.ts";
import {
  checkForWinner,
  lockedNumbers,
  type MatchPlayer,
  type MatchState,
  type SkillArgs,
  type SkillInstance,
} from "./match.ts";

export const WILD_DAUB = "WILD_DAUB";
export const DOUBLE_CALL = "DOUBLE_CALL";
export const GHOST_CALL = "GHOST_CALL";
export const CELL_SWAP = "CELL_SWAP";
export const NULLIFY = "NULLIFY";

/** The number on each starter skill's card art - what the effect acts on
 *  when a SkillInstance carries no `number` of its own. */
export const DEFAULT_SKILL_NUMBERS: Readonly<Record<string, number>> = {
  [WILD_DAUB]: 7,
  [DOUBLE_CALL]: 22,
  [CELL_SWAP]: 12,
  [GHOST_CALL]: 13,
  [NULLIFY]: 25,
};

/** The number a skill instance acts on: its own card number, else the starter default. */
export function skillNumber(instance: SkillInstance): number {
  return instance.number ?? DEFAULT_SKILL_NUMBERS[instance.effectType] ?? 0;
}

/** effectTypes usable via useSkill directly (everything except NULLIFY,
 *  which is reaction-only - see respondToSkill). */
const USABLE_EFFECT_TYPES: ReadonlySet<string> = new Set([WILD_DAUB, DOUBLE_CALL, GHOST_CALL, CELL_SWAP]);

/** effectTypes that open a Nullify window when used (the skill
 *  table: CELL_SWAP's counter is "-", it resolves immediately instead). */
const NULLIFIABLE_EFFECT_TYPES: ReadonlySet<string> = new Set([WILD_DAUB, DOUBLE_CALL, GHOST_CALL]);

function findPlayerIndex(state: MatchState, playerId: string): number {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index === -1) {
    throw engineError("UNKNOWN_PLAYER", `Unknown player id: ${playerId}`);
  }
  return index;
}

function loadoutOf(player: MatchPlayer): readonly SkillInstance[] {
  return player.loadout ?? [];
}

/**
 * Replaces one loadout entry's chargesLeft (by array index) on one player
 * (by player index), returning a new players array. Used both to consume
 * the caster's own charge (useSkill) and a responder's NULLIFY charge
 * (respondToSkill) - in both cases exactly one instance's chargesLeft
 * drops by 1, nothing else about the player changes.
 */
function consumeCharge(state: MatchState, playerIndex: number, instanceIndex: number): readonly MatchPlayer[] {
  return state.players.map((player, i) => {
    if (i !== playerIndex) return player;
    const updatedLoadout = loadoutOf(player).map((instance, j) =>
      j === instanceIndex ? { ...instance, chargesLeft: instance.chargesLeft - 1 } : instance,
    );
    return { ...player, loadout: updatedLoadout };
  });
}

/** Whether `n` is already marked on `player`'s board (called, ghost, or a daubed cell). */
function isMarked(state: MatchState, player: MatchPlayer, n: number): boolean {
  const index = player.board.indexOf(n);
  const marked = markedCellsFor(
    player.board,
    new Set(state.calledNumbers),
    new Set(player.ghostNumbers ?? []),
    player.daubedCells ?? [],
  );
  return index !== -1 && marked[index]!;
}

/**
 * Whether `effectType` with card number `n` does anything for the player
 * at `callerIndex` right now - throws SKILL_INVALID_TARGET if not, so a
 * charge is never spent on nothing. canUseSkill exposes the same check so
 * the UI and bots can grey a card out ahead of time.
 */
function validateSkill(state: MatchState, callerIndex: number, effectType: string, n: number, args: SkillArgs): void {
  const player = state.players[callerIndex]!;
  const invalid = (message: string) => engineError("SKILL_INVALID_TARGET", message);

  if (effectType === WILD_DAUB && isMarked(state, player, n)) {
    throw invalid(`${n} is already marked, Wild Daub has nothing to mark`);
  }
  if (effectType === GHOST_CALL || effectType === DOUBLE_CALL) {
    if (state.calledNumbers.includes(n) || lockedNumbers(state).includes(n)) {
      throw invalid(`${n} has already been called`);
    }
  }
  if (effectType === CELL_SWAP) {
    const { cellIndex } = args;
    if (cellIndex === undefined || !Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex > BOARD_SIZE - 1) {
      throw invalid(`CELL_SWAP requires cellIndex between 0 and ${BOARD_SIZE - 1}, got ${cellIndex}`);
    }
    if (player.board[cellIndex] === n) {
      throw invalid(`${n} is already at cell ${cellIndex}`);
    }
  }
}

/** True when `playerId` could cast `effectType` (card number `n`) now - same rules as useSkill's target check. CELL_SWAP only needs a board, so it's always true. */
export function canUseSkill(state: MatchState, playerId: string, effectType: string, n: number): boolean {
  try {
    validateSkill(
      state,
      findPlayerIndex(state, playerId),
      effectType,
      n,
      effectType === CELL_SWAP ? { cellIndex: -1 } : {},
    );
    return true;
  } catch {
    return effectType === CELL_SWAP;
  }
}

/** Marks `n` on `playerIndex`'s board as a daubed cell (no-op if `n` is already marked there). */
function daubNumber(state: MatchState, playerIndex: number, n: number): MatchState {
  const player = state.players[playerIndex]!;
  const index = player.board.indexOf(n);
  if (index === -1 || isMarked(state, player, n)) return state;
  const players = state.players.map((p, i) =>
    i === playerIndex ? { ...p, daubedCells: [...(p.daubedCells ?? []), index] } : p,
  );
  return { ...state, players };
}

/**
 * Applies one skill's effect to `state` (charge already consumed, `args.number`
 * set by useSkill). Every effect can change marking, so all finish through
 * checkForWinner (tie-broken from `playerId`, the actor). None of them ends
 * the turn - the player still makes their normal call.
 */
function resolveSkillEffect(state: MatchState, playerId: string, effectType: string, args: SkillArgs): MatchState {
  const actingIndex = findPlayerIndex(state, playerId);
  const n = args.number!;

  if (effectType === WILD_DAUB) {
    return checkForWinner(daubNumber(state, actingIndex, n), playerId);
  }

  if (effectType === CELL_SWAP) {
    const target = args.cellIndex!;
    const players = state.players.map((player, i) => {
      if (i !== actingIndex) return player;
      const board = player.board.slice();
      const from = board.indexOf(n);
      [board[from], board[target]] = [board[target]!, n];
      return { ...player, board };
    });
    return checkForWinner({ ...state, players }, playerId);
  }

  if (effectType === DOUBLE_CALL) {
    return checkForWinner({ ...state, calledNumbers: [...state.calledNumbers, n] }, playerId);
  }

  // GHOST_CALL
  const players = state.players.map((player, i) =>
    i === actingIndex ? { ...player, ghostNumbers: [...(player.ghostNumbers ?? []), n] } : player,
  );
  return checkForWinner({ ...state, players }, playerId);
}

/**
 * `playerId` uses `effectType` (one of WILD_DAUB/DOUBLE_CALL/GHOST_CALL/
 * CELL_SWAP - NULLIFY is reaction-only, see respondToSkill) with `input`.
 * Requires, in order: the match is in progress, no skill is already
 * pending, it's `playerId`'s turn, they haven't already used a skill this
 * turn, `effectType` is a real usable skill, they hold an available charge
 * of it, and the card's number gives the effect something to do (see
 * validateSkill). The charge is consumed immediately
 * regardless of what happens next (Nullify never refunds it).
 *
 * If the effect is nullifiable (WILD_DAUB/DOUBLE_CALL/GHOST_CALL) and at
 * least one opponent holds an available NULLIFY charge, this returns a
 * state with `pendingSkill` set (awaiting = those opponents' ids) and the
 * effect NOT yet applied - see respondToSkill. Otherwise (no such
 * opponents, or CELL_SWAP which never opens a window) the effect resolves
 * immediately.
 */
export function useSkill(state: MatchState, playerId: string, effectType: string, input: SkillArgs): MatchState {
  if (state.status === "finished") {
    throw engineError("MATCH_FINISHED", "Match has already finished, no skills can be used");
  }
  if (state.pendingSkill) {
    throw engineError("SKILL_PENDING", "A skill is already pending a Nullify decision");
  }

  const callerIndex = findPlayerIndex(state, playerId);
  if (callerIndex !== state.currentTurnIndex) {
    const expectedId = state.players[state.currentTurnIndex]!.id;
    throw engineError("NOT_YOUR_TURN", `It is not ${playerId}'s turn, expected ${expectedId}`);
  }
  if (state.skillUsedThisTurn) {
    throw engineError("SKILL_ALREADY_USED_THIS_TURN", `${playerId} has already used a skill this turn`);
  }

  if (effectType === NULLIFY) {
    throw engineError(
      "SKILL_NOT_AVAILABLE",
      "NULLIFY cannot be used via useSkill directly, it can only respond to a pending skill",
    );
  }
  if (!USABLE_EFFECT_TYPES.has(effectType)) {
    throw engineError("SKILL_NOT_AVAILABLE", `Unknown skill effectType: ${effectType}`);
  }

  const player = state.players[callerIndex]!;
  const instanceIndex = loadoutOf(player).findIndex(
    (instance) => instance.effectType === effectType && instance.chargesLeft > 0,
  );
  if (instanceIndex === -1) {
    throw engineError("SKILL_NOT_AVAILABLE", `${playerId} has no available charge for ${effectType}`);
  }

  const number = skillNumber(loadoutOf(player)[instanceIndex]!);
  validateSkill(state, callerIndex, effectType, number, input);
  const args: SkillArgs = { cellIndex: input.cellIndex, number };

  const players = consumeCharge(state, callerIndex, instanceIndex);
  const next: MatchState = { ...state, players, skillUsedThisTurn: true };

  if (effectType === CELL_SWAP) {
    return resolveSkillEffect(next, playerId, effectType, args);
  }

  const awaiting = NULLIFIABLE_EFFECT_TYPES.has(effectType)
    ? players
        .filter((p) => p.id !== playerId && !p.forfeited)
        .filter((p) => loadoutOf(p).some((instance) => instance.effectType === NULLIFY && instance.chargesLeft > 0))
        .map((p) => p.id)
    : [];

  if (awaiting.length === 0) {
    return resolveSkillEffect(next, playerId, effectType, args);
  }

  return { ...next, pendingSkill: { playerId, effectType, args, awaiting } };
}

/**
 * `playerId` (must be in `state.pendingSkill.awaiting`) answers the open
 * Nullify window. `useNullify = true`: consumes `playerId`'s own NULLIFY
 * charge, cancels the pending skill outright and marks the Nullify card's
 * own number on `playerId`'s board - the original caster's charge stays
 * spent (Nullify doesn't refund it), and the effect never
 * applies. `useNullify = false`: `playerId` drops out of `awaiting`; once
 * `awaiting` is empty (everyone remaining has passed), the skill resolves.
 */
export function respondToSkill(state: MatchState, playerId: string, useNullify: boolean): MatchState {
  const pending = state.pendingSkill;
  if (!pending) {
    throw engineError("NOT_AWAITING_RESPONSE", "No skill is pending a Nullify decision");
  }
  if (!pending.awaiting.includes(playerId)) {
    throw engineError("NOT_AWAITING_RESPONSE", `${playerId} is not awaiting a Nullify decision for the pending skill`);
  }

  if (useNullify) {
    const responderIndex = findPlayerIndex(state, playerId);
    const nullifyIndex = loadoutOf(state.players[responderIndex]!).findIndex(
      (instance) => instance.effectType === NULLIFY && instance.chargesLeft > 0,
    );
    if (nullifyIndex === -1) {
      throw engineError("SKILL_NOT_AVAILABLE", `${playerId} has no available NULLIFY charge`);
    }
    const players = consumeCharge(state, responderIndex, nullifyIndex);
    const n = skillNumber(loadoutOf(state.players[responderIndex]!)[nullifyIndex]!);
    const cancelled = daubNumber({ ...state, players, pendingSkill: undefined }, responderIndex, n);
    return checkForWinner(cancelled, playerId);
  }

  const remainingAwaiting = pending.awaiting.filter((id) => id !== playerId);
  if (remainingAwaiting.length === 0) {
    const resolved = resolveSkillEffect(state, pending.playerId, pending.effectType, pending.args);
    return { ...resolved, pendingSkill: undefined };
  }

  return { ...state, pendingSkill: { ...pending, awaiting: remainingAwaiting } };
}
