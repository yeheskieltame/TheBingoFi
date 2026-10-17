"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { WagmiProvider } from "wagmi";

import { useLocale } from "@thebingofi/i18n/react";

import ProgressionProvider from "@/components/ProgressionProvider";
import SessionProvider from "@/components/SessionProvider";
import { wagmiConfig } from "@/lib/chain";

/**
 * App-wide providers: wagmi (wallet connection, GIWA Sepolia - see
 * lib/chain.ts) + its required @tanstack/react-query client, then the
 * SESSION provider (Phase 17: the single owner of "who am I right now" -
 * wallet-bound sessions are presented only while their wallet is connected,
 * see components/SessionProvider.tsx), then the progression provider (the
 * single owner of GET /progression, shared by the shell's PlayerChips and
 * Home's PlayerBanner - it takes its accountId from the session). Mounted
 * once in app/layout.tsx so every page can use these hooks (the shell's
 * connect/disconnect, /play/match's wallet link, /market's buy flow) without
 * re-wiring this per page. Order matters: Session needs wagmi's useAccount,
 * Progression needs Session's accountId.
 */
export default function Providers({ children }: { readonly children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const locale = useLocale();

  useEffect(() => {
    if (locale === document.documentElement.lang) delete document.documentElement.dataset.localePending;
  }, [locale]);

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <ProgressionProvider>{children}</ProgressionProvider>
        </SessionProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
