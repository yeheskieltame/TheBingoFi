/**
 * Read-only chain reader: skill catalog + ownership checks, used to verify a
 * player's loadout against what they actually own on-chain (CLAUDE.md: "skill
 * ownership is verified at matchmaking through a read-only RPC/indexer").
 * This module never writes to chain - every function here only ever calls
 * `readContract`.
 *
 * `client` is a thin structural interface rather than viem's full
 * PublicClient, so unit tests can pass a plain `{ readContract: stub }`
 * mock without spinning up a real chain (see reader.test.ts). A real
 * PublicClient (see ./config.ts's createChainClient) also satisfies it,
 * since it has a superset of that shape.
 *
 * Fetching (getCatalog/getOwnedSkillIds) is kept separate from the pure
 * verifyLoadoutPure decision logic so the interesting rules - max 2 skills,
 * ownership, the registry's `active` flag, implemented effectTypes,
 * per-effectType maxPerLoadout - can be unit tested with plain data. Caching
 * and the loadout:set / match-start entry points live in ./skillService.ts.
 */

import type { Address } from "viem";

import { skillCollectionAbi, skillRegistryAbi } from "@thebingofi/chain";
import { CELL_SWAP, DOUBLE_CALL, GHOST_CALL, NULLIFY, WILD_DAUB } from "@thebingofi/engine";
import type { LoadoutFailureCode } from "@thebingofi/protocol";

import { decodeEffectType } from "./effectType.ts";

/** Max skills allowed in a loadout - CLAUDE.md's "At most 2 skills per loadout". */
export const MAX_LOADOUT_SIZE = 2;

/** effectTypes the engine actually implements; a registry entry with any other effectType can't be equipped. */
export const IMPLEMENTED_EFFECT_TYPES: ReadonlySet<string> = new Set([
  WILD_DAUB,
  DOUBLE_CALL,
  GHOST_CALL,
  CELL_SWAP,
  NULLIFY,
]);

/** The minimal read surface reader.ts needs - a real viem PublicClient satisfies this. */
export interface ChainReadClient {
  readContract(args: {
    readonly address: Address;
    readonly abi: readonly unknown[];
    readonly functionName: string;
    readonly args?: readonly unknown[];
  }): Promise<unknown>;
}

/** Normalized SkillDef - mirrors contracts/src/SkillRegistry.sol's `struct SkillDef`. */
export interface SkillDef {
  readonly skillId: number;
  readonly effectType: string;
  /** 0 skill (equippable), 1 skin (cosmetic, never in a loadout) - SkillRegistry.KIND_*. */
  readonly kind: number;
  readonly charges: number;
  readonly maxPerLoadout: number;
  readonly rarity: number;
  readonly active: boolean;
}

export const KIND_SKILL = 0;

/** Shape decoded off-chain for `getSkill` before normalization - see toSkillDef. */
interface RawSkillDef {
  readonly effectType: string;
  readonly kind: bigint | number;
  readonly charges: bigint | number;
  readonly maxPerLoadout: bigint | number;
  readonly rarity: bigint | number;
  readonly active: boolean;
}

/**
 * Normalizes a raw getSkill struct into SkillDef. viem's ABI decoding maps
 * Solidity uintN outputs to either `number` or `bigint` depending on width;
 * `Number(...)` handles both uniformly, which is safe here since skill ids/
 * charges/rarity are all small values in practice (well under
 * Number.MAX_SAFE_INTEGER).
 */
function toSkillDef(skillId: number, raw: RawSkillDef): SkillDef {
  return {
    skillId,
    effectType: raw.effectType,
    kind: Number(raw.kind),
    charges: Number(raw.charges),
    maxPerLoadout: Number(raw.maxPerLoadout),
    rarity: Number(raw.rarity),
    active: raw.active,
  };
}

/** Every SkillDef registered in SkillRegistry at `registryAddress`, ids 1..nextSkillId-1. */
export async function getCatalog(client: ChainReadClient, registryAddress: Address): Promise<SkillDef[]> {
  const nextId = Number(
    (await client.readContract({
      address: registryAddress,
      abi: skillRegistryAbi,
      functionName: "nextSkillId",
    })) as bigint | number,
  );

  const ids = Array.from({ length: Math.max(0, nextId - 1) }, (_, index) => index + 1);

  return Promise.all(
    ids.map(async (id) => {
      const raw = (await client.readContract({
        address: registryAddress,
        abi: skillRegistryAbi,
        functionName: "getSkill",
        args: [BigInt(id)],
      })) as RawSkillDef;
      // The v2 struct carries no id: the registry key is the id.
      return toSkillDef(id, raw);
    }),
  );
}

