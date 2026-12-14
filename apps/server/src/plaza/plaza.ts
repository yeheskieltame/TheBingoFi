/**
 * Plaza chat: validation/rate-limiting logic behind the global (not
 * per-room) social chat channel - docs/social-growth.mdx "Plaza — Social Space &
 * Showcase". Kept separate from realtime/server.ts's socket wiring so it
 * can be unit tested without a socket at all (see plaza.test.ts) -
 * server.ts only forwards raw payloads in and broadcasts whatever comes
 * back out.
 *
 * A message may optionally carry `skillId` - docs/social-growth.mdx: "a chat
 * message can attach a skill card you own (rendered as a card, not as
 * text)". This module only shape-validates it as a plausible token id;
 * ownership is the caller's `ownsSkill` check (realtime/server.ts asks the
 * chain for the sender's wallet, so a guest can't show off a skill card).
 *
 * A message may ALSO optionally carry a structured `attachment` - the
 * richer successor to bare `skillId`, letting a message show off a skill
 * card, a match result card, or a board snapshot (see `PlazaAttachment`
 * below). This is still chat input from an untrusted client, so every kind
 * is validated strictly (see validateAttachment) and NEVER partially
 * persisted - a rejected attachment fails the whole message. `skillId`
 * stays fully supported for backward compatibility: it's still accepted
 * and stored exactly as before, and on every read path (getHistory, and
 * addMessage's own return, which also backs the plaza:message broadcast) a
 * message that has `skillId` but no `attachment` gets one synthesized -
 * `{ kind: "skill", skillId }` - so a client only ever needs to render
 * `attachment`, never both fields separately (see withNormalizedAttachment).
 *
 * A message may also optionally carry `replyTo`, the id of the message it
 * replies to - a single-level "comment" feature. History stays flat and
 * chronological (posts and replies interleaved by `at`, same as always);
 * grouping replies under their parent into threads is a display concern for
 * the client, not something this module does. Max depth is 1: a message
 * that already has a `replyTo` cannot itself be replied to (rejected, see
 * addMessage) - deep/branching threads aren't supported. A reply's parent
 * must be in the history window AT SEND TIME (REPLY_TARGET_TOO_OLD once
 * PLAZA_HISTORY_LIMIT newer messages pushed it out), but is allowed to later
 * fall out of it (in-memory ring buffer eviction, see PLAZA_HISTORY_LIMIT) without
 * incident - the reply simply keeps a `replyTo` pointing at an id that may
 * no longer resolve; the client is expected to render such an orphan as a
 * standalone post rather than the server ever crashing or backfilling.
 *
 * Two backends behind one interface (PlazaStore), chosen automatically by
 * db/pool.ts's `pool` presence - same pattern as api/questStore.ts and
 * api/dailyLeaderboard.ts:
 *  - in-memory: EXACTLY the previous behavior - a ring buffer capped at
 *    PLAZA_HISTORY_LIMIT, resets on restart.
 *  - Postgres: `plaza_messages` (db/migrations), history read back as the
 *    PLAZA_HISTORY_LIMIT most recent rows, oldest -> newest.
 *
 * Rate limiting ALWAYS stays in-memory (a plain Map, per socket id and per
 * account id) regardless of backend - it's a transport/abuse concern scoped to this
 * process's live connections, not something that needs to survive a
 * restart or be shared across server instances, so persisting it would be
 * pure overhead.
 *
 * `accountId` (../identity/identity.ts) is attached to a persisted message
 * ONLY when the socket already established one (see realtime/server.ts) -
 * Plaza never forces identity creation just to send a chat message
 * (CLAUDE.md: "guest play without a wallet must always work"), so
 * plaza_messages.player_id is nullable and often NULL for pure guests.
 *
 * Moderation: nicknames follow social/nickname.ts's rule, text is tidied
 * (tidyText) and word-filtered (social/moderation.ts), and REPORTS_TO_HIDE
 * distinct reporters hide a post together with its replies (realtime/server.ts
 * gates reporting like posting: a finished match first; and a report from an
 * account that isn't established is stored but doesn't count).
 *
 * // ponytail: the in-memory backend's ring buffer resets on restart; only Postgres persists.
 */

