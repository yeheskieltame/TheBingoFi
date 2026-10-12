/**
 * Thin localStorage wrappers - the only place `web/` touches
 * `window.localStorage`. Every read/write is guarded so this module is safe
 * to import from anywhere (including during server-side rendering, where
 * `window` doesn't exist): reads return a safe default, writes are no-ops.
 *
 * Keys, matching CLAUDE.md's guest-play flow:
 *  - nickname: set on the landing page, reused everywhere a nickname is
 *    needed (room create/join, daily challenge).
 *  - playerId: the EPHEMERAL per-room seat id returned by
 *    room:create/join/quick/createBot (see hooks/useRoom.ts) - turn order &
 *    board redaction only, a fresh value every room. NOT the same thing as
 *    accountId below - see server/API.md's "Identity (stable account)" section
 *    for why the server keeps these two ids separate.
 *  - identityToken / accountId: the STABLE identity handshake result (see
 *    lib/identity.ts's `ensureIdentity`, server/API.md's `identity:hello`).
 *    `accountId` is what GET /quests/progress/:playerId (despite the URL
 *    segment's name - see API.md) and POST /daily/play use to keep quest
 *    progress and leaderboard scores consistent across matches/reconnects.
 *    `identityToken` is a CREDENTIAL that proves ownership of that account
 *    on the next connection - treat it like a password: never render it in
 *    the UI, never send it anywhere other than this project's own server.
 *  - walletSessions (Phase 17, spec §4.1): the same credential pair, one per
 *    LINKED WALLET address - `{ [lowercaseAddress]: { token, accountId } }`.
 *    The identityToken/accountId pair above is now the GUEST slot only; a
 *    wallet-bound account's pair lives here and is eligible for presentation
 *    ONLY while that wallet is connected (lib/session.ts's `selectSession`).
 *  - nickname:<accountId>: the account-scoped nickname. The bare `nickname`
 *    key stays as the guest flow's storage and the fallback for a guest-slot
 *    account that has never written the scoped key - see `getNicknameFor`.
 */

import type { DailyPlayResponse } from "@thebingofi/protocol";

import type { DailyPlayRecord } from "./homeDashboard.ts";

const NICKNAME_KEY = "thebingofi:nickname";
const PLAYER_ID_KEY = "thebingofi:playerId";
const IDENTITY_TOKEN_KEY = "thebingofi:identityToken";
const ACCOUNT_ID_KEY = "thebingofi:accountId";
const LAST_BOARD_KEY = "thebingofi:lastBoard";
const DAILY_RECORD_KEY = "thebingofi:dailyRecord";
const DAILY_RESULT_KEY = "thebingofi:dailyResult";
const WALLET_SESSIONS_KEY = "thebingofi:walletSessions";
const DISMISSED_ANNOUNCEMENT_KEY = "thebingofi:dismissedAnnouncement";
const PENDING_REFERRAL_KEY = "thebingofi:pendingReferral";

function readKey(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode, quota, ...) - guest play still
    // works for the current tab session, it just won't persist.
  }
}

function removeKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Same caveat as writeKey above.
  }
}

export function getStoredNickname(): string {
  return readKey(NICKNAME_KEY) ?? "";
}

export function setStoredNickname(nickname: string): void {
  writeKey(NICKNAME_KEY, nickname);
}

/** Ephemeral per-room seat id from the last room:create/join/quick/createBot ack - NOT the stable accountId, see this module's doc comment above. */
export function setStoredPlayerId(playerId: string): void {
  writeKey(PLAYER_ID_KEY, playerId);
}

/**
 * Identity credential (see lib/identity.ts's `ensureIdentity`) - a bearer
 * token that resumes the SAME stable accountId on the next `identity:hello`
 * handshake. This is a CREDENTIAL, not a display value: never render it in
 * the UI, never send it to anything other than this project's own server.
 */
export function getStoredIdentityToken(): string | null {
  return readKey(IDENTITY_TOKEN_KEY);
}

export function setStoredIdentityToken(token: string): void {
  writeKey(IDENTITY_TOKEN_KEY, token);
}

