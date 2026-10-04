import { test } from "node:test";
import assert from "node:assert/strict";
import { padHex, stringToHex, type Address } from "viem";

import {
  getCatalog,
  getOwnedSkillIds,
  verifyCatalogRules,
  verifyLoadoutPure,
  type ChainReadClient,
  type SkillDef,
} from "./reader.ts";

const REGISTRY: Address = "0x1111111111111111111111111111111111111111";
const COLLECTION: Address = "0x2222222222222222222222222222222222222222";
const OWNER: Address = "0x3333333333333333333333333333333333333333";

interface RawSkillOverrides {
  skillId?: number;
  effectType?: string;
  charges?: number;
  cooldown?: number;
  maxPerLoadout?: number;
  rarity?: number;
  active?: boolean;
  metadataURI?: string;
}

function rawSkill(overrides: RawSkillOverrides = {}) {
  return {
    skillId: 1,
    effectType: "0x5749",
    charges: 1,
    cooldown: 0,
    maxPerLoadout: 1,
    rarity: 10,
    active: true,
    metadataURI: "ipfs://x",
    ...overrides,
  };
}

/** Builds a ChainReadClient stub that dispatches on functionName - see reader.ts's ChainReadClient. */
function mockClient(handlers: Record<string, (args?: readonly unknown[]) => unknown>): ChainReadClient {
  return {
    async readContract({ functionName, args }) {
      const handler = handlers[functionName];
      if (!handler) throw new Error(`mockClient: unexpected call to ${functionName}`);
      return handler(args);
    },
  };
}

function skillDef(overrides: Partial<SkillDef> = {}): SkillDef {
  return {
    skillId: 1,
    effectType: "WILD_DAUB",
    charges: 1,
    cooldown: 0,
    maxPerLoadout: 1,
    rarity: 0,
    active: true,
    metadataURI: "",
    ...overrides,
  };
}

function catalogOf(defs: SkillDef[]): Map<number, SkillDef> {
  return new Map(defs.map((def) => [def.skillId, def]));
}

// -- getCatalog ---------------------------------------------------------

test("getCatalog fetches ids 1..nextSkillId-1 via getSkill", async () => {
  const client = mockClient({
    nextSkillId: () => 3n,
    getSkill: (args) => {
      const id = Number(args![0]);
      return rawSkill({ skillId: id, metadataURI: `ipfs://${id}` });
    },
  });

  const catalog = await getCatalog(client, REGISTRY);

  assert.equal(catalog.length, 2);
  assert.deepEqual(
    catalog.map((def) => def.skillId),
    [1, 2],
  );
  assert.equal(catalog[0]!.metadataURI, "ipfs://1");
  assert.equal(catalog[1]!.metadataURI, "ipfs://2");
});

test("getCatalog returns an empty array when nextSkillId is 1 (no skills registered yet)", async () => {
  const client = mockClient({ nextSkillId: () => 1n });
  const catalog = await getCatalog(client, REGISTRY);
  assert.deepEqual(catalog, []);
});

test("getCatalog normalizes uint8/uint16 fields to plain numbers", async () => {
  const client = mockClient({
    nextSkillId: () => 2n,
    getSkill: () => rawSkill({ charges: 1, cooldown: 0, maxPerLoadout: 2, rarity: 10 }),
  });

  const [def] = await getCatalog(client, REGISTRY);
  assert.equal(typeof def!.charges, "number");
  assert.equal(typeof def!.maxPerLoadout, "number");
  assert.equal(typeof def!.rarity, "number");
});

// -- getOwnedSkillIds -----------------------------------------------------

test("getOwnedSkillIds keeps only ids with balance > 0", async () => {
  const client = mockClient({
    balanceOfBatch: (args) => {
      const ids = args![1] as bigint[];
      return ids.map((id) => (id === 2n ? 5n : 0n));
    },
  });

  const owned = await getOwnedSkillIds(client, COLLECTION, OWNER, [1, 2, 3]);
  assert.deepEqual(owned, [2]);
});

test("getOwnedSkillIds returns [] without calling the chain for an empty id list", async () => {
  const client = mockClient({});
  const owned = await getOwnedSkillIds(client, COLLECTION, OWNER, []);
  assert.deepEqual(owned, []);
});

