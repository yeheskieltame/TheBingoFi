/**
 * Referrals: every account has a short code (players.referral_code,
 * migration 005); a new account that arrives through `?ref=CODE` claims it
 * once (socket referral:claim). The referral QUALIFIES the first time the
 * referred account finishes a match with a wallet linked - guests are free to
 * mint, so a bare sign-up proves nothing. Qualifying emits `friend_referred`
 * for the referrer; what that pays is whatever quests the back office sets.
 *
 * Two backends behind one interface, like questStore.ts.
 * // ponytail: in-memory backend resets on restart; only Postgres persists.
 */
import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type { ReferralView } from "@thebingofi/protocol";

import { pool as defaultPool } from "../db/pool.ts";

/** A claim only counts for an account this young: an old account "joining through" a link would be farming. */
export const CLAIM_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type ClaimResult = "claimed" | "unknown_code" | "self" | "already_referred" | "too_old";

export interface ReferralStore {
  /** The account's code, creating it on first ask. */
  view(accountId: string): Promise<ReferralView>;
  /**
   * Claims `code` for a new account. `played`: the account already finished
   * a match, so the link didn't bring it in - "too_old", like an account past
   * CLAIM_WINDOW_MS. A claim that would close a referral cycle of any length
   * is "self".
   */
  claim(referredId: string, code: string, played?: boolean): Promise<ClaimResult>;
  /** Marks the account's referral qualified if it is pending; returns the referrer when it just qualified. */
  qualify(referredId: string): Promise<string | null>;
  /** Drops the account's referral if it is still pending; returns the referrer's code, to claim it for another account. */
  release(referredId: string): Promise<string | null>;
}

/**
 * Postgres serializes claims on this advisory lock, so two claims can't both
 * pass the cycle check (A claims B's code while B claims A's). The two-key
 * form lives apart from the single-key per-account locks of the points store.
 */
const CLAIM_LOCK = [0x5ef, 1] as const;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 8 characters, no 0/O/1/I. */
export function newReferralCode(): string {
  return [...randomBytes(8)].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

/** Codes are typed and pasted by people: case and stray spaces don't matter. */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function createInMemoryReferralStore(): ReferralStore {
  const codeByAccount = new Map<string, string>();
  const accountByCode = new Map<string, string>();
  const referrals = new Map<string, { referrerId: string; qualified: boolean }>();

  function codeFor(accountId: string): string {
    let code = codeByAccount.get(accountId);
    if (!code) {
      code = newReferralCode();
      codeByAccount.set(accountId, code);
      accountByCode.set(code, accountId);
    }
    return code;
  }

  return {
    async view(accountId) {
      const mine = [...referrals.values()].filter((r) => r.referrerId === accountId);
      return {
        code: codeFor(accountId),
        joined: mine.length,
        qualified: mine.filter((r) => r.qualified).length,
        referredBy: referrals.has(accountId),
      };
    },
    async claim(referredId, code, played = false) {
      const referrerId = accountByCode.get(normalizeCode(code));
      if (!referrerId) return "unknown_code";
      // Accounts referring each other in a ring would farm every quest: a cycle counts as self.
      for (let up: string | undefined = referrerId, seen = new Set<string>(); up && !seen.has(up);) {
        if (up === referredId) return "self";
        seen.add(up);
        up = referrals.get(up)?.referrerId;
      }
      if (played) return "too_old";
      if (referrals.has(referredId)) return "already_referred";
      referrals.set(referredId, { referrerId, qualified: false });
      return "claimed";
    },
    async qualify(referredId) {
      const referral = referrals.get(referredId);
      if (!referral || referral.qualified) return null;
      referral.qualified = true;
      return referral.referrerId;
    },
    async release(referredId) {
      const referral = referrals.get(referredId);
      if (!referral || referral.qualified) return null;
      referrals.delete(referredId);
      return codeByAccount.get(referral.referrerId) ?? null;
    },
  };
}

function createPostgresReferralStore(pg: Pool): ReferralStore {
  return {
    async view(accountId) {
      // Lazily minted; a unique-index collision (1 in ~10^12) just retries.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await pg.query(`UPDATE players SET referral_code = $2 WHERE id = $1 AND referral_code IS NULL`, [
            accountId,
            newReferralCode(),
          ]);
          break;
        } catch (err) {
          if ((err as { code?: string }).code !== "23505" || attempt === 2) throw err;
        }
      }
      const { rows } = await pg.query<{ code: string; joined: number; qualified: number; referred_by: boolean }>(
        `SELECT p.referral_code AS code,
                (SELECT count(*)::int FROM referrals WHERE referrer_id = p.id) AS joined,
                (SELECT count(*)::int FROM referrals WHERE referrer_id = p.id AND qualified_at IS NOT NULL) AS qualified,
                EXISTS (SELECT 1 FROM referrals WHERE referred_id = p.id) AS referred_by
         FROM players p WHERE p.id = $1`,
        [accountId],
      );
      // requireAccount resolved this id from a live token, so the row exists.
      const row = rows[0]!;
      return { code: row.code, joined: row.joined, qualified: row.qualified, referredBy: row.referred_by };
    },

    async claim(referredId, code, played = false) {
      const client = await pg.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock($1, $2)", [...CLAIM_LOCK]);
        const result = await claimLocked(client, referredId, normalizeCode(code), played);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async qualify(referredId) {
      const { rows } = await pg.query<{ referrer_id: string }>(
        `UPDATE referrals SET qualified_at = now()
         WHERE referred_id = $1 AND qualified_at IS NULL
         RETURNING referrer_id`,
        [referredId],
      );
      return rows[0]?.referrer_id ?? null;
    },

    async release(referredId) {
      const { rows } = await pg.query<{ code: string | null }>(
        `WITH gone AS (DELETE FROM referrals WHERE referred_id = $1 AND qualified_at IS NULL RETURNING referrer_id)
         SELECT p.referral_code AS code FROM gone JOIN players p ON p.id = gone.referrer_id`,
        [referredId],
      );
      return rows[0]?.code ?? null;
    },
  };
}