/**
 * Stable accountId from the last successful `identity:hello` handshake (see
 * lib/identity.ts). Used by /quests and POST /daily/play to keep quest
 * progress/leaderboard scores consistent across matches, rooms, and
 * reconnects - see server/API.md's "Identity (stable account)" section.
 */
export function getStoredAccountId(): string | null {
  return readKey(ACCOUNT_ID_KEY);
}

export function setStoredAccountId(accountId: string): void {
  writeKey(ACCOUNT_ID_KEY, accountId);
}

/**
 * Clears the GUEST identity slot (identityToken + accountId) - used by the
 * spec §4.1 hello migration when the slot's token turns out to belong to a
 * wallet-bound account and has moved into `walletSessions` (lib/identity.ts).
 */
export function clearGuestIdentity(): void {
  removeKey(IDENTITY_TOKEN_KEY);
  removeKey(ACCOUNT_ID_KEY);
}

/** One wallet-bound credential pair - same shape as lib/session.ts's SessionSlot (kept structurally identical on purpose). */
export interface StoredSessionSlot {
  readonly token: string;
  readonly accountId: string;
}

const NO_WALLET_SESSIONS: Readonly<Record<string, StoredSessionSlot>> = Object.freeze({});

function parseWalletSessions(raw: string): Readonly<Record<string, StoredSessionSlot>> {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return NO_WALLET_SESSIONS;
    const entries: Record<string, StoredSessionSlot> = {};
    for (const [address, slot] of Object.entries(value as Record<string, unknown>)) {
      if (typeof slot !== "object" || slot === null) continue;
      const { token, accountId } = slot as Partial<StoredSessionSlot>;
      if (typeof token !== "string" || typeof accountId !== "string") continue;
      entries[address.toLowerCase()] = { token, accountId };
    }
    return entries;
  } catch {
    return NO_WALLET_SESSIONS;
  }
}

/**
 * Identity-caching step for the wallet-session map, factored out exactly like
 * `cachedDailyRecordFromRaw` below and for the same two reasons: (1) the map
 * feeds lib/sessionStore.ts's `useSyncExternalStore` snapshot, which compares
 * consecutive snapshots with `Object.is` - a fresh object per read would
 * re-render forever (the twice-shipped bug class this repo documents); (2)
 * `node --test` has no `window`, so the pure step is what storage.test.ts can
 * exercise. Same `raw` back-to-back returns the SAME object identity.
 */
let walletSessionsCache: { raw: string; parsed: Readonly<Record<string, StoredSessionSlot>> } | null = null;

export function cachedWalletSessionsFromRaw(raw: string | null): Readonly<Record<string, StoredSessionSlot>> {
  if (raw === null) {
    walletSessionsCache = null;
    return NO_WALLET_SESSIONS;
  }
  if (walletSessionsCache !== null && walletSessionsCache.raw === raw) return walletSessionsCache.parsed;
  const parsed = parseWalletSessions(raw);
  walletSessionsCache = { raw, parsed };
  return parsed;
}

/**
 * The wallet-bound session map (spec §4.1): `{ [lowercaseAddress]: { token,
 * accountId } }`. Defensive parse - a malformed or partially-written value
 * degrades to an empty map, never a throw. Every entry's `token` is a
 * CREDENTIAL, same rules as `identityToken` above.
 */
export function getWalletSessions(): Readonly<Record<string, StoredSessionSlot>> {
  return cachedWalletSessionsFromRaw(readKey(WALLET_SESSIONS_KEY));
}

export function setWalletSession(address: string, slot: StoredSessionSlot): void {
  const next = { ...getWalletSessions(), [address.toLowerCase()]: slot };
  const raw = JSON.stringify(next);
  writeKey(WALLET_SESSIONS_KEY, raw);
  // Prime, not just invalidate - same reasoning as setStoredDailyRecord below.
  walletSessionsCache = { raw, parsed: next };
}