/** Subset of `skillIds` that `owner` holds at least 1 of, via SkillCollection.balanceOfBatch. */
export async function getOwnedSkillIds(
  client: ChainReadClient,
  collectionAddress: Address,
  owner: Address,
  skillIds: readonly number[],
): Promise<number[]> {
  if (skillIds.length === 0) return [];

  const balances = (await client.readContract({
    address: collectionAddress,
    abi: skillCollectionAbi,
    functionName: "balanceOfBatch",
    args: [skillIds.map(() => owner), skillIds.map((id) => BigInt(id))],
  })) as readonly (bigint | number)[];

  return skillIds.filter((_, index) => BigInt(balances[index] ?? 0) > 0n);
}

/**
 * Outcome of a loadout check. The failure branch carries a stable
 * `LoadoutFailureCode` next to the English `reason`, so callers
 * (realtime/server.ts's loadout:set) branch on the code and never on the
 * wording - `reason` is a developer/log diagnostic and explicitly NOT a
 * stable API (see packages/protocol/src/errors.ts). Not-owned is the one
 * failure a player acts on differently ("go get that skill"), so it gets
 * LOADOUT_NOT_OWNED; every other rule violation is LOADOUT_INVALID.
 */
export type LoadoutVerification =
  { readonly valid: true } | { readonly valid: false; readonly code: LoadoutFailureCode; readonly reason: string };

/**
 * The rules that need only the catalog (no ownership read):
 *  1. at most MAX_LOADOUT_SIZE skills,
 *  2. every skill exists, is `active`, and has an effectType the engine implements,
 *  3. per effectType, the count stays within the smallest `maxPerLoadout` of the
 *     skills carrying it - two skin variants of one effect share one limit.
 * effectType may be raw bytes32 or already decoded.
 */
export function verifyCatalogRules(
  catalogById: ReadonlyMap<number, SkillDef>,
  loadout: readonly number[],
): LoadoutVerification {
  if (loadout.length > MAX_LOADOUT_SIZE) {
    return {
      valid: false,
      code: "LOADOUT_INVALID",
      reason: `Loadout can contain at most ${MAX_LOADOUT_SIZE} skills, got ${loadout.length}`,
    };
  }

  const perEffect = new Map<string, { count: number; limit: number }>();
  for (const id of loadout) {
    const def = catalogById.get(id);
    if (!def) return { valid: false, code: "LOADOUT_INVALID", reason: `Skill ${id} does not exist in the registry` };
    if (!def.active) return { valid: false, code: "LOADOUT_INVALID", reason: `Skill ${id} is not active` };
    if (def.kind !== KIND_SKILL) return { valid: false, code: "LOADOUT_INVALID", reason: `Token ${id} is a skin` };
    const effectType = decodeEffectType(def.effectType);
    if (!IMPLEMENTED_EFFECT_TYPES.has(effectType)) {
      return { valid: false, code: "LOADOUT_INVALID", reason: `Skill ${id} has an unsupported effect "${effectType}"` };
    }
    const entry = perEffect.get(effectType);
    perEffect.set(effectType, {
      count: (entry?.count ?? 0) + 1,
      limit: Math.min(entry?.limit ?? Infinity, def.maxPerLoadout),
    });
  }

  for (const [effectType, { count, limit }] of perEffect) {
    if (count > limit) {
      return {
        valid: false,
        code: "LOADOUT_INVALID",
        reason: `${effectType} appears ${count}x, exceeding its maxPerLoadout (${limit})`,
      };
    }
  }

  return { valid: true };
}

/** verifyCatalogRules, then every distinct skill must be owned. */
export function verifyLoadoutPure(
  catalogById: ReadonlyMap<number, SkillDef>,
  ownedIds: ReadonlySet<number>,
  loadout: readonly number[],
): LoadoutVerification {
  const rules = verifyCatalogRules(catalogById, loadout);
  if (!rules.valid) return rules;
  for (const id of new Set(loadout)) {
    if (!ownedIds.has(id)) {
      return { valid: false, code: "LOADOUT_NOT_OWNED", reason: `Skill ${id} is not owned by this address` };
    }
  }
  return { valid: true };
}
