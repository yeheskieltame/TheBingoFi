/**
 * The server's own error factory. Every intentional throw in this app - one
 * a client can actually observe as a failing ack or HTTP envelope - goes
 * through `serverError` so it reaches the wire carrying a stable
 * `ErrorCode` alongside its English diagnostic message.
 *
 * Why it reuses the engine's `EngineError` class rather than defining a
 * second one: `realtime/server.ts`'s `safeHandler` needs exactly ONE
 * `instanceof` check to tell "an intentional, client-facing failure" from
 * "something unexpected blew up" - engine-thrown and server-thrown failures
 * alike. `EngineError.code` is typed `string` at the class level precisely
 * so this wider union can reuse it (see packages/engine/src/engine/error.ts);
 * the narrowing back to a real code happens here, at the throw site, and
 * again in `safeHandler` when it puts `code` on the ack.
 *
 * Rule for this app: never `new EngineError(...)` directly - always
 * `serverError(code, message)`, so the code is type-checked against
 * `ErrorCode`.
 */

import { EngineError } from "@thebingofi/engine";
import type { ErrorCode } from "@thebingofi/protocol";

/** Builds a client-facing failure carrying a stable `code` plus an English diagnostic `message`. */
export function serverError(code: ErrorCode, message: string): EngineError {
  return new EngineError(code, message);
}
