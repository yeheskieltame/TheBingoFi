/**
 * SkillService against a fake ChainReadClient (no RPC). Covers loadout:set
 * verification, the match-start resolver (fresh ownership re-check, never
 * throws) and the metadata reader, all over one shared catalog cache.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { padHex, stringToHex, type Address } from "viem";
import { CELL_SWAP, DOUBLE_CALL, EngineError, GHOST_CALL, NULLIFY, WILD_DAUB } from "@thebingofi/engine";

import { createSkillService } from "./skillService.ts";
import type { ChainReadClient } from "./reader.ts";

const ADDRESSES = {
  registryAddress: "0x1111111111111111111111111111111111111111",
  collectionAddress: "0x2222222222222222222222222222222222222222",
} as const;
const WALLET: Address = "0x3333333333333333333333333333333333333333";

/** Exactly how a bytes32 effectType arrives over readContract via viem. */
function bytes32Of(s: string): string {
  return padHex(stringToHex(s), { size: 32, dir: "right" });
}

interface FakeSkill {
  readonly effectType: string;
  readonly charges?: number;
  readonly maxPerLoadout?: number;
  readonly active?: boolean;
}

/**
 * A mutable fake chain: `skills` by id (ids 1..n), `owned` ids for WALLET.
 * Counts reads per function so tests can assert what was (not) called.
 */
function fakeChain(skills: Record<number, FakeSkill>) {
  const state = { skills, owned: new Set<number>(), down: false };
  const reads: Record<string, number> = {};
  const client: ChainReadClient = {
    async readContract({ functionName, args }) {
      reads[functionName] = (reads[functionName] ?? 0) + 1;
      if (state.down) throw new Error("HTTP request failed: 429");
      if (functionName === "nextSkillId") return BigInt(Object.keys(state.skills).length + 1);
      if (functionName === "getSkill") {
        const id = Number(args![0]);
        const skill = state.skills[id]!;
        return {
          skillId: BigInt(id),
          effectType: bytes32Of(skill.effectType),
          charges: skill.charges ?? 1,
          cooldown: 0,
          maxPerLoadout: skill.maxPerLoadout ?? 1,
          rarity: 0,
          active: skill.active ?? true,
          metadataURI: "",
        };
      }
      if (functionName === "balanceOfBatch") {
        return (args![1] as bigint[]).map((id) => (state.owned.has(Number(id)) ? 1n : 0n));
      }
      throw new Error(`unexpected call to ${functionName}`);
    },
  };
  const service = createSkillService({ client, addresses: ADDRESSES, log: () => {} });
  return { state, reads, service };
}

const STARTERS: Record<number, FakeSkill> = {
  1: { effectType: "WILD_DAUB", charges: 2 },
  2: { effectType: "DOUBLE_CALL" },
  3: { effectType: "GHOST_CALL" },
  4: { effectType: "CELL_SWAP" },
  5: { effectType: "NULLIFY" },
};

function isChainUnavailable(err: unknown): boolean {
  return err instanceof EngineError && err.code === "CHAIN_UNAVAILABLE";
}

// -- verifyLoadout (loadout:set) -------------------------------------------

test("an empty loadout is valid without a single chain read", async () => {
  const chain = fakeChain(STARTERS);
  assert.deepEqual(await chain.service.verifyLoadout(WALLET, []), { valid: true });
  assert.deepEqual(chain.reads, {});
});

test("a valid owned loadout passes; the catalog is read once across repeated loadout:set calls", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.owned = new Set([1, 5]);
  assert.equal((await chain.service.verifyLoadout(WALLET, [1, 5])).valid, true);
  assert.equal((await chain.service.verifyLoadout(WALLET, [5])).valid, true);
  assert.equal(chain.reads.nextSkillId, 1);
  assert.equal(chain.reads.getSkill, 5);
  // Ownership is never cached.
  assert.equal(chain.reads.balanceOfBatch, 2);
});