import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import { serverError } from "../errors.ts";
import { authorKey } from "../social/authorKey.ts";
import { cleanText, REPORTS_TO_HIDE } from "../social/moderation.ts";
import { stripInvisible, validateNickname } from "../social/nickname.ts";
import { BOARD_SIZE, LINES, MAX_NUMBER, MIN_NUMBER, validateBoard } from "@thebingofi/engine";
import type { PlazaAttachment, PlazaMessage } from "@thebingofi/protocol";

export type { PlazaAttachment, PlazaMessage };

/**
 * Max messages kept/returned as history. 300 (not 100) so a reply's parent
 * survives long enough in the in-memory ring buffer to still resolve for
 * most threads - see this file's doc on `replyTo` for what happens when a
 * parent does age out anyway.
 */
export const PLAZA_HISTORY_LIMIT = 300;
/** Minimum time between two messages from the same socket, or from the same account on any socket. */
export const PLAZA_RATE_LIMIT_MS = 2000;

const MAX_TEXT_LENGTH = 280;
/**
 * The most raw characters a text field may carry into tidying and the word
 * filter: room for invisible and combining characters that tidying drops,
 * while a megabyte payload is refused before any regex sees it.
 */
const RAW_LENGTH_FACTOR = 4;
/** A reply target is a uuid. */
const MAX_REPLY_TO_LENGTH = 64;
/** Longer posts keep their words but lose the extra line breaks, so one post can't push the feed down for everyone. */
const MAX_TEXT_LINES = 10;
/** plaza_messages.skill_id is an int4. */
const MAX_SKILL_ID = 2 ** 31 - 1;
const MAX_ATTACHMENT_OPPONENT_LENGTH = 24;
const MIN_ATTACHMENT_LINES = 0;
/** 5 rows + 5 cols + 2 diagonals - the max number of lines a 5x5 board can ever complete at once. */
const MAX_ATTACHMENT_LINES = 12;
const MIN_ATTACHMENT_CALLS = 1;
const MAX_ATTACHMENT_CALLS = 25;
/**
 * Cells a board can mark without a call: a Wild Daub or Nullify card marks its
 * own number, and a loadout holds at most 2 cards (chain/reader.ts MAX_LOADOUT_SIZE).
 */
const MARKS_WITHOUT_A_CALL = 2;
/** The fewest marked cells that complete `k` lines, by k (0..12): every subset of the 12 lines, smallest union. */
const MIN_CELLS_FOR_LINES = (() => {
  const min = Array<number>(LINES.length + 1).fill(BOARD_SIZE);
  for (let subset = 0; subset < 2 ** LINES.length; subset++) {
    const picked = LINES.filter((_, i) => subset & (2 ** i));
    const k = picked.length;
    min[k] = Math.min(min[k]!, new Set(picked.flat()).size);
  }
  return min;
})();

