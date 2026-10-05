/**
 * Server-side chain config (RPC URL + contract addresses). Everything is
 * overridable via env so the exact same code can target a local anvil
 * instance in tests (see chain.integration.test.ts) or a real deployment.
 * The chain definition itself comes from @thebingofi/chain, which is
 * generated from / kept alongside the Foundry project - see CLAUDE.md's
 * "GIWA Chain" section for the network's canonical values.
 */

import { giwaSepolia } from "@thebingofi/chain";
import { createPublicClient, http, type Address, type Chain, type PublicClient } from "viem";

export { giwaSepolia };

/** Canonical Multicall3, deployed on GIWA Sepolia (viem's own giwaSepolia lists it, blockCreated 0). */
export const MULTICALL3_ADDRESS: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";

/** RPC reads fail fast so a down or rate-limited RPC can't stall loadout:set or match start for long. */
const RPC_TIMEOUT_MS = 5_000;
const RPC_RETRY_COUNT = 2;

const serverChain: Chain = {
  ...giwaSepolia,
  contracts: { multicall3: { address: MULTICALL3_ADDRESS, blockCreated: 0 } },
};

const ZERO_ADDRESS: Address = "0x0000000000000000000000000000000000000000";

export interface ChainConfig {
  readonly rpcUrl: string;
  readonly registryAddress: Address;
  readonly collectionAddress: Address;
  readonly marketplaceAddress: Address;
}

function envAddress(env: NodeJS.ProcessEnv, name: string): Address {
  const value = env[name];
  return value && value.length > 0 ? (value as Address) : ZERO_ADDRESS;
}

/**
 * Reads RPC_URL / REGISTRY_ADDRESS / COLLECTION_ADDRESS / MARKETPLACE_ADDRESS
 * from `env` (defaults to process.env). Falls back to the public GIWA
 * Sepolia RPC when RPC_URL is unset, and to the zero address for any
 * contract not yet deployed/known - callers that need a real address should
 * check for that before using it.
 */
export function loadChainConfig(env: NodeJS.ProcessEnv = process.env): ChainConfig {
  const rpcUrl = env.RPC_URL && env.RPC_URL.length > 0 ? env.RPC_URL : giwaSepolia.rpcUrls.default.http[0]!;
  return {
    rpcUrl,
    registryAddress: envAddress(env, "REGISTRY_ADDRESS"),
    collectionAddress: envAddress(env, "COLLECTION_ADDRESS"),
    marketplaceAddress: envAddress(env, "MARKETPLACE_ADDRESS"),
  };
}

/**
 * A read-only viem PublicClient pointed at `cfg.rpcUrl` on GIWA Sepolia.
 * `batch.multicall` folds concurrent reads (getCatalog's N getSkill calls)
 * into one Multicall3 eth_call, so `cfg.rpcUrl` must serve a chain that has
 * Multicall3 at MULTICALL3_ADDRESS.
 */
export function createChainClient(cfg: Pick<ChainConfig, "rpcUrl">): PublicClient {
  return createPublicClient({
    chain: serverChain,
    transport: http(cfg.rpcUrl, { timeout: RPC_TIMEOUT_MS, retryCount: RPC_RETRY_COUNT }),
    batch: { multicall: true },
  });
}
