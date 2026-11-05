/**
 * Boundary validation for the back office (./handler.ts): every body field,
 * path segment and query value is checked here before it reaches SQL.
 * Pure functions, no I/O.
 */
import { CELL_SWAP, DOUBLE_CALL, GHOST_CALL, NULLIFY, WILD_DAUB } from "@thebingofi/engine";
import type { PointsConfig } from "@thebingofi/engine/points";
import { GAME_EVENT_TYPES, QUEST_WINDOWS, type QuestDef, type QuestFilter } from "@thebingofi/engine/quest";
import type {
  AdminFlagStatus,
  AdminMetricsDays,
  AdminQuestSaveRequest,
  AdminRole,
  AdminSkillMetaSaveRequest,
  ErrorCode,
} from "@thebingofi/protocol";

import { validateClubName, validateClubTag } from "../social/clubStore.ts";
import { checkNickname } from "../social/nickname.ts";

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
/** Control and invisible bidi/zero-width characters, refused in back office text (nicknames: social/nickname.ts). */
const HIDDEN_CHARS_RE = /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;

export const MAX_NICKNAME_LENGTH = 24;
export const MAX_REASON_LENGTH = 200;
export const MAX_SEASON_NAME_LENGTH = 48;
export const MAX_ANNOUNCEMENT_LENGTH = 280;
export const MAX_QUERY_LENGTH = 64;
/** Far above any real award; keeps a typo from overflowing the int column. */
export const MAX_POINTS_ADJUST = 1_000_000;
/** points_balances.balance is a Postgres int. */
export const MAX_POINTS_BALANCE = 2_147_483_647;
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

/** The game's nickname rule (social/nickname.ts) - a moderator may still use reserved names. */
export function validateNickname(value: unknown): string {
  const result = checkNickname(value, true);
  if ("error" in result) throw new AdminHttpError(400, result.error, "INVALID_NICKNAME");
  return result.nickname;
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

/** Player search: trimmed, at most 64 chars; empty means no filter. Invisible characters stay searchable, NUL (which Postgres can't hold) doesn't. */
export function validateQuery(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_QUERY_LENGTH) throw invalid(`q must be at most ${MAX_QUERY_LENGTH} characters`);
  if (trimmed.includes("\u0000")) throw invalid("q must not contain NUL");
  return trimmed;
}

