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
 * apps/server, or is pushed as a `session:notice` (protocol.ts). Anything unexpected (a bug, a dropped DB connection, a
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
  | "ALREADY_IN_ROOM"
  | "NOT_HOST"
  | "NOT_ENOUGH_PLAYERS"
  | "WRONG_PHASE"
  | "RESULT_PENDING"
  /** Pushed (session:notice), not acked: this seat was resumed by another tab or device. */
  | "SEAT_MOVED"
  // -- payload / form validation --------------------------------------
  | "INVALID_NICKNAME"
  | "INVALID_ROOM_CODE"
  | "INVALID_BOT_LEVEL"
  | "INVALID_PAYLOAD"
  // -- http auth ------------------------------------------------------
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "BANNED"
  | "NOT_FOUND"
  | "CREDIT_CLOSED"
  | "DAILY_GUEST_LIMIT"
  // -- wallet link ----------------------------------------------------
  | "WALLET_NOT_LINKED"
  | "WALLET_NONCE_MISSING"
  | "WALLET_NONCE_EXPIRED"
  | "WALLET_SIGNATURE_INVALID"
  | "WALLET_ALREADY_LINKED"
  | "ACCOUNT_ALREADY_LINKED"
  // -- wallet login (sessions) ----------------------------------------
  | "WALLET_NO_ACCOUNT"
  | "WALLET_LOGIN_IN_ROOM"
  /** Pushed (session:notice), not acked: the account signed in with its wallet on another device. */
  | "SIGNED_IN_ELSEWHERE"
  // -- loadout (on-chain verification outcomes) -----------------------
  | "LOADOUT_INVALID"
  | "LOADOUT_NOT_OWNED"
  // -- plaza chat -----------------------------------------------------
  | "RATE_LIMITED"
  | "MESSAGE_EMPTY"
  | "MESSAGE_TOO_LONG"
  | "INVALID_ATTACHMENT"
  | "REPLY_TARGET_NOT_FOUND"
  | "PLAY_FIRST"
  | "CLUB_NAME_TAKEN"
  | "CLUB_TAG_TAKEN"
  | "CLUB_FULL"
  | "ALREADY_IN_CLUB"
  | "NOT_IN_CLUB"
  | "INVALID_CLUB_NAME"
  | "REPLY_DEPTH_EXCEEDED"
  | "REPLY_TARGET_TOO_OLD"
  // -- infrastructure -------------------------------------------------
  | "CHAIN_UNAVAILABLE"
  | "ORIGIN_NOT_ALLOWED"
  // -- test-ETH faucet --------------------------------------------------
  | "FAUCET_UNAVAILABLE"
  | "FAUCET_NOT_READY";

/**
 * The two codes an on-chain loadout verification can fail with, named so the
 * verifier contract itself can carry one (apps/server chain/reader.ts's
 * `LoadoutVerification`, realtime/server.ts's `LoadoutVerifier`). Without
 * it the server had to pattern-match the verifier's English `reason` to
 * decide which code to ack - exactly the thing the doc above forbids a
 * client from doing. The split is the only one a player sees differently:
 * "buy/claim that skill" vs "that loadout is illegal".
 */
export type LoadoutFailureCode = Extract<ErrorCode, "LOADOUT_NOT_OWNED" | "LOADOUT_INVALID">;

/**
 * The `ErrorCode` union spelled out as a runtime array - the ONE runtime
 * value in this otherwise types-only package. It exists so tests (and only
 * tests, so far) can ENUMERATE the union: apps/web's i18n dictionaries owe
 * a player-facing sentence per code, and nothing but an actual array can
 * assert "every member is covered". Production code branches on a single
 * `code`; it never needs this list.
 *
 * Keep it in sync with the union above. The guard below makes that
 * mechanical rather than a matter of discipline:
 *  - `satisfies readonly ErrorCode[]` rejects a typo'd or invented entry;
 *  - `_allCodesListed` rejects a union member that was never added here
 *    (`Exclude` leaves it behind, so the assigned `true` stops type-checking
 *    against `never`).
 */
export const ALL_ERROR_CODES = [
  // -- engine (EngineErrorCode, packages/engine/src/engine/error.ts) --
  "INVALID_BOARD",
  "INVALID_PLAYER_COUNT",
  "UNKNOWN_PLAYER",
  "NOT_YOUR_TURN",
  "INVALID_NUMBER",
  "NUMBER_ALREADY_CALLED",
  "NUMBER_RESERVED",
  "MATCH_FINISHED",
  "MATCH_NOT_STARTED",
  "SKILL_PENDING",
  "SKILL_NOT_AVAILABLE",
  "SKILL_INVALID_TARGET",
  "NOT_AWAITING_RESPONSE",
  "INTERNAL",
  // -- room lifecycle -------------------------------------------------
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "ROOM_ALREADY_STARTED",
  "ROOM_MODE_UNAVAILABLE",
  "NOT_IN_ROOM",
  "ALREADY_IN_ROOM",
  "NOT_HOST",
  "NOT_ENOUGH_PLAYERS",
  "WRONG_PHASE",
  "RESULT_PENDING",
  "SEAT_MOVED",
  // -- payload / form validation --------------------------------------
  "INVALID_NICKNAME",
  "INVALID_ROOM_CODE",
  "INVALID_BOT_LEVEL",
  "INVALID_PAYLOAD",
  // -- http auth ------------------------------------------------------
  "UNAUTHORIZED",
  "FORBIDDEN",
  "BANNED",
  "NOT_FOUND",
  "CREDIT_CLOSED",
  "DAILY_GUEST_LIMIT",
  // -- wallet link ----------------------------------------------------
  "WALLET_NOT_LINKED",
  "WALLET_NONCE_MISSING",
  "WALLET_NONCE_EXPIRED",
  "WALLET_SIGNATURE_INVALID",
  "WALLET_ALREADY_LINKED",
  "ACCOUNT_ALREADY_LINKED",
  // -- wallet login (sessions) ----------------------------------------
  "WALLET_NO_ACCOUNT",
  "WALLET_LOGIN_IN_ROOM",
  "SIGNED_IN_ELSEWHERE",
  // -- loadout (on-chain verification outcomes) -----------------------
  "LOADOUT_INVALID",
  "LOADOUT_NOT_OWNED",
  // -- plaza chat -----------------------------------------------------
  "RATE_LIMITED",
  "MESSAGE_EMPTY",
  "MESSAGE_TOO_LONG",
  "INVALID_ATTACHMENT",
  "REPLY_TARGET_NOT_FOUND",
  "PLAY_FIRST",
  "CLUB_NAME_TAKEN",
  "CLUB_TAG_TAKEN",
  "CLUB_FULL",
  "ALREADY_IN_CLUB",
  "NOT_IN_CLUB",
  "INVALID_CLUB_NAME",
  "REPLY_DEPTH_EXCEEDED",
  "REPLY_TARGET_TOO_OLD",
  // -- infrastructure -------------------------------------------------
  "CHAIN_UNAVAILABLE",
  "ORIGIN_NOT_ALLOWED",
  // -- test-ETH faucet --------------------------------------------------
  "FAUCET_UNAVAILABLE",
  "FAUCET_NOT_READY",
] as const satisfies readonly ErrorCode[];

/** Any union member ALL_ERROR_CODES forgot. Empty (`never`) when the list is complete. */
type MissingErrorCode = Exclude<ErrorCode, (typeof ALL_ERROR_CODES)[number]>;

/**
 * Compile-time exhaustiveness guard - see ALL_ERROR_CODES. Wrapping both
 * sides in a tuple keeps the conditional from distributing over the union,
 * so ONE forgotten member is enough to make the annotation `never` and the
 * `true` below a type error.
 */
const _allCodesListed: [MissingErrorCode] extends [never] ? true : never = true;
