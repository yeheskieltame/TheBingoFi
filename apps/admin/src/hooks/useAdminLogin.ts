"use client";

import { useMutation } from "@tanstack/react-query";
import { useConnect, useConnection, useConnectors, useDisconnect, useSignMessage } from "wagmi";

import { adminApi } from "@/lib/adminClient";
import { errorMessage } from "@/lib/errors";
import { sessionStore } from "@/lib/sessionStore";

/** Connect an injected wallet, then nonce -> personal_sign -> login. */
export function useAdminLogin() {
  const { address } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutateAsync: signMessage } = useSignMessage();

  const signIn = useMutation({
    mutationFn: async (wallet: string) => {
      const { message } = await adminApi.nonce(wallet);
      const signature = await signMessage({ message });
      sessionStore.set(await adminApi.login(message, signature));
    },
  });

  const connector = connectors[0];
  const error = signIn.error ?? connect.error;

  return {
    address,
    hasConnector: connector !== undefined,
    connecting: connect.isPending,
    signingIn: signIn.isPending,
    error: error ? errorMessage(error) : null,
    connect: () => {
      signIn.reset();
      if (connector) connect.mutate({ connector });
    },
    signIn: () => {
      if (address) signIn.mutate(address);
    },
    disconnect: () => {
      signIn.reset();
      connect.reset();
      disconnect();
    },
  };
}
