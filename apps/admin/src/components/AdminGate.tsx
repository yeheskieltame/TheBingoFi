"use client";

import type { ReactNode } from "react";

import { AppShell } from "@/components/AppShell";
import { LoginView } from "@/components/LoginView";
import { Loading } from "@/components/ui";
import { useAdminLogin } from "@/hooks/useAdminLogin";
import { useAdminSession, useSessionGuard, useSignOut } from "@/hooks/useAdminSession";
import { API_URL } from "@/lib/api";

/** Signed out: the login screen. Signed in: the shell around the page. */
export function AdminGate({ children }: { readonly children: ReactNode }) {
  const session = useAdminSession();
  useSessionGuard(session);
  const signOut = useSignOut();
  const login = useAdminLogin();

  if (session === undefined) {
    return (
      <main className="p-4">
        <Loading />
      </main>
    );
  }

  if (session === null) {
    return (
      <LoginView
        apiUrl={API_URL}
        address={login.address}
        hasConnector={login.hasConnector}
        connecting={login.connecting}
        signingIn={login.signingIn}
        error={login.error}
        onConnect={login.connect}
        onSignIn={login.signIn}
        onDisconnect={login.disconnect}
      />
    );
  }

  return (
    <AppShell wallet={session.wallet} role={session.role} apiUrl={API_URL} onSignOut={signOut}>
      {children}
    </AppShell>
  );
}
