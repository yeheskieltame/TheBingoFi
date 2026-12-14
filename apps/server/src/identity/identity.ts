/**
 * Stable player identity: a token-based handshake (`identity:hello`, see
 * realtime/server.ts) so quest progress / leaderboard entries survive
 * across matches and reconnects - unlike the fresh `randomUUID()`
 * rooms.ts hands out on every `room:create`/`room:join` (that one is
 * unchanged and stays ephemeral on purpose - it's the per-room seat id used
 * for turn order and board redaction, see rooms.ts's `RoomPlayer.playerId`
 * and CLAUDE.md's turn-based rules). This module is the *stable* side: one
 * `players` row per real player/device, looked up by the sha256 hash of a
 * token only the client ever holds in the clear - see server/API.md's
 * "Identity" section for the full flow and why (the old behavior reset
 * quest progress on every match, since it was keyed on the ephemeral id).
 *
 * Two backends behind one interface (IdentityStore), chosen automatically
 * by db/pool.ts's `pool` presence, same pattern as api/questStore.ts,
 * api/dailyLeaderboard.ts, and plaza/plaza.ts:
 *  - in-memory: Maps, resets on restart - fine, since it's only ever
 *    selected when there's no Postgres to persist to anyway.
 *  - Postgres: the `players` table (db/migrations).
 *
 * The plaintext token is NEVER stored anywhere, only its sha256 hash
 * (`token_hash`) - see hashToken. A caller who only has the hash (e.g. by
 * reading the database directly) can never reconstruct a working token.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";
import { serverError } from "../errors.ts";

export interface IdentityHelloResult {
  readonly playerId: string;
  readonly token: string;
  /**
   * The wallet linked to this account (lowercase, see linkWallet), or null
   * when it is a guest account. Phase 17 (wallet-bound sessions): the
   * client cannot tell a guest session from a wallet-bound one without it,
   * and a wallet-bound session may only be presented while that wallet is
   * connected - see server/API.md's "Wallet login (sessions)" section.
   */
  readonly wallet: string | null;
}

export interface IdentityStore {
  /**
   * Looks up `token` by its sha256 hash and, if found, returns the SAME
   * `playerId`/`token` back (never rotates the token - a client that
   * already has a working token keeps using it forever) and touches
   * `last_seen_at`. If `token` is absent, unknown, or expired-in-spirit
   * (there's no TTL - a lost token just means a lost identity), creates a
   * brand-new player (`randomUUID()` id, a fresh 32-byte random token) and
   * returns that instead - this path never throws; an unrecognized token is
   * not an error, just "start a new identity" (see server/API.md).
   */
  hello(token?: string): Promise<IdentityHelloResult>;
  /**
   * Links `wallet` (already-lowercased, see realtime/server.ts's
   * `wallet:link`) to `playerId`. Throws WALLET_ALREADY_LINKED if `wallet`
   * belongs to a DIFFERENT player ("one wallet = one account") and
   * ACCOUNT_ALREADY_LINKED if `playerId` already has a DIFFERENT wallet - a
   * link is permanent, so a stolen token can never re-bind the account.
   * Re-linking the SAME pair is a no-op success (idempotent).
   */
  linkWallet(playerId: string, wallet: string): Promise<void>;
  /**
   * Signs in to the account linked to `wallet` (already-lowercased, see
   * realtime/server.ts's `wallet:login`) - the recovery path for a device
   * that has no token at all, proven by a wallet signature rather than by
   * possession of a token. ROTATES the account's token: a fresh 32-byte one
   * is generated and its hash REPLACES the stored one, so every token
   * issued to this account earlier is dead (one live bearer token per
   * account - deliberate, it makes every login a revocation). Throws
   * WALLET_NO_ACCOUNT when no account is linked to `wallet` - unlike
   * hello(), this never silently creates one, since the caller asked for a
   * SPECIFIC existing account.
   */
  loginByWallet(wallet: string): Promise<IdentityHelloResult>;
  /** The wallet linked to `playerId` (lowercase), or null for a guest or unknown id. Read-only. */
  walletOf(playerId: string): Promise<string | null>;
  /** When the account was created (players.created_at), or undefined for an unknown id. Read-only. */
  createdAt(playerId: string): Promise<Date | undefined>;
  /** Qualifying matches toward established status (players.established_matches, ./established.ts); 0 for an unknown id. */
  establishedMatches(playerId: string): Promise<number>;
  /** Counts one qualifying match (realtime/matchEnd.ts). */
  addEstablishedMatch(playerId: string): Promise<void>;
  /** The account linked to `wallet` (lowercase) and its nickname, for the public profile. Read-only; the id never leaves the server. */
  accountByWallet(wallet: string): Promise<{ readonly playerId: string; readonly nickname: string | null } | undefined>;
  /**
   * Whether ANY account is linked to `wallet` (already-lowercased). A pure
   * probe with no side effects - it exists so a client can decide whether
   * to offer `wallet:login` at all before prompting for a signature (see
   * api/http.ts's GET /wallet/:address). Deliberately boolean: it never
   * reveals WHICH account.
   */
  isWalletLinked(wallet: string): Promise<boolean>;
  /**
   * The account `token` belongs to, or undefined. Read-only: unlike hello() it
   * never creates an account or touches last_seen_at (HTTP bearer auth, see
   * api/http.ts's daily routes).
   */
  resolveToken(token: string): Promise<{ readonly playerId: string; readonly wallet: string | null } | undefined>;
  /**
   * Whether the back office banned this account (players.banned_at). A banned
   * account may still say hello, but can't play, chat or earn Bingo Points.
   * The Postgres answer is cached up to BAN_CACHE_MS; the back office's ban
   * and unban drop it at once (forgetBan).
   */
  isBanned(playerId: string): Promise<boolean>;
  /**
   * The name to show for `requested`, the nickname a client sent: the
   * account's own name when a back office rename pinned it
   * (players.nickname_pinned), else `requested`. With `remember` (default)
   * and an already validated `requested`, also stores it as the account's
   * name when it has none yet, so the back office can find a player who
   * never finished a match.
   */
  nicknameFor(playerId: string, requested: string, remember?: boolean): Promise<string>;
  /**
   * The name stored for the account (players.nickname: the last one it
   * finished a match under, a pinned one, or the first it took a seat with),
   * or null. Outlives a restart, unlike the realtime layer's seat names.
   */
  storedNickname(playerId: string): Promise<string | null>;
}

