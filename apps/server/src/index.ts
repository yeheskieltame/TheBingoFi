/**
 * Backend entrypoint.
 *
 * Boots the realtime server (Socket.IO room/matchmaking/guest-play layer,
 * see server/src/realtime/) on a plain node:http server. It re-exports
 * nothing of its own: the wire contract lives in @thebingofi/protocol and
 * the pure game rules (engine, daily challenge, quests) in
 * @thebingofi/engine, so consumers that want the library surface without
 * running a server import those packages directly.
 */
import { createServer } from "node:http";

import { createHttpHandler } from "./api/http.ts";
import { createChainClient, loadChainConfig } from "./chain/config.ts";
import {
  createDefaultLoadoutVerifier,
  createDefaultSkillMetadataReader,
  resolveChainAddresses,
} from "./chain/defaultVerifier.ts";
import { decodeEffectType } from "./chain/effectType.ts";
import { getCatalog, type SkillDef } from "./chain/reader.ts";
import { migrate } from "./db/migrate.ts";
import { pool } from "./db/pool.ts";
import { createIdentityStore } from "./identity/identity.ts";
import type { SkillInstance } from "@thebingofi/engine";
import { createPlazaStore } from "./plaza/plaza.ts";
import { createRealtimeServer } from "./realtime/server.ts";

/**
 * Pure builder for the production `resolveLoadout` (see realtime/server.ts's
 * RealtimeServerOptions): given a catalog fetcher and verified skillIds
 * (already checked by loadout:set's verifyLoadout), returns fresh
 * SkillInstance[] for createMatch (CLAUDE.md step 1).
 *
 * `catalog`'s SkillDef.effectType is the RAW on-chain bytes32 hex, exactly
 * as chain/reader.ts's getCatalog returns it (see
 * chain.integration.test.ts's own assertion that getCatalog does NOT
 * decode) - decodeEffectType() is applied here so the resolved
 * SkillInstance.effectType matches the engine's WILD_DAUB/NULLIFY/... string
 * constants (packages/engine/src/engine/skills.ts's `===` comparisons).
 * Exported (rather than inlined into createDefaultLoadoutResolver below) so
 * tests can feed a fake `catalog()` that returns raw bytes32 effectTypes -
 * exactly like a real chain read - without needing a real RPC endpoint or
 * mocking the engine's resolveLoadout seam the way realtime.test.ts does.
 * This decode step going missing here (while present in api/http.ts's
 * GET /metadata/:id.json) was a real production bug: see the phase-14
 * playtest report.
 */
export function buildLoadoutResolver(
  catalog: () => Promise<SkillDef[]>,
): (skillIds: readonly number[]) => Promise<SkillInstance[]> {
  return async (skillIds) => {
    const defs = await catalog();
    const byId = new Map(defs.map((def) => [def.skillId, def] as const));
    return skillIds.map((id) => {
      const def = byId.get(id);
      return { effectType: def ? decodeEffectType(def.effectType) : "", chargesLeft: def?.charges ?? 0 };
    });
  };
}

/**
 * Wires the production catalog fetcher (real chain client, module-level
 * cached since skills are added rarely - SkillFactory.createSkill is a
 * one-off data call, see CLAUDE.md) into buildLoadoutResolver above.
 * Returns undefined when the registry isn't configured (same "chain not
 * configured" situation as createDefaultLoadoutVerifier) - rooms.ts's
 * submitBoard treats that as "start with no skills" rather than failing
 * match start outright.
 */
function createDefaultLoadoutResolver(
  env: NodeJS.ProcessEnv = process.env,
): ((skillIds: readonly number[]) => Promise<SkillInstance[]>) | undefined {
  const registryAddress = resolveChainAddresses(env)?.registryAddress;
  if (!registryAddress) return undefined;

  const cfg = loadChainConfig(env);
  const client = createChainClient({ rpcUrl: cfg.rpcUrl });
  let catalogPromise: Promise<SkillDef[]> | undefined;
  const catalog = (): Promise<SkillDef[]> => (catalogPromise ??= getCatalog(client, registryAddress));

  return buildLoadoutResolver(catalog);
}

// Boot only when run directly (node src/index.ts), not when imported as a library.
if (import.meta.main) {
  // Versioned migrations (db/migrate.ts); no-op without DATABASE_URL. Awaited
  // before listening so no request races a missing table, and a failed
  // migration exits the process instead of serving a half-migrated schema.
  await migrate(pool);

  const PORT = Number(process.env.PORT ?? 3001);
  // One shared Plaza store for both HTTP (GET /plaza/recent) and realtime
  // (plaza:send/plaza:history) layers - both see the same message history.
  // See plaza/plaza.ts and api/http.ts for the per-instance rate-limit
  // isolation vs shared backend semantics.
  const plazaStore = createPlazaStore();
  // Likewise one shared identity store for both layers: the realtime side
  // writes the wallet link (wallet:link) and reads it back (wallet:login,
  // identity:hello), the HTTP side probes it (GET /wallet/:address). With
  // the in-memory backend (no DATABASE_URL) two separate stores would never
  // see each other's accounts at all - see identity/identity.ts.
  const identityStore = createIdentityStore();
  // DI wiring: the HTTP layer never builds a viem client itself (see
  // api/http.ts's HttpHandlerOptions) - this resolves the real
  // GET /metadata/:id.json skill reader (env vars, falling back to the
  // committed deployment in @thebingofi/chain) the same way verifyLoadout
  // below does. undefined here (chain not configured) means the metadata
  // route responds 503 rather than the server failing to boot.
  const resolveSkill = createDefaultSkillMetadataReader();
  const httpServer = createServer(createHttpHandler({ resolveSkill, plazaStore, identityStore }));
  // DI wiring: the realtime layer never builds a viem client itself (see
  // realtime/server.ts's LoadoutVerifier/resolveLoadout / RealtimeServerOptions)
  // - this is the one spot that resolves the real ones (env vars, falling
  // back to the committed deployment in @thebingofi/chain) and hands them
  // in. Undefined here (chain not configured) means "standard" rooms are rejected
  // with a clear error rather than the server failing to boot.
  const verifyLoadout = createDefaultLoadoutVerifier();
  if (!verifyLoadout) {
    console.warn(
      'Chain not configured (REGISTRY_ADDRESS/COLLECTION_ADDRESS env or a committed deployment in @thebingofi/chain) — "standard" mode rooms are unavailable.',
    );
  }
  const resolveLoadout = createDefaultLoadoutResolver();
  // Ownership is re-checked by the chain-read rework; until then the wallet is ignored here.
  createRealtimeServer(httpServer, {
    verifyLoadout,
    resolveLoadout: resolveLoadout && ((_wallet, skillIds) => resolveLoadout(skillIds)),
    plazaStore,
    identity: identityStore,
  });
  httpServer.listen(PORT, () => {
    console.log(`TheBingoFi realtime server ready on :${PORT}`);
  });
}