/** The claim's checks and insert; the caller holds CLAIM_LOCK, so no other claim interleaves. */
async function claimLocked(
  client: PoolClient,
  referredId: string,
  code: string,
  played: boolean,
): Promise<ClaimResult> {
  const { rows } = await client.query<{ id: string }>(`SELECT id FROM players WHERE referral_code = $1`, [code]);
  const referrerId = rows[0]?.id;
  if (!referrerId) return "unknown_code";
  // Accounts referring each other in a ring would farm every quest: a cycle counts as self.
  if (referrerId === referredId) return "self";
  // Walks up from the referrer; UNION drops repeats, so even a bad cycle already stored ends.
  const cycle = await client.query(
    `WITH RECURSIVE up(id) AS (
       SELECT referrer_id FROM referrals WHERE referred_id = $1
       UNION
       SELECT r.referrer_id FROM referrals r JOIN up ON r.referred_id = up.id
     )
     SELECT 1 FROM up WHERE id = $2 LIMIT 1`,
    [referrerId, referredId],
  );
  if (cycle.rowCount !== 0) return "self";
  if (played) return "too_old";
  const fresh = await client.query(`SELECT 1 FROM players WHERE id = $1 AND created_at > now() - $2::interval`, [
    referredId,
    `${CLAIM_WINDOW_MS} milliseconds`,
  ]);
  if (fresh.rowCount === 0) return "too_old";
  const inserted = await client.query(
    `INSERT INTO referrals (referred_id, referrer_id) VALUES ($1, $2) ON CONFLICT (referred_id) DO NOTHING`,
    [referredId, referrerId],
  );
  return inserted.rowCount === 1 ? "claimed" : "already_referred";
}

/** Postgres when `pg` (default: db/pool.ts's pool) is set, else in-memory. */
export function createReferralStore(pg: Pool | null | undefined = defaultPool): ReferralStore {
  return pg ? createPostgresReferralStore(pg) : createInMemoryReferralStore();
}
