import { defineChain } from "viem";

/**
 * GIWA Sepolia — OP Stack L2 testnet operated by Dunamu/Upbit; the only chain
 * TheBingoFi targets today (mainnet is not live). Single source of truth for
 * server and web; override the RPC per environment at the call site, not here.
 */
export const giwaSepolia = defineChain({
  id: 91342,
  name: "GIWA Sepolia",
  nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" },
  rpcUrls: {
    default: { http: ["https://sepolia-rpc.giwa.io/"] },
  },
  blockExplorers: {
    default: { name: "GIWA Sepolia Explorer", url: "https://sepolia-explorer.giwa.io" },
  },
  testnet: true,
});

export const DEFAULT_CHAIN_ID = giwaSepolia.id;