export interface PlazaStore {
  /**
   * Validates + appends a message from `socketId`, enforcing
   * PLAZA_RATE_LIMIT_MS between two messages from the same socket (and the
   * same `accountId`, so extra tabs or a reconnect don't reset it). Rejects
   * (never throws synchronously) with a descriptive Error on any violation
   * (bad shape, too short/long, rate limited, bad `replyTo` - see below) -
   * callers (see realtime/sockets.ts's safeHandler) turn that into an ack
   * error rather than a crash. The slot is taken before validation and before
   * the first await (so a burst of concurrent sends gets exactly one through)
   * and a rejected send keeps it: a bad payload costs the same wait as a good
   * one, so it can't be retried in a loop. `now` defaults to Date.now(), overridable for
   * tests. `accountId`, if the caller's socket already has one, is
   * persisted alongside the message (see this module's doc) but never
   * appears in the returned PlazaMessage itself. `wallet` (the socket's
   * linked wallet) does - it is what links a post to its author's profile.
   * `ownsSkill`, when given, must say yes to every skill card shown
   * (realtime/server.ts checks the wallet's ownership on chain).
   *
   * The returned message carries the stored values: tidied text (see
   * tidyText), the canonical lower-case `replyTo`.
   *
   * If `input.replyTo` is set, it's resolved against the history window:
   * missing -> rejected ("Parent message not found"); stored but older than
   * the window -> rejected (REPLY_TARGET_TOO_OLD); resolves to a message that is
   * ITSELF a reply (has its own `replyTo`) -> rejected (max depth 1). See
   * this file's top doc for the reasoning.
   *
   * If `input.attachment` is set, it's strictly shape-validated per `kind`
   * (see validateAttachment) before anything is stored - a rejected
   * attachment is never partially stored. The returned message
   * (and therefore also whatever realtime/server.ts broadcasts as
   * plaza:message) always has `attachment` normalized - see
   * withNormalizedAttachment - so a caller only needs to render one field.
   */
  addMessage(
    socketId: string,
    input: unknown,
    now?: number,
    accountId?: string,
    wallet?: string,
    ownsSkill?: (skillId: number) => Promise<boolean>,
  ): Promise<PlazaMessage>;
  /** Buffer contents, oldest -> newest (at most PLAZA_HISTORY_LIMIT), hidden messages and their replies left out. */
  getHistory(): Promise<PlazaMessage[]>;
  /**
   * `reporterId` reports `messageId` (once per reporter). `hidden` is true
   * for exactly the report that hid it (REPORTS_TO_HIDE distinct reporters),
   * so the caller broadcasts plaza:hidden once; undefined when no such
   * visible message exists. `messageId` comes back in its stored form.
   */
  report(
    messageId: string,
    reporterId: string,
    /** False for a reporter that isn't established (identity/established.ts): stored for review, never hides. Default true. */
    counts?: boolean,
  ): Promise<{ readonly hidden: boolean; readonly messageId: string } | undefined>;
}

/**
 * What a post may look like on everyone's screen: control and invisible
 * characters dropped (newlines kept), at most 4 combining marks per letter
 * (no "zalgo"), at most one blank line in a row and MAX_TEXT_LINES lines.
 */
function tidyText(value: string): string {
  const lines = stripInvisible(value.replace(/\r\n?|[\u{2028}\u{2029}]/gu, "\n").replace(/\t/g, " "), "\n")
    .replace(/(\p{M}{4})\p{M}+/gu, "$1")
    .split("\n")
    // trimEnd per line, not /\p{Zs}+\n/: that regex retries every start of a long space run.
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n");
  if (lines.length > MAX_TEXT_LINES) {
    lines.splice(MAX_TEXT_LINES - 1, Infinity, lines.slice(MAX_TEXT_LINES - 1).join(" "));
  }
  return lines.join("\n");
}

function validateText(value: unknown): string {
  if (typeof value !== "string") throw serverError("INVALID_PAYLOAD", "text must be a string");
  const trimmed = value.length > RAW_LENGTH_FACTOR * MAX_TEXT_LENGTH ? value : tidyText(value).trim();
  if (trimmed.length < 1 || trimmed.length > MAX_TEXT_LENGTH) {
    // Same diagnostic either way, two distinct codes: FE shows "say
    // something" vs "that's too long" without parsing English.
    throw serverError(
      trimmed.length < 1 ? "MESSAGE_EMPTY" : "MESSAGE_TOO_LONG",
      `text must be 1-${MAX_TEXT_LENGTH} characters`,
    );
  }
  return trimmed;
}

function validateSkillId(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  return validatePositiveInteger(value, "skillId");
}

/** Shape-only check - existence + depth (max 1 level) are checked against the store in addMessage. */
function validateReplyTo(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim().length === 0 || value.length > MAX_REPLY_TO_LENGTH) {
    throw serverError(
      "INVALID_PAYLOAD",
      `replyTo must be a non-empty string of at most ${MAX_REPLY_TO_LENGTH} characters`,
    );
  }
  return value.trim().toLowerCase(); // ids are lower-case uuids
}

// -- attachment validation ------------------------------------------------
//
// A message's `attachment` is untrusted chat input, same trust boundary as
// nickname/text/replyTo above - every kind below is validated FULLY before
// addMessage ever stores anything, so a bad attachment always rejects the
// whole message rather than getting silently dropped or half-stored (see
// this file's top doc).

