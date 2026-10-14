/**
 * Cosmetics earned in play - a quest's reward.cosmeticId (the Bot Lv10
 * badge, the weekly champion frame). Off-chain, non-tradeable and kept for
 * good once granted; GET /profile/:address shows them. Same `playerId`
 * (stable accountId) and two-backend switch as ./progressionStore.ts.
 *
 * // ponytail: in-memory backend resets on restart - same caveat as questStore.ts.
 */
import type { Pool } from "pg";

import { pool as defaultPool } from "../db/pool.ts";

export interface CosmeticStore {
  /** Grants `cosmeticId` to the account; granting one it already has is a no-op. */
  grant(playerId: string, cosmeticId: string): Promise<void>;
  /** The account's cosmetic ids, oldest first. */
  list(playerId: string): Promise<string[]>;
}

function createInMemoryCosmeticStore(): CosmeticStore {
  const byPlayer = new Map<string, string[]>();
  return {
    async grant(playerId, cosmeticId) {
      const owned = byPlayer.get(playerId) ?? [];
      if (!owned.includes(cosmeticId)) byPlayer.set(playerId, [...owned, cosmeticId]);
    },
    async list(playerId) {
      return byPlayer.get(playerId) ?? [];
    },
  };
}

function createPostgresCosmeticStore(pg: Pool): CosmeticStore {
  return {
    async grant(playerId, cosmeticId) {
      await pg.query(`INSERT INTO player_cosmetics (account_id, cosmetic_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
        playerId,
        cosmeticId,
      ]);
    },
    async list(playerId) {
      const { rows } = await pg.query<{ cosmetic_id: string }>(
        `SELECT cosmetic_id FROM player_cosmetics WHERE account_id = $1 ORDER BY granted_at, cosmetic_id`,
        [playerId],
      );
      return rows.map((row) => row.cosmetic_id);
    },
  };
}

/** Postgres when `pg` (default: db/pool.ts's pool) is set, else in-memory. */
export function createCosmeticStore(pg: Pool | undefined = defaultPool): CosmeticStore {
  return pg ? createPostgresCosmeticStore(pg) : createInMemoryCosmeticStore();
}

const store = createCosmeticStore();

export function grantCosmetic(playerId: string, cosmeticId: string): Promise<void> {
  return store.grant(playerId, cosmeticId);
}

export function listCosmetics(playerId: string): Promise<string[]> {
  return store.list(playerId);
}
