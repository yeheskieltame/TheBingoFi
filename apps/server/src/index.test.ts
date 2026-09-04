/**
 * Regression coverage for the resolver-level seam behind index.ts's
 * `createDefaultLoadoutResolver` (see buildLoadoutResolver, exported from
 * index.ts specifically so this test doesn't need a real RPC endpoint).
 *
 * This is the exact bug the phase-14 playtest report found: the resolver
 * built each SkillInstance.effectType directly from a fake registry read's
 * RAW bytes32 hex (exactly what a real chain.readContract returns for a
 * SkillDef, per chain/reader.ts + chain.integration.test.ts), with no
 * decode step - so the engine's `instance.effectType === WILD_DAUB` charge
 * check (packages/engine/src/engine/skills.ts) could never match, and
 * every skill:use in a real standard match failed with SKILL_NOT_AVAILABLE.
 * realtime.test.ts's own skill tests never caught this because they inject
 * a MOCKED resolveLoadout built from the engine's own string constants
 * directly, bypassing createDefaultLoadoutResolver entirely.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { padHex, stringToHex } from "viem";

import { NULLIFY, WILD_DAUB } from "@thebingofi/engine";
import { buildLoadoutResolver } from "./index.ts";
import type { SkillDef } from "./chain/reader.ts";

/**
 * Exactly how a real bytes32 SkillDef.effectType arrives over readContract
 * via viem: data first, zero bytes trailing (`dir: "right"` - see
 * chain/effectType.test.ts for why viem's default left-padding is wrong
 * here).
 */
function bytes32Of(s: string): string {
  return padHex(stringToHex(s), { size: 32, dir: "right" });
}

function fakeSkillDef(overrides: Partial<SkillDef> = {}): SkillDef {
  return {
    skillId: 1,
    effectType: bytes32Of("WILD_DAUB"),
    charges: 1,
    cooldown: 0,
    maxPerLoadout: 1,
    rarity: 10,
    active: true,
    metadataURI: "ipfs://x",
    ...overrides,
  };
}

test("buildLoadoutResolver decodes a raw bytes32 effectType from the catalog into the engine's plain string constant", async () => {
  const resolve = buildLoadoutResolver(async () => [
    fakeSkillDef({ skillId: 1, effectType: bytes32Of("WILD_DAUB"), charges: 2 }),
    fakeSkillDef({ skillId: 5, effectType: bytes32Of("NULLIFY"), charges: 1 }),
  ]);

  const resolved = await resolve([1, 5]);

  assert.deepEqual(resolved, [
    { effectType: WILD_DAUB, chargesLeft: 2 },
    { effectType: NULLIFY, chargesLeft: 1 },
  ]);
  // The bug this regresses: raw hex must never leak through into the
  // resolved loadout, since the engine only ever compares against the
  // plain string constants.
  assert.notEqual(resolved[0]!.effectType, bytes32Of("WILD_DAUB"));
});

test("buildLoadoutResolver resolves every one of the 5 starter skills' effectType (CLAUDE.md §3)", async () => {
  const names = ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"];
  const resolve = buildLoadoutResolver(async () =>
    names.map((name, index) => fakeSkillDef({ skillId: index + 1, effectType: bytes32Of(name) })),
  );

  const resolved = await resolve([1, 2, 3, 4, 5]);

  assert.deepEqual(
    resolved.map((instance) => instance.effectType),
    names,
  );
});

test("buildLoadoutResolver returns chargesLeft 0 and an empty effectType for a requested skillId missing from the catalog", async () => {
  const resolve = buildLoadoutResolver(async () => []);
  const resolved = await resolve([99]);
  assert.deepEqual(resolved, [{ effectType: "", chargesLeft: 0 }]);
});

test("buildLoadoutResolver only calls the catalog fetcher once per resolve() call, passing through skillIds order", async () => {
  let calls = 0;
  const resolve = buildLoadoutResolver(async () => {
    calls++;
    return [
      fakeSkillDef({ skillId: 1, effectType: bytes32Of("WILD_DAUB") }),
      fakeSkillDef({ skillId: 5, effectType: bytes32Of("NULLIFY") }),
    ];
  });

  const resolved = await resolve([5, 1]);
  assert.equal(calls, 1);
  assert.deepEqual(
    resolved.map((instance) => instance.effectType),
    [NULLIFY, WILD_DAUB],
  );
});
