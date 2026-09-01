/**
 * Builds the production chain-reading functions that index.ts wires into
 * `createRealtimeServer`/`createHttpHandler`: the `LoadoutVerifier` (used by
 * `loadout:set`) and the skill-by-id resolver behind `GET
 * /metadata/:id.json` (see api/http.ts). This is the ONE place in server/
 * that decides where the real Registry/Collection addresses come from and
 * constructs a real viem client - neither the realtime layer nor the HTTP
 * layer does either itself (dependency injection, see realtime/server.ts's
 * RealtimeServerOptions and api/http.ts's HttpHandlerOptions), which is what
 * keeps both testable without a chain.
 *
 * Resolution order, mirroring apps/server/src/chain/config.ts (shared by both
 * functions below via resolveChainAddresses):
 *  1. REGISTRY_ADDRESS + COLLECTION_ADDRESS env vars, if both set.
 *  2. Otherwise, the committed deployment for the default chain exported by
 *     @thebingofi/chain (generated from contracts/deployments/<chainId>.json
 *     by contracts/export-artifacts.sh) - this is how a fresh checkout works
 *     against the already-live GIWA Sepolia deployment without any env setup.
 *  3. Otherwise, undefined - "chain not configured". Callers (see
 *     realtime/server.ts's room:create/loadout:set and api/http.ts's GET
 *     /metadata/:id.json) treat that as the chain-backed feature being
 *     unavailable, with a clear error rather than a crash.
 */

import { DEFAULT_CHAIN_ID, getDeployment, hasDeployment, type Deployment } from "@thebingofi/chain";
import type { Address } from "viem";

import { createChainClient, loadChainConfig } from "./config.ts";
import { getSkillById, verifyLoadout, type LoadoutVerification, type SkillDef } from "./reader.ts";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/** The committed deployment for the default chain, or null when none is committed (fresh chain). */
export const DEFAULT_DEPLOYMENT: Deployment | null = hasDeployment(DEFAULT_CHAIN_ID)
  ? getDeployment(DEFAULT_CHAIN_ID)
  : null;

export interface ResolvedAddresses {
  readonly registryAddress: Address;
  readonly collectionAddress: Address;
}

/**
 * Resolves {registryAddress, collectionAddress}: REGISTRY_ADDRESS + COLLECTION_ADDRESS
 * env vars first (both must be set), else the committed deployment, else undefined
 * ("chain not configured"). `deployment` is injectable so tests never depend on
 * what happens to be committed; pass `null` to simulate no deployment.
 */
export function resolveChainAddresses(
  env: NodeJS.ProcessEnv = process.env,
  deployment: Deployment | null = DEFAULT_DEPLOYMENT,
): ResolvedAddresses | undefined {
  const cfg = loadChainConfig(env);
  const envConfigured = cfg.registryAddress !== ZERO_ADDRESS && cfg.collectionAddress !== ZERO_ADDRESS;
  if (envConfigured) {
    return { registryAddress: cfg.registryAddress, collectionAddress: cfg.collectionAddress };
  }
  if (!deployment) return undefined;
  return {
    registryAddress: deployment.contracts.SkillRegistry,
    collectionAddress: deployment.contracts.SkillCollection,
  };
}

/**
 * Return type deliberately matches realtime/server.ts's `LoadoutVerifier`
 * structurally (same shape as chain/reader.ts's `verifyLoadout`) without
 * importing it - chain/ has no business depending on realtime/, index.ts is
 * the only place that wires the two together.
 */
export type DefaultLoadoutVerifier = (owner: string, skillIds: readonly number[]) => Promise<LoadoutVerification>;

/**
 * Builds the production LoadoutVerifier, or undefined when chain isn't
 * configured by either env vars or a committed deployment. `env` and
 * `deployment` are overridable (used by defaultVerifier.test.ts) so this
 * never needs a real RPC endpoint to unit test its resolution logic - it
 * only builds a client, it never calls it here.
 */
export function createDefaultLoadoutVerifier(
  env: NodeJS.ProcessEnv = process.env,
  deployment: Deployment | null = DEFAULT_DEPLOYMENT,
): DefaultLoadoutVerifier | undefined {
  const resolved = resolveChainAddresses(env, deployment);
  if (!resolved) return undefined;

  const cfg = loadChainConfig(env);
  const client = createChainClient({ rpcUrl: cfg.rpcUrl });
  return (owner, skillIds) => verifyLoadout(client, resolved, owner as Address, skillIds);
}

/**
 * Builds the production skill-by-id resolver for `GET /metadata/:id.json`
 * (see api/http.ts's `HttpHandlerOptions.resolveSkill`, wired in from
 * index.ts). Only needs the registry address (metadata doesn't check
 * ownership), resolved the same way as createDefaultLoadoutVerifier above.
 * Returns undefined when chain isn't configured - api/http.ts turns that
 * into a 503 rather than touching a real client.
 */
export function createDefaultSkillMetadataReader(
  env: NodeJS.ProcessEnv = process.env,
  deployment: Deployment | null = DEFAULT_DEPLOYMENT,
): ((skillId: number) => Promise<SkillDef | undefined>) | undefined {
  const resolved = resolveChainAddresses(env, deployment);
  if (!resolved) return undefined;

  const cfg = loadChainConfig(env);
  const client = createChainClient({ rpcUrl: cfg.rpcUrl });
  return (skillId) => getSkillById(client, resolved.registryAddress, skillId);
}
