import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError } from "@thebingofi/engine";

import { createCatalogCache, type CatalogCacheOptions } from "./catalogCache.ts";
import type { SkillDef } from "./reader.ts";

function def(skillId: number, overrides: Partial<SkillDef> = {}): SkillDef {
  return {
    skillId,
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

/** A cache over a scripted fetcher and a manual clock. */
function setup(overrides: Partial<CatalogCacheOptions> = {}) {
  let clock = 0;
  let calls = 0;
  let next: () => Promise<readonly SkillDef[]> = async () => [def(1)];
  const cache = createCatalogCache({
    fetchCatalog: () => {
      calls++;
      return next();
    },
    ttlMs: 60_000,
    unknownIdTtlMs: 10_000,
    now: () => clock,
    log: () => {},
    ...overrides,
  });
  return {
    cache,
    calls: () => calls,
    advance: (ms: number) => (clock += ms),
    respond: (fn: () => Promise<readonly SkillDef[]>) => (next = fn),
  };
}

function isChainUnavailable(err: unknown): boolean {
  return err instanceof EngineError && err.code === "CHAIN_UNAVAILABLE";
}

test("serves from cache within the TTL", async () => {
  const t = setup();
  await t.cache.lookup([1]);
  t.advance(59_000);
  await t.cache.lookup([1]);
  assert.equal(t.calls(), 1);
});

test("a failed fetch is not cached: the next call retries and recovers", async () => {
  const t = setup();
  t.respond(async () => {
    throw new Error("429 Too Many Requests");
  });
  await assert.rejects(t.cache.lookup([1]), isChainUnavailable);

  t.respond(async () => [def(1)]);
  const byId = await t.cache.lookup([1]);
  assert.equal(byId.get(1)?.skillId, 1);
  assert.equal(t.calls(), 2);
});

test("after the TTL a failed refresh keeps serving the last good snapshot", async () => {
  const t = setup();
  await t.cache.lookup([1]);
  t.advance(61_000);
  t.respond(async () => {
    throw new Error("rpc down");
  });
  const byId = await t.cache.lookup([1]);
  assert.equal(byId.get(1)?.active, true);

  // ...and the following call tries again rather than trusting the failure.
  await t.cache.lookup([1]);
  assert.equal(t.calls(), 3);
});

test("the TTL refresh picks up a skill created after boot and an active flag flip", async () => {
  const t = setup();
  await t.cache.lookup([1]);
  t.respond(async () => [def(1, { active: false }), def(2, { effectType: "NULLIFY" })]);
  t.advance(60_000);
  const byId = await t.cache.lookup([1]);
  assert.equal(byId.get(1)?.active, false);
  assert.equal(byId.get(2)?.effectType, "NULLIFY");
});

test("concurrent lookups share one fetch (single-flight)", async () => {
  const t = setup();
  let release!: (defs: readonly SkillDef[]) => void;
  const gate = new Promise<readonly SkillDef[]>((resolve) => (release = resolve));
  t.respond(() => gate);
  const pending = [t.cache.lookup([1]), t.cache.lookup([1]), t.cache.lookup([2])];
  release([def(1)]);
  await Promise.all(pending);
  assert.equal(t.calls(), 1);
});

test("an unknown id triggers a refresh once the snapshot is older than the unknown-id window", async () => {
  const t = setup();
  await t.cache.lookup([1]);
  t.respond(async () => [def(1), def(2)]);

  // Inside the window: the fresh snapshot is trusted for "not registered".
  t.advance(5_000);
  assert.equal((await t.cache.lookup([2])).has(2), false);
  assert.equal(t.calls(), 1);

  t.advance(5_000);
  assert.equal((await t.cache.lookup([2])).has(2), true);
  assert.equal(t.calls(), 2);
});

test("random unknown ids cost at most one refresh per window", async () => {
  const t = setup();
  await t.cache.lookup([1]);
  for (let id = 100; id < 150; id++) await t.cache.lookup([id]);
  assert.equal(t.calls(), 1);
  t.advance(10_000);
  for (let id = 150; id < 200; id++) await t.cache.lookup([id]);
  assert.equal(t.calls(), 2);
});

test("a miss that can't be confirmed (refresh failed) is CHAIN_UNAVAILABLE, not 'unknown'", async () => {
  const t = setup();
  await t.cache.lookup([1]);
  t.advance(10_000);
  t.respond(async () => {
    throw new Error("rpc down");
  });
  await assert.rejects(t.cache.lookup([2]), isChainUnavailable);
  // A known id is still answered from the last snapshot.
  assert.equal((await t.cache.lookup([1])).has(1), true);
});

test("snapshots carry the decoded effectType", async () => {
  const raw = `0x${Buffer.from("GHOST_CALL").toString("hex").padEnd(64, "0")}`;
  const t = setup();
  t.respond(async () => [def(1, { effectType: raw })]);
  assert.equal((await t.cache.lookup([1])).get(1)?.effectType, "GHOST_CALL");
});