/** POST /admin/clubs/:id/rename: the game's own club name and tag rules. */
export function validateClubRename(body: unknown): { name: string; tag: string } {
  const record = requireObject(body);
  try {
    return { name: validateClubName(record.name), tag: validateClubTag(record.tag) };
  } catch (err) {
    throw new AdminHttpError(400, err instanceof Error ? err.message : "Invalid club name", "INVALID_CLUB_NAME");
  }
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

// -- live ops -------------------------------------------------------------------

const QUEST_ID_RE = /^[a-z0-9_]{3,64}$/;
const COSMETIC_ID_RE = /^[a-z0-9_]{1,64}$/;
export const MAX_QUEST_TITLE_LENGTH = 80;
export const MAX_QUEST_DESCRIPTION_LENGTH = 280;

function requireInt(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${field} must be an integer ${min}-${max}`);
  }
  return value;
}

function requireOneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw invalid(`${field} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function requireLocalized(value: unknown, field: string, max: number): QuestDef["title"] {
  const record = requireObject(value);
  return { en: requireText(record.en, `${field}.en`, max), ko: requireText(record.ko, `${field}.ko`, max) };
}

/** The effect types a skill_used event can carry (the engine's starter skills). */
const EFFECT_TYPES: readonly string[] = [WILD_DAUB, DOUBLE_CALL, GHOST_CALL, CELL_SWAP, NULLIFY];

/** Each filter key only ever matches one event type (engine quest.ts's eventMatchesFilter). */
const FILTER_EVENT_TYPE = {
  effectType: "skill_used",
  anyLineIndexIn: "line_completed",
  minBotLevel: "match_won",
} as const satisfies Record<keyof QuestFilter, QuestDef["eventType"]>;

/** A filter that can never match `eventType` would publish a quest nobody can complete, so it is refused. */
function validateFilter(value: unknown, eventType: QuestDef["eventType"]): QuestFilter | undefined {
  if (value === undefined || value === null) return undefined;
  const record = requireObject(value);
  // An unknown key would be dropped and publish a broader quest than intended.
  const unknown = Object.keys(record).filter((key) => !Object.hasOwn(FILTER_EVENT_TYPE, key));
  if (unknown.length > 0) {
    throw invalid(
      `Unknown quest filter ${unknown.map((key) => `filter.${key}`).join(", ")} - use ${Object.keys(FILTER_EVENT_TYPE).join(", ")}`,
    );
  }
  for (const [key, only] of Object.entries(FILTER_EVENT_TYPE)) {
    if (record[key] !== undefined && eventType !== only) throw invalid(`filter.${key} only applies to ${only} quests`);
  }
  const filter: { effectType?: string; anyLineIndexIn?: number[]; minBotLevel?: number } = {};
  if (record.effectType !== undefined)
    filter.effectType = requireOneOf(record.effectType, "filter.effectType", EFFECT_TYPES);
  if (record.anyLineIndexIn !== undefined) {
    if (!Array.isArray(record.anyLineIndexIn) || record.anyLineIndexIn.length === 0) {
      throw invalid("filter.anyLineIndexIn must be a non-empty array");
    }
    filter.anyLineIndexIn = record.anyLineIndexIn.map((index) => requireInt(index, "filter.anyLineIndexIn[]", 0, 11));
  }
  if (record.minBotLevel !== undefined)
    filter.minBotLevel = requireInt(record.minBotLevel, "filter.minBotLevel", 1, 10);
  return Object.keys(filter).length > 0 ? filter : undefined;
}

export function requireQuestId(value: string): string {
  if (!QUEST_ID_RE.test(value)) throw invalid("quest id must be 3-64 characters of a-z, 0-9 and _");
  return value;
}

export function validateQuestSave(body: unknown): AdminQuestSaveRequest {
  const record = requireObject(body);
  const raw = requireObject(record.quest);
  if (typeof raw.id !== "string" || !QUEST_ID_RE.test(raw.id)) {
    throw invalid("quest.id must be 3-64 characters of a-z, 0-9 and _");
  }
  const reward = requireObject(raw.reward);
  let cosmeticId: string | undefined;
  if (reward.cosmeticId !== undefined && reward.cosmeticId !== null && reward.cosmeticId !== "") {
    if (typeof reward.cosmeticId !== "string" || !COSMETIC_ID_RE.test(reward.cosmeticId)) {
      throw invalid("quest.reward.cosmeticId must be 1-64 characters of a-z, 0-9 and _");
    }
    cosmeticId = reward.cosmeticId;
  }
  const description =
    raw.description === undefined || raw.description === null
      ? undefined
      : requireLocalized(raw.description, "quest.description", MAX_QUEST_DESCRIPTION_LENGTH);
  const eventType = requireOneOf(raw.eventType, "quest.eventType", GAME_EVENT_TYPES);
  const filter = validateFilter(raw.filter, eventType);
  const quest: QuestDef = {
    id: raw.id,
    title: requireLocalized(raw.title, "quest.title", MAX_QUEST_TITLE_LENGTH),
    ...(description ? { description } : {}),
    eventType,
    target: requireInt(raw.target, "quest.target", 1, 1000),
    window: requireOneOf(raw.window, "quest.window", QUEST_WINDOWS),
    reward: {
      xp: requireInt(reward.xp, "quest.reward.xp", 0, 100_000),
      seasonPoints: requireInt(reward.seasonPoints, "quest.reward.seasonPoints", 0, 10_000),
      ...(cosmeticId ? { cosmeticId } : {}),
    },
    ...(filter ? { filter } : {}),
  };
  if (typeof record.active !== "boolean") throw invalid("active must be a boolean");
  return { quest, active: record.active, sort: requireInt(record.sort, "sort", 0, 10_000) };
}

/** Every PointsConfig key, each a bounded integer (winVsBot: exactly 10). */
export function validatePointsConfig(body: unknown): PointsConfig {
  const record = requireObject(body);
  const int = (key: keyof PointsConfig, max: number, min = 0): number => requireInt(record[key], key, min, max);
  if (!Array.isArray(record.winVsBot) || record.winVsBot.length !== 10) {
    throw invalid("winVsBot must list 10 values (bot levels 1-10)");
  }
  return {
    matchPlayed: int("matchPlayed", 1000),
    winVsHuman: int("winVsHuman", 1000),
    winVsBot: record.winVsBot.map((value) => requireInt(value, "winVsBot[]", 0, 1000)),
    botDailyCap: int("botDailyCap", 100_000),
    dailyCap: int("dailyCap", 100_000),
    minCalls: int("minCalls", 25),
    repeatPairLimit: int("repeatPairLimit", 1000),
    dailyChallengeDivisor: int("dailyChallengeDivisor", 10_000, 1),
    dailyChallengeMax: int("dailyChallengeMax", 1000),
    flagBotWins: int("flagBotWins", 100_000, 1),
    flagForfeits: int("flagForfeits", 100_000, 1),
    flagPairMatches: int("flagPairMatches", 100_000, 1),
  };
}

export const MAX_SKILL_NAME_LENGTH = 48;
export const MAX_SKILL_DESCRIPTION_LENGTH = 500;
const IMAGE_URL_RE = /^https:\/\/[^\s"'<>]{1,490}$/;

/** Each field null (keep the default) or valid; text is trimmed and an empty string reads as null. */
export function validateSkillMeta(body: unknown): AdminSkillMetaSaveRequest {
  const record = requireObject(body);
  const optionalText = (value: unknown, field: string, max: number): string | null =>
    value === null || value === undefined || (typeof value === "string" && value.trim() === "")
      ? null
      : requireText(value, field, max);
  const image = optionalText(record.image, "image", 500);
  if (image !== null && !IMAGE_URL_RE.test(image)) throw invalid("image must be an https URL");
  return {
    name: optionalText(record.name, "name", MAX_SKILL_NAME_LENGTH),
    description: optionalText(record.description, "description", MAX_SKILL_DESCRIPTION_LENGTH),
    image,
    featuredNumber:
      record.featuredNumber === null || record.featuredNumber === undefined
        ? null
        : requireInt(record.featuredNumber, "featuredNumber", 1, 25),
  };
}

/** A token id path segment: a positive safe integer. */
export function requireSkillId(value: string): number {
  if (!/^[1-9][0-9]{0,8}$/.test(value)) throw invalid("skill id must be a positive integer");
  return Number(value);
}

// -- metrics --------------------------------------------------------------------

export const MAX_EXCLUSION_LABEL_LENGTH = 64;
/** One POST: a seeded roster fits with room to spare. */
export const MAX_EXCLUSION_ENTRIES = 500;

/** GET /admin/metrics?days=: 1, 7 (the default) or 30. */
export function validateMetricsDays(value: string | null): AdminMetricsDays {
  if (value === null || value === "") return 7;
  if (value === "1" || value === "7" || value === "30") return Number(value) as AdminMetricsDays;
  throw invalid("days must be 1, 7 or 30");
}

/** One row of metrics_exclusions: exactly one of wallet / accountId. */
export interface ExclusionKey {
  readonly wallet: string | null;
  readonly accountId: string | null;
  readonly label: string;
}

/** POST /admin/metrics/exclusions: every wallet and accountId given becomes one key; a repeated key keeps its first label. */
export function validateExclusionAdd(body: unknown): ExclusionKey[] {
  const entries = requireObject(body).entries;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_EXCLUSION_ENTRIES) {
    throw invalid(`entries must list 1-${MAX_EXCLUSION_ENTRIES} entries`);
  }
  const keys: ExclusionKey[] = [];
  const seen = new Set<string>();
  const push = (key: ExclusionKey): void => {
    const id = key.wallet ?? key.accountId!;
    if (seen.has(id)) return;
    seen.add(id);
    keys.push(key);
  };
  entries.forEach((raw: unknown, i) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid(`entries[${i}] must be an object`);
    const entry = raw as Record<string, unknown>;
    const label = requireText(entry.label, `entries[${i}].label`, MAX_EXCLUSION_LABEL_LENGTH);
    const wallet =
      entry.wallet === undefined || entry.wallet === null ? null : requireWallet(entry.wallet, `entries[${i}].wallet`);
    let accountId: string | null = null;
    if (entry.accountId !== undefined && entry.accountId !== null) {
      if (typeof entry.accountId !== "string") throw invalid(`entries[${i}].accountId must be a UUID`);
      accountId = requireUuid(entry.accountId, `entries[${i}].accountId`);
    }
    if (wallet === null && accountId === null) throw invalid(`entries[${i}] needs a wallet or an accountId`);
    if (wallet !== null) push({ wallet, accountId: null, label });
    if (accountId !== null) push({ wallet: null, accountId, label });
  });
  return keys;
}