/** Capped at the int4 `plaza_messages.skill_id` column, so a huge id is a clean rejection rather than an insert failure. */
function validatePositiveInteger(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_SKILL_ID) {
    throw serverError("INVALID_ATTACHMENT", `${field} must be a positive integer up to ${MAX_SKILL_ID}`);
  }
  return value;
}

function validateIntegerInRange(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw serverError("INVALID_ATTACHMENT", `${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

/** `{ kind: "result", won, lines, calls, opponent? }` - a match result card ("show off your match result", docs/social-growth.mdx). */
function validateResultAttachment(raw: Record<string, unknown>): PlazaAttachment {
  if (typeof raw.won !== "boolean") throw serverError("INVALID_ATTACHMENT", "attachment.won must be a boolean");
  const lines = validateIntegerInRange(raw.lines, "attachment.lines", MIN_ATTACHMENT_LINES, MAX_ATTACHMENT_LINES);
  const calls = validateIntegerInRange(raw.calls, "attachment.calls", MIN_ATTACHMENT_CALLS, MAX_ATTACHMENT_CALLS);
  // A won card may show under 5 lines (everyone else left), a lost one 5+ (a tie on turn order), but no
  // board completes more lines than its marked cells allow. // ponytail: shape only; realtime/server.ts's
  // sharesLastMatch decides whether the card is the sender's real last match (the share quest).
  if (MIN_CELLS_FOR_LINES[lines]! > calls + MARKS_WITHOUT_A_CALL) {
    throw serverError("INVALID_ATTACHMENT", `${lines} lines can't be complete after ${calls} calls`);
  }

  let opponent: string | undefined;
  if (raw.opponent !== undefined) {
    if (typeof raw.opponent !== "string") {
      throw serverError("INVALID_ATTACHMENT", "attachment.opponent must be a string");
    }
    // Another player's name, typed by this client: same tidying and word filter as post text,
    // after a raw length check so an oversized one never reaches them.
    opponent =
      raw.opponent.length > RAW_LENGTH_FACTOR * MAX_ATTACHMENT_OPPONENT_LENGTH
        ? raw.opponent
        : cleanText(stripInvisible(raw.opponent).replace(/\s+/g, " ").trim());
    if (opponent.length > MAX_ATTACHMENT_OPPONENT_LENGTH) {
      throw serverError(
        "INVALID_ATTACHMENT",
        `attachment.opponent must be at most ${MAX_ATTACHMENT_OPPONENT_LENGTH} characters`,
      );
    }
  }

  return { kind: "result", won: raw.won, lines, calls, ...(opponent ? { opponent } : {}) };
}

/**
 * Array of at most BOARD_SIZE unique integers in [MIN_NUMBER, MAX_NUMBER] -
 * the length check runs BEFORE the per-element loop so an oversized array is
 * rejected in O(1) (this file's "batasi payload lampiran wajar" rule),
 * rather than iterated first.
 */
function validateMarkedCells(value: unknown): number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw serverError("INVALID_ATTACHMENT", "attachment.marked must be an array");
  if (value.length > BOARD_SIZE) {
    throw serverError("INVALID_ATTACHMENT", `attachment.marked must contain at most ${BOARD_SIZE} entries`);
  }
  const seen = new Set<number>();
  const marked: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number" || !Number.isInteger(entry) || entry < MIN_NUMBER || entry > MAX_NUMBER) {
      throw serverError(
        "INVALID_ATTACHMENT",
        `attachment.marked must contain only integers between ${MIN_NUMBER} and ${MAX_NUMBER}`,
      );
    }
    if (seen.has(entry)) {
      throw serverError("INVALID_ATTACHMENT", "attachment.marked must not contain duplicate numbers");
    }
    seen.add(entry);
    marked.push(entry);
  }
  return marked;
}

/** `{ kind: "board", numbers, marked? }` - a board snapshot. `numbers` reuses engine/board.ts's validateBoard (the SAME rule a draft:submit board must pass), so a shown-off board is always a structurally legal one. */
function validateBoardAttachment(raw: Record<string, unknown>): PlazaAttachment {
  if (!Array.isArray(raw.numbers)) throw serverError("INVALID_ATTACHMENT", "attachment.numbers must be an array");
  const validation = validateBoard(raw.numbers as number[]);
  if (!validation.valid) throw serverError("INVALID_ATTACHMENT", `attachment.numbers: ${validation.error}`);

  const marked = validateMarkedCells(raw.marked);
  return { kind: "board", numbers: raw.numbers as number[], ...(marked !== undefined ? { marked } : {}) };
}