/** How long a Postgres ban lookup is reused; ban and unban in this process skip it (forgetBan). */
export const BAN_CACHE_MS = 30_000;
const BAN_CACHE_MAX_ENTRIES = 10_000;

/** One per process: every Postgres identity store reads the same `players` table. */
const banCache = new Map<string, { readonly banned: boolean; readonly expiresAt: number }>();

/** Drops a cached ban lookup, so a back office ban or unban applies to the next request. */
export function forgetBan(playerId: string): void {
  banCache.delete(playerId);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

// -- in-memory ------------------------------------------------------------

interface PlayerRecord {
  readonly id: string;
  /** Mutable: loginByWallet rotates it (and re-keys `byTokenHash` with it). */
  tokenHash: string;
  wallet?: string;
  readonly createdAt: number;
  lastSeenAt: number;
  /** The first name nicknameFor remembered, like players.nickname. */
  nickname?: string;
  /** Like players.established_matches. */
  establishedMatches?: number;
}

function createInMemoryIdentityStore(): IdentityStore {
  const byTokenHash = new Map<string, PlayerRecord>();
  const byId = new Map<string, PlayerRecord>();
  const playerIdByWallet = new Map<string, string>();

  return {
    async hello(token) {
      if (token) {
        const existing = byTokenHash.get(hashToken(token));
        if (existing) {
          existing.lastSeenAt = Date.now();
          return { playerId: existing.id, token, wallet: existing.wallet ?? null };
        }
      }

      const newToken = generateToken();
      const now = Date.now();
      const record: PlayerRecord = {
        id: randomUUID(),
        tokenHash: hashToken(newToken),
        createdAt: now,
        lastSeenAt: now,
      };
      byTokenHash.set(record.tokenHash, record);
      byId.set(record.id, record);
      // A brand-new account is always a guest: nothing can be linked to it yet.
      return { playerId: record.id, token: newToken, wallet: null };
    },

    async linkWallet(playerId, wallet) {
      const record = byId.get(playerId);
      if (!record) throw serverError("UNKNOWN_PLAYER", `Unknown player ${playerId}`);

      if (record.wallet && record.wallet !== wallet) {
        throw serverError("ACCOUNT_ALREADY_LINKED", "Account is already linked to a different wallet");
      }
      const owner = playerIdByWallet.get(wallet);
      if (owner && owner !== playerId) {
        throw serverError("WALLET_ALREADY_LINKED", "Wallet is already linked to another account");
      }

      record.wallet = wallet;
      playerIdByWallet.set(wallet, playerId);
    },

    async loginByWallet(wallet) {
      const playerId = playerIdByWallet.get(wallet);
      const record = playerId === undefined ? undefined : byId.get(playerId);
      if (!record) throw serverError("WALLET_NO_ACCOUNT", `No account is linked to ${wallet}`);

      // Rotation: the record is re-keyed under the NEW hash and the old key
      // dropped, so the previous token stops resolving entirely (a hello()
      // with it mints a brand-new guest account instead of resuming this
      // one) - the in-memory equivalent of overwriting players.token_hash.
      const newToken = generateToken();
      byTokenHash.delete(record.tokenHash);
      record.tokenHash = hashToken(newToken);
      byTokenHash.set(record.tokenHash, record);
      record.lastSeenAt = Date.now();
      return { playerId: record.id, token: newToken, wallet };
    },

    async walletOf(playerId) {
      return byId.get(playerId)?.wallet ?? null;
    },

    async createdAt(playerId) {
      const record = byId.get(playerId);
      return record ? new Date(record.createdAt) : undefined;
    },

    async establishedMatches(playerId) {
      return byId.get(playerId)?.establishedMatches ?? 0;
    },

    async addEstablishedMatch(playerId) {
      const record = byId.get(playerId);
      if (record) record.establishedMatches = (record.establishedMatches ?? 0) + 1;
    },

    async accountByWallet(wallet) {
      const playerId = playerIdByWallet.get(wallet);
      return playerId ? { playerId, nickname: null } : undefined;
    },

    async isWalletLinked(wallet) {
      return playerIdByWallet.has(wallet);
    },

    async resolveToken(token) {
      const record = byTokenHash.get(hashToken(token));
      return record ? { playerId: record.id, wallet: record.wallet ?? null } : undefined;
    },

    // Bans are written by the back office, which only runs on Postgres.
    async isBanned() {
      return false;
    },

    // So are renames; a first name is remembered, like Postgres does.
    async nicknameFor(playerId, requested, remember = true) {
      const record = byId.get(playerId);
      if (remember && record && record.nickname === undefined) record.nickname = requested;
      return requested;
    },

    async storedNickname(playerId) {
      return byId.get(playerId)?.nickname ?? null;
    },
  };
}

// -- postgres ---------------------------------------------------------------

const PG_UNIQUE_VIOLATION = "23505";

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION;
}

