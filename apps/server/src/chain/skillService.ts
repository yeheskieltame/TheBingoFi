/**
 * The three chain-backed entry points the server wires in (see index.ts),
 * sharing ONE catalog cache (./catalogCache.ts):
 *  - verifyLoadout: loadout:set (catalog rules, then a fresh ownership read).
 *  - resolveLoadout: match start. Re-checks ownership with a fresh
 *    balanceOfBatch and keeps only skills still owned, active and implemented.
 *    Never throws: if the chain can't answer, the player starts without skills.
 *  - getSkill: GET /metadata/:id.json.
 * Ownership is never cached. RPC failures surface as CHAIN_UNAVAILABLE.
 */

import type { SkillInstance } from "@thebingofi/engine";
import type { Address } from "viem";

import { chainUnavailable, createCatalogCache, type CatalogCache } from "./catalogCache.ts";
import { getSkillMeta } from "../liveops/liveOps.ts";
import { decodeEffectType } from "./effectType.ts";
import {
  getCatalog,
  getOwnedSkillIds,
  IMPLEMENTED_EFFECT_TYPES,
  MAX_LOADOUT_SIZE,
  verifyCatalogRules,
  verifyLoadoutPure,
  type ChainReadClient,
  type LoadoutVerification,
  type SkillDef,
} from "./reader.ts";

export interface SkillServiceAddresses {
  readonly registryAddress: Address;
  readonly collectionAddress: Address;
}

export interface SkillServiceOptions {
  readonly client: ChainReadClient;
  readonly addresses: SkillServiceAddresses;
  /** Defaults to a catalog cache over `client` with the default TTLs. */
  readonly catalog?: CatalogCache;
  readonly log?: (message: string, detail: unknown) => void;
}

/** Plain closures (no `this`), safe to pass around detached. */
export interface SkillService {
  readonly verifyLoadout: (owner: string, skillIds: readonly number[]) => Promise<LoadoutVerification>;
  readonly resolveLoadout: (wallet: Address | undefined, skillIds: readonly number[]) => Promise<SkillInstance[]>;
  readonly getSkill: (skillId: number) => Promise<SkillDef | undefined>;
}

export function createSkillService(opts: SkillServiceOptions): SkillService {
  const { client, addresses } = opts;
  const log = opts.log ?? ((message, detail) => console.warn(message, detail));
  const catalog =
    opts.catalog ?? createCatalogCache({ fetchCatalog: () => getCatalog(client, addresses.registryAddress), log });

  async function ownedSet(owner: Address, ids: readonly number[]): Promise<ReadonlySet<number>> {
    try {
      return new Set(await getOwnedSkillIds(client, addresses.collectionAddress, owner, ids));
    } catch (err) {
      log("[chain] ownership read failed:", err);
      throw chainUnavailable();
    }
  }

  return {
    async verifyLoadout(owner, skillIds) {
      if (skillIds.length === 0) return { valid: true };
      // Size rule only - no reads for an oversized loadout.
      if (skillIds.length > MAX_LOADOUT_SIZE) return verifyCatalogRules(new Map(), skillIds);
      const unique = [...new Set(skillIds)];
      const byId = await catalog.lookup(unique);
      const rules = verifyCatalogRules(byId, skillIds);
      if (!rules.valid) return rules;
      return verifyLoadoutPure(byId, await ownedSet(owner as Address, unique), skillIds);
    },

    async resolveLoadout(wallet, skillIds) {
      if (!wallet || skillIds.length === 0) return [];
      try {
        const unique = [...new Set(skillIds)];
        const [byId, owned] = await Promise.all([catalog.lookup(unique), ownedSet(wallet, unique)]);
        const perEffect = new Map<string, number>();
        const instances: SkillInstance[] = [];
        for (const id of skillIds) {
          const def = byId.get(id);
          const effectType = def ? decodeEffectType(def.effectType) : "";
          const used = perEffect.get(effectType) ?? 0;
          if (
            !def ||
            !def.active ||
            !owned.has(id) ||
            !IMPLEMENTED_EFFECT_TYPES.has(effectType) ||
            used >= def.maxPerLoadout
          ) {
            log("[chain] skill dropped at match start:", { wallet, skillId: id });
            continue;
          }
          perEffect.set(effectType, used + 1);
          // The card's number (admin "featured number") is what the effect acts on; unset = the starter default.
          const number = getSkillMeta(id)?.featuredNumber ?? undefined;
          instances.push({ effectType, chargesLeft: def.charges, ...(number ? { number } : {}) });
        }
        return instances;
      } catch (err) {
        log("[chain] match starts without skills:", err);
        return [];
      }
    },

    async getSkill(skillId) {
      return (await catalog.lookup([skillId])).get(skillId);
    },
  };
}