export function removeWalletSession(address: string): void {
  const current = getWalletSessions();
  const lower = address.toLowerCase();
  if (!(lower in current)) return;
  const next: Record<string, StoredSessionSlot> = { ...current };
  delete next[lower];
  const raw = JSON.stringify(next);
  writeKey(WALLET_SESSIONS_KEY, raw);
  walletSessionsCache = { raw, parsed: next };
}

const scopedNicknameKey = (accountId: string) => `${NICKNAME_KEY}:${accountId}`;

/**
 * The ACCOUNT-scoped nickname (spec §4.1): reads `thebingofi:nickname:
 * <accountId>`, falling back to the legacy global key ONLY when `accountId`
 * is null (a guest who has never handshaken - today's flow) or when the
 * scoped key is unset AND the account is the guest slot's (a pre-phase guest
 * whose name still lives under the legacy key). A wallet-bound account whose
 * scoped key is unset gets "" - never another account's name.
 */
export function getNicknameFor(accountId: string | null): string {
  if (accountId === null) return getStoredNickname();
  const scoped = readKey(scopedNicknameKey(accountId));
  if (scoped !== null) return scoped;
  return accountId === getStoredAccountId() ? getStoredNickname() : "";
}

/** Writes the scoped key when an accountId is known, else the legacy global key (the brand-new-guest flow). */
export function setNicknameFor(accountId: string | null, value: string): void {
  if (accountId === null) {
    setStoredNickname(value);
    return;
  }
  writeKey(scopedNicknameKey(accountId), value);
}

/**
 * Moves the legacy global nickname to `accountId`'s scoped key (spec §4.1's
 * migration, decided by lib/session.ts's `routeHelloAck`): the guest-slot
 * account just turned out wallet-bound, so its name must vanish from the
 * guest namespace along with the rest of the account - a later pure guest
 * starts clean. The scoped key wins if it was already written.
 */
export function migrateLegacyNicknameTo(accountId: string): void {
  const legacy = readKey(NICKNAME_KEY);
  if (legacy === null) return;
  if (readKey(scopedNicknameKey(accountId)) === null && legacy.trim().length > 0) {
    writeKey(scopedNicknameKey(accountId), legacy);
  }
  removeKey(NICKNAME_KEY);
}

/**
 * The player's own board from their most recently FINISHED match (numbers,
 * row-major, plus which of those numbers were marked) - purely a cache so
 * /clubhouse's composer can offer "Attach board" (docs/social-growth.mdx) even
 * though Clubhouse (née Plaza) itself never sees room/match state. Written by /play/match (see
 * lib/matchShare.ts's `boardAttachmentFrom`) once a match reaches
 * `MatchView.status === "finished"`; read by app/clubhouse/page.tsx. Not
 * identity-scoped (same caveat as nickname above) - single browser tab,
 * single "last board", overwritten every time a match finishes.
 */
export interface StoredBoard {
  readonly numbers: readonly number[];
  readonly marked: readonly number[];
}

export function getStoredLastBoard(): StoredBoard | null {
  const raw = readKey(LAST_BOARD_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredBoard>;
    if (!Array.isArray(parsed.numbers)) return null;
    return { numbers: parsed.numbers, marked: Array.isArray(parsed.marked) ? parsed.marked : [] };
  } catch {
    return null;
  }
}

export function setStoredLastBoard(board: StoredBoard): void {
  writeKey(LAST_BOARD_KEY, JSON.stringify(board));
}

/**
 * This browser's Daily Challenge streak record (see lib/homeDashboard.ts's
 * `DailyPlayRecord`): the challenge date last completed here plus how many
 * consecutive days that made. Written by hooks/useDailyChallenge.ts once the
 * server accepts a play, read by the Home dashboard's Daily card.
 *
 * Local on purpose - the server keeps daily SCORES but not streaks yet
 * (docs/social-growth.mdx), so this is what this browser itself watched happen, not
 * an invented server figure. Same single-browser caveat as the nickname
 * above; it moves server-side the moment streaks do.
 */