function createPostgresIdentityStore(pg: Pool): IdentityStore {
  return {
    async hello(token) {
      if (token) {
        const found = await pg.query<{ id: string; wallet: string | null }>(
          `UPDATE players SET last_seen_at = now() WHERE token_hash = $1 RETURNING id, wallet`,
          [hashToken(token)],
        );
        if (found.rows.length > 0) return { playerId: found.rows[0]!.id, token, wallet: found.rows[0]!.wallet };
      }

      const newToken = generateToken();
      const id = randomUUID();
      await pg.query(`INSERT INTO players (id, token_hash) VALUES ($1, $2)`, [id, hashToken(newToken)]);
      // `wallet` is left NULL by the INSERT above - a brand-new account is
      // always a guest.
      return { playerId: id, token: newToken, wallet: null };
    },

    async linkWallet(playerId, wallet) {
      let linked: boolean;
      try {
        // The guard makes a link permanent: an account with a different wallet matches no row.
        const result = await pg.query(
          `UPDATE players SET wallet = $1 WHERE id = $2 AND (wallet IS NULL OR wallet = $1)`,
          [wallet, playerId],
        );
        linked = (result.rowCount ?? 0) > 0;
      } catch (err) {
        if (isUniqueViolation(err))
          throw serverError("WALLET_ALREADY_LINKED", "Wallet is already linked to another account");
        throw err;
      }
      if (linked) return;
      const exists = await pg.query(`SELECT 1 FROM players WHERE id = $1`, [playerId]);
      if (exists.rows.length === 0) throw serverError("UNKNOWN_PLAYER", `Unknown player ${playerId}`);
      throw serverError("ACCOUNT_ALREADY_LINKED", "Account is already linked to a different wallet");
    },

    async loginByWallet(wallet) {
      const newToken = generateToken();
      // One statement does the whole rotation: `players.wallet` is UNIQUE
      // (db/migrations), so this matches at most one row, and overwriting
      // token_hash in the same UPDATE means there is never a window where
      // the account has two live tokens.
      const rotated = await pg.query<{ id: string }>(
        `UPDATE players SET token_hash = $2, last_seen_at = now() WHERE wallet = $1 RETURNING id`,
        [wallet, hashToken(newToken)],
      );
      if (rotated.rows.length === 0) throw serverError("WALLET_NO_ACCOUNT", `No account is linked to ${wallet}`);
      return { playerId: rotated.rows[0]!.id, token: newToken, wallet };
    },

    async walletOf(playerId) {
      const found = await pg.query<{ wallet: string | null }>(`SELECT wallet FROM players WHERE id = $1`, [playerId]);
      return found.rows[0]?.wallet ?? null;
    },

    async createdAt(playerId) {
      const found = await pg.query<{ created_at: Date }>(`SELECT created_at FROM players WHERE id = $1`, [playerId]);
      return found.rows[0]?.created_at;
    },

    async establishedMatches(playerId) {
      const found = await pg.query<{ established_matches: number }>(
        `SELECT established_matches FROM players WHERE id = $1`,
        [playerId],
      );
      return found.rows[0]?.established_matches ?? 0;
    },

    async addEstablishedMatch(playerId) {
      await pg.query(`UPDATE players SET established_matches = established_matches + 1 WHERE id = $1`, [playerId]);
    },

    async accountByWallet(wallet) {
      const found = await pg.query<{ id: string; nickname: string | null }>(
        `SELECT id, nickname FROM players WHERE wallet = $1`,
        [wallet],
      );
      const row = found.rows[0];
      return row ? { playerId: row.id, nickname: row.nickname } : undefined;
    },

    async isWalletLinked(wallet) {
      const found = await pg.query(`SELECT 1 FROM players WHERE wallet = $1`, [wallet]);
      return found.rows.length > 0;
    },

    async resolveToken(token) {
      const found = await pg.query<{ id: string; wallet: string | null }>(
        `SELECT id, wallet FROM players WHERE token_hash = $1`,
        [hashToken(token)],
      );
      const row = found.rows[0];
      return row ? { playerId: row.id, wallet: row.wallet } : undefined;
    },

    async isBanned(playerId) {
      const now = Date.now();
      const cached = banCache.get(playerId);
      if (cached && cached.expiresAt > now) return cached.banned;
      const found = await pg.query<{ banned: boolean }>(
        `SELECT banned_at IS NOT NULL AS banned FROM players WHERE id = $1`,
        [playerId],
      );
      const banned = found.rows[0]?.banned ?? false;
      if (banCache.size >= BAN_CACHE_MAX_ENTRIES) banCache.clear(); // crude bound; a miss is one cheap query
      banCache.set(playerId, { banned, expiresAt: now + BAN_CACHE_MS });
      return banned;
    },

    async nicknameFor(playerId, requested, remember = true) {
      const { rows } = await pg.query<{ nickname: string | null; nickname_pinned: boolean }>(
        `SELECT nickname, nickname_pinned FROM players WHERE id = $1`,
        [playerId],
      );
      const row = rows[0];
      if (row?.nickname_pinned && row.nickname !== null) return row.nickname;
      if (remember && row && row.nickname === null) {
        // Best effort: a name the back office can't search for is no reason to refuse a seat.
        await pg
          .query(`UPDATE players SET nickname = $2 WHERE id = $1 AND nickname IS NULL`, [playerId, requested])
          .catch((err: unknown) => console.error("[identity] storing a first nickname failed:", err));
      }
      return requested;
    },

    async storedNickname(playerId) {
      const { rows } = await pg.query<{ nickname: string | null }>(`SELECT nickname FROM players WHERE id = $1`, [
        playerId,
      ]);
      return rows[0]?.nickname ?? null;
    },
  };
}

// -- factory ------------------------------------------------------------

/** Picks the Postgres-backed store when `pg` (default: db/pool.ts's module-level pool) is set, else the in-memory one. */
export function createIdentityStore(pg: Pool | undefined = defaultPool): IdentityStore {
  return pg ? createPostgresIdentityStore(pg) : createInMemoryIdentityStore();
}