/**
 * Validates the optional structured `attachment` (see PlazaAttachment) -
 * `kind: "skill"` here is the exact shape the legacy top-level `skillId`
 * field normalizes to on read (see withNormalizedAttachment below), so a
 * client that has already migrated to sending `attachment: { kind: "skill",
 * skillId }` directly works identically to one still on the old field.
 * Any `kind` outside the three known ones is rejected with a clear message
 * - never silently ignored.
 */
function validateAttachment(value: unknown): PlazaAttachment | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw serverError("INVALID_ATTACHMENT", "attachment must be an object");
  }
  const raw = value as Record<string, unknown>;
  switch (raw.kind) {
    case "skill":
      return { kind: "skill", skillId: validatePositiveInteger(raw.skillId, "attachment.skillId") };
    case "result":
      return validateResultAttachment(raw);
    case "board":
      return validateBoardAttachment(raw);
    default:
      throw serverError("INVALID_ATTACHMENT", 'attachment.kind must be "skill", "result", or "board"');
  }
}

/**
 * Backward compatibility (this file's top doc): a message that has the
 * legacy `skillId` field but no `attachment` - true for every row written
 * before this feature shipped, and for any client that still only sends
 * `skillId` - gets a synthetic `{ kind: "skill", skillId }` attachment on
 * every READ path (getHistory, and addMessage's own return value, which is
 * also what realtime/server.ts broadcasts as plaza:message). Storage itself
 * is untouched: `attachment` is persisted exactly as given, possibly absent
 * - see PlazaBackend.insert.
 */
function withNormalizedAttachment(message: PlazaMessage): PlazaMessage {
  if (message.attachment || message.skillId === undefined) return message;
  return { ...message, attachment: { kind: "skill", skillId: message.skillId } };
}

// -- storage backends -----------------------------------------------------
//
// Deliberately separate from rate limiting (createPlazaStore below owns
// that, always in-memory) - a backend only ever needs to insert one message
// and answer "what's the history", nothing about sockets/timing.

interface PlazaBackend {
  insert(message: PlazaMessage, accountId: string | undefined): Promise<void>;
  getHistory(): Promise<PlazaMessage[]>;
  /** Records the report; true when this very report hid the message (REPORTS_TO_HIDE distinct counted reporters). */
  report(messageId: string, reporterId: string, counts: boolean): Promise<boolean>;
  /**
   * Looks up a single message by id, regardless of whether it's still
   * within the PLAZA_HISTORY_LIMIT window returned by getHistory() -
   * addMessage uses this to validate a `replyTo` at send time. Returns
   * undefined if no such message exists (e.g. never existed, or - for the
   * in-memory backend only - it aged out of the ring buffer).
   */
  findById(id: string): Promise<PlazaMessage | undefined>;
}

function createInMemoryBackend(): PlazaBackend {
  const history: PlazaMessage[] = [];
  /** Per message: reporter -> whether that report counts. */
  const reports = new Map<string, Map<string, boolean>>();
  const isHidden = (id: string) =>
    [...(reports.get(id)?.values() ?? [])].filter((counts) => counts).length >= REPORTS_TO_HIDE;
  // A hidden post takes its replies with it.
  const hidden = (m: PlazaMessage) => isHidden(m.id) || (m.replyTo !== undefined && isHidden(m.replyTo));

  return {
    async insert(message) {
      history.push(message);
      if (history.length > PLAZA_HISTORY_LIMIT) history.shift();
    },

    async getHistory() {
      // .map (not .slice) so the defensive copy ALSO carries the
      // legacy-skillId -> attachment normalization (see
      // withNormalizedAttachment) - stored entries themselves are never
      // mutated, only what's returned to a caller.
      return history.filter((m) => !hidden(m)).map(withNormalizedAttachment);
    },

    async findById(id) {
      return history.find((m) => m.id === id && !hidden(m));
    },

    async report(messageId, reporterId, counts) {
      const wasHidden = isHidden(messageId);
      const who = reports.get(messageId) ?? new Map<string, boolean>();
      if (!who.has(reporterId)) who.set(reporterId, counts);
      reports.set(messageId, who);
      return !wasHidden && isHidden(messageId);
    },
  };
}

