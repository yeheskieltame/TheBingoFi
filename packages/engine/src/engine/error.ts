/**
 * Engine-wide error type. Every throw in this package's action functions
 * (createMatch, callNumber, useSkill, respondToSkill, playChallenge,
 * pickCall, ...) uses this instead of a plain Error, so callers - notably
 * apps/server's realtime layer - can branch on a stable machine-readable
 * `code` instead of pattern-matching the human-readable `message`.
 *
 * `code` is declared as `string`, not `EngineErrorCode`, on the class
 * itself: apps/server later defines its own wider `ErrorCode` union (this
 * package's codes plus server-only ones) and reuses this exact class via
 * its own `serverError(code: ErrorCode, message)` factory, so the class
 * can't be tied to the engine-only union. The engine's own call sites all
 * go through `engineError` below, which narrows `code` to
 * `EngineErrorCode` at the point of construction - so within this package
 * you still get full autocomplete/type-checking on the code.
 *
 * `erasableSyntaxOnly` is on for this package, which forbids TypeScript
 * parameter properties (`constructor(readonly code: string)`) - hence the
 * explicit field declaration + assignment in the constructor body.
 */
export class EngineError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

/**
 * Every error code the engine itself throws. `MATCH_NOT_STARTED` has no
 * throw site yet in this package - it's reserved for apps/server (a match
 * that hasn't started can't be acted on, but that check currently lives
 * server-side) and kept here so the union is shared unchanged when the
 * server extends it.
 */
export type EngineErrorCode =
  | "INVALID_BOARD"
  | "INVALID_PLAYER_COUNT"
  | "UNKNOWN_PLAYER"
  | "NOT_YOUR_TURN"
  | "INVALID_NUMBER"
  | "NUMBER_ALREADY_CALLED"
  | "MATCH_FINISHED"
  | "MATCH_NOT_STARTED"
  | "SKILL_PENDING"
  | "SKILL_NOT_AVAILABLE"
  | "SKILL_ALREADY_USED_THIS_TURN"
  | "SKILL_INVALID_TARGET"
  | "NOT_AWAITING_RESPONSE"
  | "INTERNAL";

/** Constructs an EngineError, narrowing `code` to EngineErrorCode at the call site. */
export function engineError(code: EngineErrorCode, message: string): EngineError {
  return new EngineError(code, message);
}
