"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { WagmiProvider } from "wagmi";

import ProgressionProvider from "@/components/ProgressionProvider";
import { wagmiConfig } from "@/lib/chain";

/**
 * App-wide providers: wagmi (wallet connection, GIWA Sepolia - see
 * lib/chain.ts) + its required @tanstack/react-query client, plus the
 * progression provider (the single owner of GET /progression, shared by the
 * shell's PlayerChips and Home's PlayerBanner). Mounted once in
 * app/layout.tsx so every page can use these hooks (the shell's
 * connect/disconnect, /play/match's wallet link, /market's buy flow) without
 * re-wiring this per page.
 */
export default function Providers({ children }: { readonly children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ProgressionProvider>{children}</ProgressionProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