// -- verifyLoadoutPure ------------------------------------------------------

test("verifyLoadoutPure accepts an empty loadout", () => {
  const result = verifyLoadoutPure(new Map(), new Set(), []);
  assert.equal(result.valid, true);
});

test("verifyLoadoutPure rejects more than 2 skills", () => {
  const result = verifyLoadoutPure(new Map(), new Set(), [1, 2, 3]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /at most 2/);
});

test("verifyLoadoutPure rejects an unregistered skill id", () => {
  const result = verifyLoadoutPure(new Map(), new Set([1]), [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /does not exist/);
});

test("verifyLoadoutPure rejects an inactive skill", () => {
  const catalog = catalogOf([skillDef({ skillId: 1, active: false })]);
  const result = verifyLoadoutPure(catalog, new Set([1]), [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /not active/);
});

test("verifyLoadoutPure rejects a skill the owner doesn't hold", () => {
  const catalog = catalogOf([skillDef({ skillId: 1, active: true })]);
  const result = verifyLoadoutPure(catalog, new Set(), [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_NOT_OWNED");
  assert.match(result.reason, /not owned/);
});

test("verifyLoadoutPure rejects a skill repeated beyond its own maxPerLoadout", () => {
  const catalog = catalogOf([skillDef({ skillId: 1, maxPerLoadout: 1 })]);
  const result = verifyLoadoutPure(catalog, new Set([1]), [1, 1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /maxPerLoadout/);
});

test("verifyLoadoutPure accepts a skill repeated within its own maxPerLoadout", () => {
  const catalog = catalogOf([skillDef({ skillId: 1, maxPerLoadout: 2 })]);
  const result = verifyLoadoutPure(catalog, new Set([1]), [1, 1]);
  assert.equal(result.valid, true);
});

test("verifyLoadoutPure accepts a valid 2-distinct-skill loadout", () => {
  const catalog = catalogOf([
    skillDef({ skillId: 1, maxPerLoadout: 1 }),
    skillDef({ skillId: 2, effectType: "NULLIFY", maxPerLoadout: 1 }),
  ]);
  const result = verifyLoadoutPure(catalog, new Set([1, 2]), [1, 2]);
  assert.equal(result.valid, true);
});

test("verifyLoadoutPure rejects an effectType the engine doesn't implement", () => {
  const catalog = catalogOf([skillDef({ skillId: 1, effectType: "TIME_STOP" })]);
  const result = verifyLoadoutPure(catalog, new Set([1]), [1]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /unsupported effect "TIME_STOP"/);
});

test("verifyLoadoutPure decodes a raw bytes32 effectType before the whitelist check", () => {
  const raw = padHex(stringToHex("CELL_SWAP"), { size: 32, dir: "right" });
  const catalog = catalogOf([skillDef({ skillId: 1, effectType: raw })]);
  assert.equal(verifyLoadoutPure(catalog, new Set([1]), [1]).valid, true);
});

test("maxPerLoadout is enforced per effectType: two skins of one effect share the limit", () => {
  const catalog = catalogOf([
    skillDef({ skillId: 1, effectType: "WILD_DAUB", maxPerLoadout: 1 }),
    skillDef({ skillId: 6, effectType: "WILD_DAUB", maxPerLoadout: 2 }),
  ]);
  const result = verifyLoadoutPure(catalog, new Set([1, 6]), [1, 6]);
  assert.ok(!result.valid);
  assert.equal(result.code, "LOADOUT_INVALID");
  assert.match(result.reason, /WILD_DAUB appears 2x, exceeding its maxPerLoadout \(1\)/);

  const roomy = catalogOf([
    skillDef({ skillId: 1, effectType: "WILD_DAUB", maxPerLoadout: 2 }),
    skillDef({ skillId: 6, effectType: "WILD_DAUB", maxPerLoadout: 2 }),
  ]);
  assert.equal(verifyLoadoutPure(roomy, new Set([1, 6]), [1, 6]).valid, true);
});

test("verifyCatalogRules ignores ownership entirely", () => {
  const catalog = catalogOf([skillDef({ skillId: 1 })]);
  assert.equal(verifyCatalogRules(catalog, [1]).valid, true);
});
