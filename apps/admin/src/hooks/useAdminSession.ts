"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useConnection, useDisconnect } from "wagmi";

import { adminApi } from "@/lib/adminClient";
import { can, type AdminAction } from "@/lib/permissions";
import { applyMe, sameWallet, type AdminSession } from "@/lib/session";
import { sessionStore } from "@/lib/sessionStore";

const serverSnapshot = (): undefined => undefined;

/** undefined until hydrated (sessionStorage is browser-only), null when signed out. */
export function useAdminSession(): AdminSession | null | undefined {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get, serverSnapshot);
}

/** `can(action)` for the signed-in role; false while signed out. */
export function useCan(): (action: AdminAction) => boolean {
  const role = useAdminSession()?.role;
  return useCallback((action: AdminAction) => can(role, action), [role]);
}

/**
 * Keeps a stored session honest: GET /admin/me refreshes the role (a 401 signs
 * out through the client), and switching the wallet to another account signs out.
 */
export function useSessionGuard(session: AdminSession | null | undefined): void {
  const token = session?.token;
  useQuery({
    queryKey: ["me", token],
    enabled: token !== undefined,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const me = await adminApi.me();
      const current = sessionStore.get();
      if (current !== null && current.token === token) sessionStore.set(applyMe(current, me));
      return me;
    },
  });

  const { address } = useConnection();
  useEffect(() => {
    if (session && address && !sameWallet(address, session.wallet)) sessionStore.set(null);
  }, [session, address]);
}

/** Drops the session and disconnects the wallet. There is no server logout route; the token expires on its own. */
export function useSignOut(): () => void {
  const { mutate: disconnect } = useDisconnect();
  return useCallback(() => {
    sessionStore.set(null);
    disconnect();
  }, [disconnect]);
}
