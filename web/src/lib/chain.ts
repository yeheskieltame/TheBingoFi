/**
 * Web-side chain wiring: env-overridable contract addresses, a read-only viem
 * client for guests, and the wagmi config (injected connector only). The chain
 * definition, ABIs, deployment addresses, and display helpers come from
 * @thebingofi/chain — the single source generated from the Foundry project.
 */

import {
  DEFAULT_CHAIN_ID,
  decodeEffectType,
  explorerAddressUrl,
  explorerTxUrl,
  getDeployment,
  giwaSepolia as baseChain,
  marketplaceAbi,
  skillCollectionAbi,
  skillFactoryAbi,
  skillRegistryAbi,
  truncateAddress,
} from "@thebingofi/chain";
import { createPublicClient, defineChain, http, type Address } from "viem";
import { createConfig, injected } from "wagmi";

export {
  decodeEffectType,
  explorerAddressUrl,
  explorerTxUrl,
  marketplaceAbi,
  skillCollectionAbi,
  skillFactoryAbi,
  skillRegistryAbi,
  truncateAddress,
};

/** GIWA Sepolia with an optional RPC override (NEXT_PUBLIC_RPC_URL), otherwise the canonical definition. */
export const giwaSepolia = process.env.NEXT_PUBLIC_RPC_URL
  ? defineChain({ ...baseChain, rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_RPC_URL] } } })
  : baseChain;

const deployment = getDeployment(DEFAULT_CHAIN_ID);

function envAddress(value: string | undefined, fallback: Address): Address {
  return (value && value.length > 0 ? value : fallback) as Address;
}

/** Contract addresses — env-overridable, defaulting to the committed GIWA Sepolia deployment. */
export const contractAddresses = {
  registry: envAddress(process.env.NEXT_PUBLIC_REGISTRY_ADDRESS, deployment.contracts.SkillRegistry),
  factory: envAddress(process.env.NEXT_PUBLIC_FACTORY_ADDRESS, deployment.contracts.SkillFactory),
  collection: envAddress(process.env.NEXT_PUBLIC_COLLECTION_ADDRESS, deployment.contracts.SkillCollection),
  marketplace: envAddress(process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS, deployment.contracts.Marketplace),
} as const;

/** Read-only client that works for guests (catalog, ownership, sales reads). Writes go through wagmi. */
export const publicClient = createPublicClient({
  chain: giwaSepolia,
  transport: http(giwaSepolia.rpcUrls.default.http[0]),
});

/**
 * wagmi config — injected connector only, no WalletConnect project id. `ssr: true`
 * defers reading a persisted connection until after mount so server HTML
 * ("disconnected") matches the first client paint.
 */
export const wagmiConfig = createConfig({
  chains: [giwaSepolia],
  connectors: [injected()],
  ssr: true,
  transports: {
    [giwaSepolia.id]: http(giwaSepolia.rpcUrls.default.http[0]),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
