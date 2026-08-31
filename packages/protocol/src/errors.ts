/**
 * Stable, machine-readable failure codes carried on every failing ack
 * (`Ack<T>`) and HTTP envelope (`ApiEnvelope<T>`) the server produces.
 *
 * The contract, in one line: `error` stays an English diagnostic meant for
 * developers/logs and is NOT a stable API - `code` is the stable one, and
 * it's what a client keys its localized message off. Never string-match
 * `error` in a client; always branch on `code`.
 *
 * The union is deliberately the engine's own codes PLUS the server-only
 * ones, so a failure that originates in `@thebingofi/engine` (out of turn,
 * duplicate call, illegal board, ...) reaches the wire with exactly the code
 * the engine threw - see apps/server/src/errors.ts's `serverError` and
 * realtime/server.ts's `safeHandler`, which is the single place an
 * `EngineError` becomes `{ ok: false, error, code }`.
 *
 * Every member below has at least one real throw/reject site in
 * apps/server. Anything unexpected (a bug, a dropped DB connection, a
 * library throwing) never gets a specific member - it collapses to
 * `INTERNAL` with a generic message, so internals can't leak to a client.
 */

import type { EngineErrorCode } from "@thebingofi/engine";

/** Stable machine-readable failure codes. `error` stays an English diagnostic; clients localize from `code`. */
export type ErrorCode =
  | EngineErrorCode
  // -- room lifecycle -------------------------------------------------
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "ROOM_ALREADY_STARTED"
  | "ROOM_MODE_UNAVAILABLE"
  | "NOT_IN_ROOM"
  | "NOT_HOST"
  | "NOT_ENOUGH_PLAYERS"
  | "WRONG_PHASE"
  // -- payload / form validation --------------------------------------
  | "INVALID_NICKNAME"
  | "INVALID_ROOM_CODE"
  | "INVALID_BOT_LEVEL"
  | "INVALID_PAYLOAD"
  // -- wallet link ----------------------------------------------------
  | "WALLET_NOT_LINKED"
  | "WALLET_NONCE_MISSING"
  | "WALLET_NONCE_EXPIRED"
  | "WALLET_SIGNATURE_INVALID"
  | "WALLET_ALREADY_LINKED"
  // -- loadout (on-chain verification outcomes) -----------------------
  | "LOADOUT_INVALID"
  | "LOADOUT_NOT_OWNED"
  // -- plaza chat -----------------------------------------------------
  | "RATE_LIMITED"
  | "MESSAGE_EMPTY"
  | "MESSAGE_TOO_LONG"
  | "INVALID_ATTACHMENT"
  | "REPLY_TARGET_NOT_FOUND"
  | "REPLY_DEPTH_EXCEEDED"
  // -- infrastructure -------------------------------------------------
  | "CHAIN_UNAVAILABLE";