interface PlazaMessageRow {
  readonly id: string;
  readonly nickname: string;
  readonly text: string;
  readonly skill_id: number | null;
  readonly reply_to: string | null;
  readonly created_at: Date;
  /** jsonb column - already parsed into a plain object (or null) by `pg`'s built-in jsonb type parser, no manual JSON.parse needed. */
  readonly attachment: PlazaAttachment | null;
  /** The author's current wallet, joined from players (null for guests). */
  readonly wallet: string | null;
  readonly player_id: string | null;
}

function rowToMessage(row: PlazaMessageRow): PlazaMessage {
  return withNormalizedAttachment({
    id: row.id,
    nickname: row.nickname,
    text: row.text,
    skillId: row.skill_id ?? undefined,
    replyTo: row.reply_to ?? undefined,
    at: row.created_at.getTime(),
    attachment: row.attachment ?? undefined,
    wallet: row.wallet ?? undefined,
    ...(row.player_id ? { author: authorKey(row.player_id) } : {}),
  });
}

/** Messages still shown: not hidden, and not a reply to a hidden post. */
const SELECT_VISIBLE = `
  SELECT m.id, m.nickname, m.text, m.skill_id, m.reply_to, m.attachment, m.created_at, p.wallet, m.player_id
  FROM plaza_messages m
  LEFT JOIN players p ON p.id = m.player_id
  LEFT JOIN plaza_messages parent ON parent.id = m.reply_to
  WHERE m.hidden_at IS NULL AND parent.hidden_at IS NULL`;

function createPostgresBackend(pg: Pool): PlazaBackend {
  return {
    async insert(message, accountId) {
      // `message.attachment` is either undefined (-> null, column stays
      // NULL) or a plain PlazaAttachment object - `pg` JSON.stringifies
      // plain objects automatically for a jsonb parameter, no manual
      // JSON.stringify needed (see this file's doc + PlazaMessageRow).
      await pg.query(
        `INSERT INTO plaza_messages (id, player_id, nickname, text, skill_id, reply_to, attachment, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          message.id,
          accountId ?? null,
          message.nickname,
          message.text,
          message.skillId ?? null,
          message.replyTo ?? null,
          message.attachment ?? null,
          new Date(message.at),
        ],
      );
    },

    async getHistory() {
      const result = await pg.query<PlazaMessageRow>(
        `${SELECT_VISIBLE}
         ORDER BY m.created_at DESC LIMIT $1`,
        [PLAZA_HISTORY_LIMIT],
      );
      return result.rows.map(rowToMessage).reverse(); // DESC (most-recent-first query) -> ASC (oldest -> newest, matching the in-memory backend's order).
    },

    async findById(id) {
      try {
        const result = await pg.query<PlazaMessageRow>(`${SELECT_VISIBLE} AND m.id = $1`, [id]);
        return result.rows[0] ? rowToMessage(result.rows[0]) : undefined;
      } catch (err) {
        // `id` is a client-supplied `replyTo` string, not necessarily a
        // well-formed uuid (the column type). Postgres rejects a malformed
        // one at the type-cast level (code 22P02) before it could ever
        // match a row anyway - treat that exactly like "not found" instead
        // of leaking a raw Postgres error to the client. Any OTHER error
        // (e.g. connection lost) still propagates normally.
        if ((err as { code?: string }).code === "22P02") return undefined;
        throw err;
      }
    },

    async report(messageId, reporterId, counts) {
      await pg.query(
        `INSERT INTO plaza_reports (message_id, reporter_id, counted) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [messageId, reporterId, counts],
      );
      // One statement: of several concurrent reports past the threshold, only one gets the row.
      const hidden = await pg.query(
        `UPDATE plaza_messages SET hidden_at = now()
         WHERE id = $1 AND hidden_at IS NULL
           AND (SELECT count(*) FROM plaza_reports WHERE message_id = $1 AND counted) >= $2`,
        [messageId, REPORTS_TO_HIDE],
      );
      return hidden.rowCount === 1;
    },
  };
}