function parseDailyRecord(raw: string): DailyPlayRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DailyPlayRecord>;
    if (typeof parsed.date !== "string" || typeof parsed.streak !== "number") return null;
    return { date: parsed.date, streak: parsed.streak };
  } catch {
    return null;
  }
}

/**
 * hooks/useDailyChallenge.ts feeds `getStoredDailyRecord` directly to
 * `useSyncExternalStore` as the snapshot getter, which compares consecutive
 * snapshots with `Object.is`. `JSON.parse` alone would build a fresh object
 * every call, so every render would look like a change and the store would
 * loop forever re-rendering `/` and `/daily` for any browser that already
 * has a record. This is the pure caching step behind that: same `raw` string
 * back-to-back returns the SAME object identity; a different `raw` (i.e. a
 * write through `setStoredDailyRecord`) computes and caches a new one.
 *
 * Factored out of `getStoredDailyRecord` so it can be unit-tested without a
 * real `window.localStorage` - this workspace's tests run under
 * `node --test`, where `window` is undefined and `readKey`/`writeKey` above
 * are no-ops, so the localStorage-backed functions can't be exercised
 * end-to-end there.
 */
let dailyRecordCache: { raw: string; parsed: DailyPlayRecord } | null = null;

export function cachedDailyRecordFromRaw(
  raw: string | null,
  parse: (raw: string) => DailyPlayRecord | null = parseDailyRecord,
): DailyPlayRecord | null {
  if (raw === null) {
    dailyRecordCache = null;
    return null;
  }
  if (dailyRecordCache !== null && dailyRecordCache.raw === raw) return dailyRecordCache.parsed;
  const parsed = parse(raw);
  dailyRecordCache = parsed !== null ? { raw, parsed } : null;
  return parsed;
}

export function getStoredDailyRecord(): DailyPlayRecord | null {
  return cachedDailyRecordFromRaw(readKey(DAILY_RECORD_KEY));
}

export function setStoredDailyRecord(record: DailyPlayRecord): void {
  const raw = JSON.stringify(record);
  writeKey(DAILY_RECORD_KEY, raw);
  // Prime the cache with the value just written, rather than merely
  // invalidating it - the next getStoredDailyRecord() (e.g. the re-render
  // useDailyChallenge.ts's `play` triggers via setResult) returns this exact
  // object without a redundant JSON.parse round-trip.
  dailyRecordCache = { raw, parsed: record };
}

/** Id of the game announcement this browser closed; a new announcement shows again. */
export function getDismissedAnnouncement(): string | null {
  return readKey(DISMISSED_ANNOUNCEMENT_KEY);
}

export function setDismissedAnnouncement(id: string): void {
  writeKey(DISMISSED_ANNOUNCEMENT_KEY, id);
}

/**
 * Today's Daily Challenge play as this browser saw it: the board it was played
 * with and the server's result, so a reload shows the result instead of an
 * empty board that looks replayable. Tagged with the challenge date and the
 * account that played, and only handed back for that same pair.
 */
export interface StoredDailyResult {
  readonly date: string;
  readonly accountId: string | null;
  readonly board: readonly number[];
  readonly result: DailyPlayResponse;
}

export function getStoredDailyResult(date: string, accountId: string | null): StoredDailyResult | null {
  const raw = readKey(DAILY_RESULT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredDailyResult;
    return parsed.date === date && parsed.accountId === accountId && Array.isArray(parsed.board) ? parsed : null;
  } catch {
    return null;
  }
}

export function setStoredDailyResult(entry: StoredDailyResult): void {
  writeKey(DAILY_RESULT_KEY, JSON.stringify(entry));
}

/** A `?ref=` code waiting to be claimed once this browser has an account (lib/referral.ts). The first link wins. */
export function getPendingReferral(): string | null {
  return readKey(PENDING_REFERRAL_KEY);
}

export function setPendingReferral(code: string): void {
  if (readKey(PENDING_REFERRAL_KEY) === null) writeKey(PENDING_REFERRAL_KEY, code);
}

export function clearPendingReferral(): void {
  removeKey(PENDING_REFERRAL_KEY);
}
