/**
 * Forfeit: a player who left, or ran out of reconnect/turn time, is out of the
 * match but keeps their seat (so they still get a "played" loss). Pure, like
 * the rest of the engine.
 */

import { engineError } from "./error.ts";
import { type MatchState, nextActiveTurnIndex } from "./match.ts";
import { respondToSkill } from "./skills.ts";

export function forfeitPlayer(state: MatchState, playerId: string): MatchState {
  if (state.status === "finished") return state;

  const index = state.players.findIndex((player) => player.id === playerId);
  if (index === -1) throw engineError("UNKNOWN_PLAYER", `Unknown player id: ${playerId}`);
  if (state.players[index]!.forfeited) return state;

  let next = state;
  const pending = next.pendingSkill;
  if (pending?.playerId === playerId) {
    // The skill's user is gone: its effect would only ever help them.
    next = { ...next, pendingSkill: undefined };
  } else if (pending?.awaiting.includes(playerId)) {
    // Passing (not nullifying) resolves the skill if they were the last one deciding.
    next = respondToSkill(next, playerId, false);
    if (next.status === "finished") return next;
  }

  next = {
    ...next,
    players: next.players.map((player, i) => (i === index ? { ...player, forfeited: true } : player)),
  };

  const remaining = next.players.filter((player) => !player.forfeited);
  if (remaining.length === 1) {
    return { ...next, status: "finished", winnerId: remaining[0]!.id, pendingSkill: undefined, armed: undefined };
  }

  if (next.currentTurnIndex === index) {
    next = {
      ...next,
      currentTurnIndex: nextActiveTurnIndex(next, index),
      armed: undefined,
      skillUsedThisTurn: false,
    };
  }
  return next;
}
