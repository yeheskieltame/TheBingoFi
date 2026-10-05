"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";

import { isRetryable } from "@/lib/api";
import { wagmiConfig } from "@/lib/chain";
import { sessionStore } from "@/lib/sessionStore";

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => failureCount < 2 && isRetryable(error),
      },
    },
  });
}

/** wagmi + react-query; signing out (or a 401) drops every cached response. */
export function Providers({ children }: { readonly children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);

  useEffect(
    () =>
      sessionStore.subscribe(() => {
        if (sessionStore.get() === null) queryClient.clear();
      }),
    [queryClient],
  );

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
