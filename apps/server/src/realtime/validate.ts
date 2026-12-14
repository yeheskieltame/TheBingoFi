import { getAddress, type Address, type Hex } from "viem";

import type { WalletPurpose } from "@thebingofi/protocol";
import { MAX_BOT_LEVEL, MIN_BOT_LEVEL } from "@thebingofi/engine/bot";
import { MIN_PLAYERS, type SkillArgs } from "@thebingofi/engine";
import { serverError } from "../errors.ts";
import { MAX_LOADOUT_SIZE, MAX_PLAYERS, type RoomMode } from "./rooms.ts";

const MAX_ROOM_CODE_LENGTH = 12;
/** A SIWE message is ~500 chars; anything far past that is not one we issued. */
const MAX_SIGNED_MESSAGE_LENGTH = 2048;

// -- boundary validation --------------------------------------------------
// Deliberately minimal: shape/type checks only, so a bad payload never
// throws an uncaught TypeError. Semantic validation (board legality, turn
// order, duplicate calls, ...) stays in the engine/rooms.ts, which already
// does it and returns clear error messages. Nicknames are the exception:
// social/nickname.ts's validateNickname is the one display-name rule.

export function validateRoomCode(value: unknown): string {
  if (typeof value !== "string") throw serverError("INVALID_ROOM_CODE", "code must be a string");
  const trimmed = value.trim().toUpperCase();
  if (trimmed.length === 0 || trimmed.length > MAX_ROOM_CODE_LENGTH) {
    throw serverError("INVALID_ROOM_CODE", "code is not a valid room code");
  }
  return trimmed;
}

export function validateNumbersArray(value: unknown): number[] {
  if (!Array.isArray(value)) throw serverError("INVALID_PAYLOAD", "numbers must be an array");
  const numbers: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number") throw serverError("INVALID_PAYLOAD", "numbers must contain only numbers");
    numbers.push(entry);
  }
  return numbers;
}

export function validateCalledNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw serverError("INVALID_PAYLOAD", "number must be a finite number");
  }
  return value;
}

export function validateRoomMode(value: unknown): RoomMode {
  if (value === undefined) return "casual";
  if (value === "casual" || value === "standard") return value;
  throw serverError("INVALID_PAYLOAD", 'mode must be "casual" or "standard"');
}

/** room:create's optional maxPlayers - undefined means "use rooms.ts's default (5)", anything else must be 2-5 (rooms.ts re-validates too, but a boundary check here gives a clearer error message than letting the shape through). */
export function validateOptionalMaxPlayers(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_PLAYERS || value > MAX_PLAYERS) {
    throw serverError("INVALID_PAYLOAD", `maxPlayers must be an integer between ${MIN_PLAYERS} and ${MAX_PLAYERS}`);
  }
  return value;
}

export function validateIsPublicFlag(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw serverError("INVALID_PAYLOAD", "isPublic must be a boolean");
  return value;
}

/** room:quick's target size - required (unlike room:create's optional maxPlayers), 2-5. */
export function validateRoomSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_PLAYERS || value > MAX_PLAYERS) {
    throw serverError("INVALID_PAYLOAD", `size must be an integer between ${MIN_PLAYERS} and ${MAX_PLAYERS}`);
  }
  return value;
}

export function validateBotLevel(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_BOT_LEVEL || value > MAX_BOT_LEVEL) {
    throw serverError("INVALID_BOT_LEVEL", `level must be an integer between ${MIN_BOT_LEVEL} and ${MAX_BOT_LEVEL}`);
  }
  return value;
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HEX_RE = /^0x[0-9a-fA-F]+$/;

/** Returns the EIP-55 checksummed form - the one an EIP-4361 message must carry. */
export function validateWalletAddress(value: unknown): Address {
  if (typeof value !== "string" || !ADDRESS_RE.test(value)) {
    throw serverError("INVALID_PAYLOAD", "address must be a 0x-prefixed 20-byte hex address");
  }
  return getAddress(value);
}

export function validateWalletPurpose(value: unknown): WalletPurpose {
  if (value === "link" || value === "login") return value;
  throw serverError("INVALID_PAYLOAD", 'purpose must be "link" or "login"');
}

export function validateSignedMessage(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_SIGNED_MESSAGE_LENGTH) {
    throw serverError("INVALID_PAYLOAD", "message must be the message wallet:nonce returned");
  }
  return value;
}

export function validateSignature(value: unknown): Hex {
  if (typeof value !== "string" || !HEX_RE.test(value)) {
    throw serverError("INVALID_PAYLOAD", "signature must be a 0x-prefixed hex string");
  }
  return value as Hex;
}

/** array of 0..MAX_LOADOUT_SIZE unique positive integers - shape-level only, ownership/active checks happen on-chain. */
export function validateSkillIdsArray(value: unknown): number[] {
  if (!Array.isArray(value)) throw serverError("INVALID_PAYLOAD", "skillIds must be an array");
  if (value.length > MAX_LOADOUT_SIZE) {
    throw serverError("INVALID_PAYLOAD", `skillIds must contain at most ${MAX_LOADOUT_SIZE} entries`);
  }
  const seen = new Set<number>();
  const skillIds: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 1) {
      throw serverError("INVALID_PAYLOAD", "skillIds must contain only positive integers");
    }
    if (seen.has(entry)) throw serverError("INVALID_PAYLOAD", "skillIds must not contain duplicates");
    seen.add(entry);
    skillIds.push(entry);
  }
  return skillIds;
}

export function validateEffectType(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw serverError("INVALID_PAYLOAD", "effectType must be a non-empty string");
  }
  return value;
}

/** Shape-only: which of cellIndex/a/b are present and are numbers. Range/relevance-to-effectType checks (e.g. "cellIndex 0-24", "CELL_SWAP needs both a and b") are the engine's job - see engine/skills.ts's validateSkillArgs, re-run server-side regardless of what the client sends. */
export function validateSkillArgsPayload(value: unknown): SkillArgs {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null) {
    throw serverError("INVALID_PAYLOAD", "args must be an object");
  }
  const raw = value as Record<string, unknown>;
  const args: { cellIndex?: number; a?: number; b?: number } = {};
  for (const key of ["cellIndex", "a", "b"] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== "number") throw serverError("INVALID_PAYLOAD", `args.${key} must be a number`);
    args[key] = raw[key];
  }
  return args;
}

export function validateNullifyFlag(value: unknown): boolean {
  if (typeof value !== "boolean") throw serverError("INVALID_PAYLOAD", "nullify must be a boolean");
  return value;
}