test("an unowned skill is LOADOUT_NOT_OWNED", async () => {
  const chain = fakeChain(STARTERS);
  const result = await chain.service.verifyLoadout(WALLET, [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_NOT_OWNED");
});

test("an inactive skill is LOADOUT_INVALID, and no ownership read is spent on it", async () => {
  const chain = fakeChain({ 1: { effectType: "WILD_DAUB", active: false } });
  chain.state.owned = new Set([1]);
  const result = await chain.service.verifyLoadout(WALLET, [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /not active/);
  assert.equal(chain.reads.balanceOfBatch, undefined);
});

test("an effectType the engine doesn't implement is rejected", async () => {
  const chain = fakeChain({ 1: { effectType: "TIME_STOP" } });
  chain.state.owned = new Set([1]);
  const result = await chain.service.verifyLoadout(WALLET, [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /unsupported effect/);
});

test("maxPerLoadout is counted per effectType across distinct skill ids", async () => {
  const chain = fakeChain({ 1: { effectType: "WILD_DAUB" }, 2: { effectType: "WILD_DAUB" } });
  chain.state.owned = new Set([1, 2]);
  const result = await chain.service.verifyLoadout(WALLET, [1, 2]);
  assert.ok(!result.valid);
  assert.match(result.reason, /WILD_DAUB appears 2x/);
});

test("RPC failures surface as CHAIN_UNAVAILABLE (catalog and ownership reads alike)", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.down = true;
  await assert.rejects(chain.service.verifyLoadout(WALLET, [1]), isChainUnavailable);

  // Catalog cached, ownership read fails.
  chain.state.down = false;
  chain.state.owned = new Set([1]);
  await chain.service.verifyLoadout(WALLET, [1]);
  chain.state.down = true;
  await assert.rejects(chain.service.verifyLoadout(WALLET, [1]), isChainUnavailable);
});

// -- resolveLoadout (match start) ------------------------------------------

test("resolveLoadout decodes raw bytes32 effectTypes into the engine's constants (phase-14 regression)", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.owned = new Set([1, 2, 3, 4, 5]);
  const resolved = await chain.service.resolveLoadout(WALLET, [5, 1]);
  assert.deepEqual(resolved, [
    { effectType: NULLIFY, chargesLeft: 1 },
    { effectType: WILD_DAUB, chargesLeft: 2 },
  ]);
  const all = await chain.service.resolveLoadout(WALLET, [2, 3, 4]);
  assert.deepEqual(
    all.map((instance) => instance.effectType),
    [DOUBLE_CALL, GHOST_CALL, CELL_SWAP],
  );
});

test("resolveLoadout re-checks ownership freshly: a skill transferred after loadout:set is dropped", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.owned = new Set([1, 5]);
  assert.equal((await chain.service.verifyLoadout(WALLET, [1, 5])).valid, true);

  chain.state.owned = new Set([5]); // skill 1 moved to another wallet
  const resolved = await chain.service.resolveLoadout(WALLET, [1, 5]);
  assert.deepEqual(resolved, [{ effectType: NULLIFY, chargesLeft: 1 }]);
  assert.equal(chain.reads.balanceOfBatch, 2);
});

test("resolveLoadout drops an inactive skill even when owned", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.owned = new Set([1]);
  chain.state.skills = { ...STARTERS, 1: { effectType: "WILD_DAUB", active: false } };
  assert.deepEqual(await chain.service.resolveLoadout(WALLET, [1]), []);
});

test("resolveLoadout drops ids unknown to the catalog and unsupported effectTypes", async () => {
  const chain = fakeChain({ 1: { effectType: "TIME_STOP" } });
  chain.state.owned = new Set([1, 99]);
  assert.deepEqual(await chain.service.resolveLoadout(WALLET, [1, 99]), []);
});

test("resolveLoadout without a wallet or skills does no reads and returns []", async () => {
  const chain = fakeChain(STARTERS);
  assert.deepEqual(await chain.service.resolveLoadout(undefined, [1]), []);
  assert.deepEqual(await chain.service.resolveLoadout(WALLET, []), []);
  assert.deepEqual(chain.reads, {});
});

test("resolveLoadout never throws: with the chain down the player starts without skills", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.owned = new Set([1]);
  chain.state.down = true;
  assert.deepEqual(await chain.service.resolveLoadout(WALLET, [1]), []);
});

// -- getSkill (GET /metadata/:id.json) -------------------------------------

test("getSkill serves known ids from the shared catalog and answers unknown ids without new reads", async () => {
  const chain = fakeChain(STARTERS);
  assert.equal((await chain.service.getSkill(1))?.effectType, WILD_DAUB);
  for (let id = 100; id < 120; id++) assert.equal(await chain.service.getSkill(id), undefined);
  assert.equal(chain.reads.nextSkillId, 1);
});

test("getSkill with the chain down and no snapshot is CHAIN_UNAVAILABLE", async () => {
  const chain = fakeChain(STARTERS);
  chain.state.down = true;
  await assert.rejects(chain.service.getSkill(1), isChainUnavailable);
});
