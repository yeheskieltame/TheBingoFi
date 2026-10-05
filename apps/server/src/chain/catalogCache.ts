/**
 * Shared in-memory cache of the SkillRegistry catalog, used by loadout:set,
 * match start and GET /metadata/:id.json alike (see ./skillService.ts).
 *
 * - TTL: a snapshot younger than `ttlMs` is served without any RPC.
 * - Single-flight: concurrent refreshes share one fetch.
 * - Failures are never cached: the next call retries. While a previous
 *   snapshot exists it keeps being served; with none, the call throws
 *   CHAIN_UNAVAILABLE.
 * - Unknown ids: a lookup that misses refreshes once, but only when the
 *   snapshot is older than `unknownIdTtlMs`. A fresh snapshot is trusted for
 *   "not registered", so random ids cost at most one refresh per window.
 *
 * Snapshots store effectType already decoded (see ./effectType.ts).
 */

import { serverError } from "../errors.ts";
import { decodeEffectType } from "./effectType.ts";
import type { SkillDef } from "./reader.ts";

export const CATALOG_TTL_MS = 60_000;
export const UNKNOWN_ID_TTL_MS = 10_000;

export interface CatalogCacheOptions {
  readonly fetchCatalog: () => Promise<readonly SkillDef[]>;
  readonly ttlMs?: number;
  readonly unknownIdTtlMs?: number;
  readonly now?: () => number;
  readonly log?: (message: string, err: unknown) => void;
}

export interface CatalogCache {
  /**
   * The catalog by skillId, after giving every id in `ids` a chance to be
   * found (see the unknown-id rule above). An id absent from the result is
   * not registered. Throws CHAIN_UNAVAILABLE when the chain can't answer.
   */
  lookup(ids: readonly number[]): Promise<ReadonlyMap<number, SkillDef>>;
}

interface Snapshot {
  readonly byId: ReadonlyMap<number, SkillDef>;
  readonly fetchedAt: number;
}

export function chainUnavailable(): Error {
  return serverError("CHAIN_UNAVAILABLE", "Chain is unreachable - try again shortly");
}

export function createCatalogCache(opts: CatalogCacheOptions): CatalogCache {
  const ttlMs = opts.ttlMs ?? CATALOG_TTL_MS;
  const unknownIdTtlMs = opts.unknownIdTtlMs ?? UNKNOWN_ID_TTL_MS;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((message, err) => console.warn(message, err));

  let snapshot: Snapshot | undefined;
  let inflight: Promise<Snapshot> | undefined;

  function refresh(): Promise<Snapshot> {
    inflight ??= Promise.resolve()
      .then(() => opts.fetchCatalog())
      .then((defs) => {
        const byId = new Map(
          defs.map((def) => [def.skillId, { ...def, effectType: decodeEffectType(def.effectType) }]),
        );
        snapshot = { byId, fetchedAt: now() };
        return snapshot;
      })
      .finally(() => {
        inflight = undefined;
      });
    return inflight;
  }

  const missing = (s: Snapshot, ids: readonly number[]): boolean => ids.some((id) => !s.byId.has(id));

  return {
    async lookup(ids) {
      const cached = snapshot;
      if (cached) {
        const age = now() - cached.fetchedAt;
        if (age < ttlMs && (age < unknownIdTtlMs || !missing(cached, ids))) return cached.byId;
      }
      try {
        return (await refresh()).byId;
      } catch (err) {
        log("[chain] catalog refresh failed:", err);
        // The last good snapshot still answers, unless it lacks a requested id.
        if (cached && !missing(cached, ids)) return cached.byId;
        throw chainUnavailable();
      }
    },
  };
}
