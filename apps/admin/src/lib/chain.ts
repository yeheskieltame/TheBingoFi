/**
 * Wallet wiring for the sign-in signature only: GIWA Sepolia from
 * @thebingofi/chain (optional NEXT_PUBLIC_RPC_URL override), injected connector.
 */

import { giwaSepolia as baseChain } from "@thebingofi/chain";
import { defineChain, http } from "viem";
import { createConfig, injected } from "wagmi";

export const giwaSepolia = process.env.NEXT_PUBLIC_RPC_URL
  ? defineChain({ ...baseChain, rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_RPC_URL] } } })
  : baseChain;

/** `ssr: true` defers the persisted connection until after mount, so server HTML matches the first paint. */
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
