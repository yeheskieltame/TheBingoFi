/**
 * GIWA Sepolia chain definition + contract addresses/ABIs + a read-only
 * viem PublicClient + the wagmi config, all in one place per the FE task
 * brief ("Address kontrak & RPC via web/src/lib/chain.ts").
 *
 * Mirrors server/src/chain/config.ts's `giwaSepolia` definition (kept
 * independent rather than imported - this app depends on the types-only
 * @thebingofi/protocol package, never on the server's runtime code, see
 * web/README.md) and CLAUDE.md's "GIWA Chain" section for the canonical
 * network values.
 *
 * Contract addresses default to the live GIWA Sepolia deployment, read
 * DIRECTLY from contracts/deployments/91342.json (the same file
 * `forge script --broadcast` overwrites on every redeploy, see
 * contracts/README.md's "Lokasi Address Hasil Deploy") rather than a
 * hand-copied hardcoded object - so the FE can never drift from whatever
 * was last actually deployed. Can still be overridden per-env via
 * NEXT_PUBLIC_* vars (e.g. to point at a different deployment) - see
 * web/.env.example.
 *
 * Only an injected connector (MetaMask & friends) is configured - no
 * WalletConnect/cloud projectId, per the FE task brief.
 */

import { createConfig, http, injected } from "wagmi";
import { createPublicClient, defineChain, type Abi, type Address } from "viem";

import marketplaceAbiJson from "../../../contracts/abi/Marketplace.json";
import skillCollectionAbiJson from "../../../contracts/abi/SkillCollection.json";
import skillFactoryAbiJson from "../../../contracts/abi/SkillFactory.json";
import skillRegistryAbiJson from "../../../contracts/abi/SkillRegistry.json";
import deployments from "../../../contracts/deployments/91342.json";

// ABI JSON imports get a widened (non-literal) TS type from
// `resolveJsonModule` - cast through `unknown` to viem's loose `Abi` type
// rather than fighting for perfect literal inference on external JSON.
export const marketplaceAbi = marketplaceAbiJson as unknown as Abi;
export const skillCollectionAbi = skillCollectionAbiJson as unknown as Abi;
export const skillFactoryAbi = skillFactoryAbiJson as unknown as Abi;
export const skillRegistryAbi = skillRegistryAbiJson as unknown as Abi;

/** GIWA Sepolia - OP Stack L2 testnet, target chain for TheBingoFi (see CLAUDE.md). */
export const giwaSepolia = defineChain({
  id: 91342,
  name: "GIWA Sepolia",
  nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" },
  rpcUrls: {
    default: { http: [process.env.NEXT_PUBLIC_RPC_URL || "https://sepolia-rpc.giwa.io/"] },
  },
  blockExplorers: {
    default: { name: "GIWA Sepolia Explorer", url: "https://sepolia-explorer.giwa.io" },
  },
  testnet: true,
});

/** Live GIWA Sepolia addresses, straight from contracts/deployments/91342.json - default when no env override is set. */
const DEFAULT_ADDRESSES = {
  registry: deployments.contracts.SkillRegistry,
  factory: deployments.contracts.SkillFactory,
  collection: deployments.contracts.SkillCollection,
  marketplace: deployments.contracts.Marketplace,
} as const;

function envAddress(value: string | undefined, fallback: string): Address {
  return (value && value.length > 0 ? value : fallback) as Address;
}

/** Contract addresses - env-overridable, defaulting to the live GIWA Sepolia deployment above. */
export const contractAddresses = {
  registry: envAddress(process.env.NEXT_PUBLIC_REGISTRY_ADDRESS, DEFAULT_ADDRESSES.registry),
  factory: envAddress(process.env.NEXT_PUBLIC_FACTORY_ADDRESS, DEFAULT_ADDRESSES.factory),
  collection: envAddress(process.env.NEXT_PUBLIC_COLLECTION_ADDRESS, DEFAULT_ADDRESSES.collection),
  marketplace: envAddress(process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS, DEFAULT_ADDRESSES.marketplace),
} as const;

/**
 * Read-only viem client, independent of wallet connection state - used for
 * catalog/ownership/sale reads that must work even for guests (see
 * hooks/useSkillCatalog.ts, hooks/useSkillOwnership.ts,
 * hooks/useMarketplaceSales.ts). Writes (Marketplace.buy) go through wagmi
 * instead, see hooks/useBuySkill.ts.
 */
export const publicClient = createPublicClient({
  chain: giwaSepolia,
  transport: http(giwaSepolia.rpcUrls.default.http[0]),
});

/**
 * wagmi config - injected connector only (MetaMask & co.), no
 * WalletConnect/cloud projectId. `ssr: true` defers reading any persisted
 * wallet connection until after the client mounts, so Next's server-
 * rendered HTML (always "disconnected") matches the client's first paint
 * even when a wallet extension would otherwise auto-reconnect - without
 * it, Header's connect/disconnect UI hydration-mismatches for anyone with
 * a previously-connected wallet.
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

/** `0x1234…abcd` - short display form for an address (Header, Lobby wallet status, market). */
export function truncateAddress(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function explorerAddressUrl(address: string): string {
  return `${giwaSepolia.blockExplorers.default.url}/address/${address}`;
}

export function explorerTxUrl(hash: string): string {
  return `${giwaSepolia.blockExplorers.default.url}/tx/${hash}`;
}

/**
 * Decodes a Solidity `bytes32` value that was packed from an ASCII string
 * (e.g. `bytes32("WILD_DAUB")`, see contracts/src/SkillRegistry.sol's
 * SkillDef.effectType and contracts/script/SeedSkills.s.sol) back into a
 * plain string: hex-decode then strip the trailing NUL padding bytes.
 */
export function decodeEffectType(raw: string): string {
  try {
    const hex = raw.startsWith("0x") ? raw.slice(2) : raw;
    const bytes = hex.match(/.{1,2}/g) ?? [];
    let out = "";
    for (const byte of bytes) {
      const code = parseInt(byte, 16);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out || raw;
  } catch {
    return raw;
  }
}