/**
 * Builds a fresh, independent Plaza store - one per realtime server (see
 * realtime/server.ts), deliberately never a module-level singleton so
 * separate server instances (e.g. one per test) never bleed
 * rate-limit/socket state into each other, even though the storage backend
 * itself may be shared (Postgres) - see this module's doc.
 */
export function createPlazaStore(pg: Pool | undefined = defaultPool): PlazaStore {
  const backend = pg ? createPostgresBackend(pg) : createInMemoryBackend();
  const lastSentAt = new Map<string, number>();

  return {
    async addMessage(socketId, input, now = Date.now(), accountId, wallet, ownsSkill) {
      // Slots older than the limit allow the next send anyway: drop them, so closed sockets don't pile up.
      for (const [key, at] of lastSentAt) if (now - at >= PLAZA_RATE_LIMIT_MS) lastSentAt.delete(key);
      const keys = accountId ? [socketId, `account:${accountId}`] : [socketId];
      const last = Math.max(...keys.map((key) => lastSentAt.get(key) ?? -Infinity));
      if (now - last < PLAZA_RATE_LIMIT_MS) {
        throw serverError(
          "RATE_LIMITED",
          `You're sending messages too fast - wait a moment (${PLAZA_RATE_LIMIT_MS - (now - last)}ms left)`,
        );
      }

      // Take the slot before validation and the first await: a burst of concurrent sends
      // can't all pass the check above, and a rejected send still waits like any other.
      for (const key of keys) lastSentAt.set(key, now);

      const raw = (input ?? {}) as Record<string, unknown>;
      const nickname = validateNickname(raw.nickname);
      const text = cleanText(validateText(raw.text));
      const skillId = validateSkillId(raw.skillId);
      const replyTo = validateReplyTo(raw.replyTo);
      const attachment = validateAttachment(raw.attachment);

      let parentId: string | undefined;
      if (replyTo !== undefined) {
        // Only a post still in the history window (what players can see) takes replies; an older one
        // would collect replies nobody can read in context. // ponytail: reads the window per reply.
        const parent = (await backend.getHistory()).find((m) => m.id === replyTo);
        if (!parent) {
          if (await backend.findById(replyTo)) {
            throw serverError("REPLY_TARGET_TOO_OLD", "That post is too old to reply to");
          }
          throw serverError("REPLY_TARGET_NOT_FOUND", "Parent message not found");
        }
        if (parent.replyTo !== undefined) {
          throw serverError("REPLY_DEPTH_EXCEEDED", "Cannot reply to a reply - max thread depth is 1");
        }
        parentId = parent.id;
      }

      const shownSkills = new Set([skillId, attachment?.kind === "skill" ? attachment.skillId : undefined]);
      for (const id of shownSkills) {
        if (id !== undefined && ownsSkill && !(await ownsSkill(id))) {
          throw serverError("INVALID_ATTACHMENT", "You can only show off a skill card you own");
        }
      }

      const message: PlazaMessage = {
        id: randomUUID(),
        nickname,
        text,
        skillId,
        replyTo: parentId,
        attachment,
        at: now,
        ...(wallet ? { wallet } : {}),
        ...(accountId ? { author: authorKey(accountId) } : {}),
      };
      await backend.insert(message, accountId);
      // Normalized on the way out (this file's doc) - the ack AND the
      // plaza:message broadcast (realtime/server.ts just forwards this
      // return value) both see `attachment` populated even for a
      // legacy-shape send (skillId only, no attachment).
      return withNormalizedAttachment(message);
    },

    getHistory() {
      return backend.getHistory();
    },

    async report(messageId, reporterId, counts = true) {
      // findById already skips hidden messages (and replies of hidden posts) and malformed ids.
      const message = typeof messageId === "string" ? await backend.findById(messageId.toLowerCase()) : undefined;
      if (!message) return undefined;
      return { hidden: await backend.report(message.id, reporterId, counts), messageId: message.id };
    },
  };
}
