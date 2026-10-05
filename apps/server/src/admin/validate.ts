/**
 * Boundary validation for the back office (./handler.ts): every body field,
 * path segment and query value is checked here before it reaches SQL.
 * Pure functions, no I/O.
 */
import type { AdminFlagStatus, AdminRole, ErrorCode } from "@thebingofi/protocol";

/** A client-facing failure: status + stable code + English diagnostic. */
export class AdminHttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, message: string, code: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function invalid(message: string): AdminHttpError {
  return new AdminHttpError(400, message, "INVALID_PAYLOAD");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET_RE = /^0x[0-9a-fA-F]{40}$/;
const BIGSERIAL_RE = /^[1-9][0-9]{0,17}$/;
const SEASON_ID_RE = /^[A-Za-z0-9_-]{1,16}$/;
const SIGNATURE_RE = /^0x(?:[0-9a-fA-F]{2})+$/;
/** Control and invisible bidi/zero-width characters - the game's nickname rule (api/http.ts). */
const HIDDEN_CHARS_RE = /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;

export const MAX_NICKNAME_LENGTH = 24;
export const MAX_REASON_LENGTH = 200;
export const MAX_SEASON_NAME_LENGTH = 48;
export const MAX_ANNOUNCEMENT_LENGTH = 280;
export const MAX_QUERY_LENGTH = 64;
/** Far above any real award; keeps a typo from overflowing the int column. */
export const MAX_POINTS_ADJUST = 1_000_000;
const MAX_SIWE_MESSAGE_LENGTH = 2048;
const MAX_SIGNATURE_LENGTH = 8192;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function requireObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw invalid("Body must be a JSON object");
  return body as Record<string, unknown>;
}

/** Trimmed, 1..max chars, no control or invisible characters. */
export function requireText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw invalid(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) throw invalid(`${field} must be 1-${max} characters`);
  if (HIDDEN_CHARS_RE.test(trimmed)) throw invalid(`${field} must not contain control or invisible characters`);
  return trimmed;
}

export function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw invalid(`${field} must be a UUID`);
  return value.toLowerCase();
}

/** A 0x-prefixed 20-byte hex address, lowercased (how players.wallet and admins.wallet store it). */
export function requireWallet(value: unknown, field = "wallet"): string {
  if (typeof value !== "string" || !WALLET_RE.test(value)) {
    throw invalid(`${field} must be a 0x-prefixed 20-byte hex address`);
  }
  return value.toLowerCase();
}

/** A bigserial id as text (flags, audit). */
export function requireSerialId(value: string, field: string): string {
  if (!BIGSERIAL_RE.test(value)) throw invalid(`${field} must be a positive integer`);
  return value;
}

/** The game's nickname rule: trim, 1..24 chars, no control/bidi/zero-width characters. */
export function validateNickname(value: unknown): string {
  if (typeof value !== "string") throw new AdminHttpError(400, "nickname must be a string", "INVALID_NICKNAME");
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_NICKNAME_LENGTH) {
    throw new AdminHttpError(400, `nickname must be 1-${MAX_NICKNAME_LENGTH} characters`, "INVALID_NICKNAME");
  }
  if (HIDDEN_CHARS_RE.test(trimmed)) {
    throw new AdminHttpError(400, "nickname must not contain control or invisible characters", "INVALID_NICKNAME");
  }
  return trimmed;
}

export function validateReason(value: unknown): string {
  return requireText(value, "reason", MAX_REASON_LENGTH);
}

export function validatePointsAdjust(body: unknown): { delta: number; reason: string } {
  const record = requireObject(body);
  const delta = record.delta;
  if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_POINTS_ADJUST) {
    throw invalid(`delta must be a non-zero integer within +/-${MAX_POINTS_ADJUST}`);
  }
  return { delta, reason: validateReason(record.reason) };
}

export function validateFlagResolve(body: unknown): Exclude<AdminFlagStatus, "open"> {
  const status = requireObject(body).status;
  if (status !== "dismissed" && status !== "actioned") throw invalid('status must be "dismissed" or "actioned"');
  return status;
}

export function validateFlagStatusFilter(value: string | null): AdminFlagStatus | null {
  if (value === null || value === "") return null;
  if (value !== "open" && value !== "dismissed" && value !== "actioned") {
    throw invalid('status must be "open", "dismissed" or "actioned"');
  }
  return value;
}

export function validateSeasonCreate(body: unknown): { id: string; name: string } {
  const record = requireObject(body);
  if (typeof record.id !== "string" || !SEASON_ID_RE.test(record.id)) {
    throw invalid("id must be 1-16 characters of A-Z, a-z, 0-9, _ or -");
  }
  return { id: record.id, name: requireText(record.name, "name", MAX_SEASON_NAME_LENGTH) };
}

export function requireSeasonId(value: string): string {
  if (!SEASON_ID_RE.test(value)) throw invalid("season id must be 1-16 characters of A-Z, a-z, 0-9, _ or -");
  return value;
}

export function validateAdminAdd(body: unknown): { wallet: string; role: Exclude<AdminRole, "owner"> } {
  const record = requireObject(body);
  const role = record.role;
  if (role !== "admin" && role !== "viewer") throw invalid('role must be "admin" or "viewer"');
  return { wallet: requireWallet(record.wallet), role };
}

export function validateAnnouncement(body: unknown): { textEn: string; textKo: string } {
  const record = requireObject(body);
  return {
    textEn: requireText(record.textEn, "textEn", MAX_ANNOUNCEMENT_LENGTH),
    textKo: requireText(record.textKo, "textKo", MAX_ANNOUNCEMENT_LENGTH),
  };
}

/** Player search: trimmed, at most 64 chars; empty means no filter. */
export function validateQuery(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_QUERY_LENGTH) throw invalid(`q must be at most ${MAX_QUERY_LENGTH} characters`);
  return trimmed;
}

export function validateLogin(body: unknown): { message: string; signature: `0x${string}` } {
  const record = requireObject(body);
  const { message, signature } = record;
  if (typeof message !== "string" || message.length === 0 || message.length > MAX_SIWE_MESSAGE_LENGTH) {
    throw invalid(`message must be a string of 1-${MAX_SIWE_MESSAGE_LENGTH} characters`);
  }
  if (typeof signature !== "string" || signature.length > MAX_SIGNATURE_LENGTH || !SIGNATURE_RE.test(signature)) {
    throw invalid("signature must be 0x-prefixed hex");
  }
  return { message, signature: signature as `0x${string}` };
}

/** Escapes LIKE wildcards so a search for "50%" means the literal text. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// -- cursors ------------------------------------------------------------------

/** Keyset position on (timestamp, uuid): "<epoch microseconds>.<uuid>". */
export interface TimeCursor {
  readonly micros: string;
  readonly id: string;
}

const TIME_CURSOR_RE = /^([0-9]{1,17})\.([0-9a-f-]{36})$/i;

export function encodeTimeCursor(micros: string, id: string): string {
  return `${micros}.${id}`;
}

export function decodeTimeCursor(value: string | null): TimeCursor | null {
  if (value === null || value === "") return null;
  const match = TIME_CURSOR_RE.exec(value);
  if (!match || !UUID_RE.test(match[2]!)) throw invalid("cursor is malformed");
  return { micros: match[1]!, id: match[2]!.toLowerCase() };
}

/** Keyset position on a bigserial id (flags, audit): the last id seen. */
export function decodeSerialCursor(value: string | null): string | null {
  if (value === null || value === "") return null;
  if (!BIGSERIAL_RE.test(value)) throw invalid("cursor is malformed");
  return value;
}
