"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAccount, useSignMessage } from "wagmi";

import { getWalletLinked } from "@/lib/api";
import { ensureIdentity } from "@/lib/identity";
import { capturePendingReferral } from "@/lib/referral";
import { routeLoginAck } from "@/lib/session";
import {
  getServerSessionSnapshot,
  getSessionSnapshot,
  notifySessionStorageChanged,
  setSessionWalletState,
  subscribeSession,
} from "@/lib/sessionStore";
import { getSocket } from "@/lib/socket";
import { proveWallet } from "@/lib/walletAuth";
import {
  clearGuestIdentity,
  getStoredAccountId,
  getWalletSessions,
  migrateLegacyNicknameTo,
  setNicknameFor,
  setWalletSession,
} from "@/lib/storage";

/**
 * The single source of "who am I right now" (Phase 17, spec §4) - mounted in
 * components/Providers.tsx INSIDE wagmi (it needs `useAccount`) and OUTSIDE
 * ProgressionProvider (which takes its accountId from here). It does three
 * jobs:
 *
 *  1. Pushes the wagmi connection state into lib/sessionStore.ts, which is
 *     what makes a wallet-bound session appear the moment its wallet
 *     connects and VANISH the moment it disconnects (the user ruling
 *     2026-09-05). Consumers read the derived snapshot via `useSession`.
 *  2. Runs the sign-in flow (spec §4.3): a wallet connects with no stored
 *     session for its address -> probe `GET /wallet/:address` (no signature
 *     prompt for unlinked wallets, ever) -> if linked, a SIWE "login"
 *     challenge (lib/walletAuth.ts) -> `wallet:login`, storing the rotated credential under the
 *     address. ONE automatic attempt per address per page-load; a rejected
 *     signature downgrades silently to guest, and the chip menu's
 *     "Sign in with wallet" entry (`signInWithWallet`) is the manual retry.
 *  3. Re-handshakes the shared socket when the active account changes while
 *     connected (lib/identity.ts re-keys per session), so quest/progression
 *     attribution follows what the UI presents.
 *
 * A fresh/locked session renders the existing fresh-guest state everywhere -
 * no new visual states (spec §4.4).
 */
export interface SessionContextValue {
  /** The active session's stable accountId, or null for a fresh guest. */
  readonly accountId: string | null;
  /** "wallet" while a wallet-bound session is presented (its wallet is connected), else "guest". */
  readonly kind: "guest" | "wallet";
  /** The active account's nickname - account-scoped, with the guest flow's legacy fallback (lib/storage.ts's `getNicknameFor`). */
  readonly nickname: string;
  /** Writes the nickname into the ACTIVE account's scope (legacy global for a pre-handshake guest) and re-renders every consumer. */
  readonly setNickname: (value: string) => void;
  /** True while the connected wallet has a linked account but no live session here - the chip menu renders its sign-in entry on this. */
  readonly canSignInWithWallet: boolean;
  /** Manual `wallet:login` retry (the menu entry). Failures stay silent - the session simply remains guest. */
  readonly signInWithWallet: () => void;
}

export const SessionContext = createContext<SessionContextValue | null>(null);

/** Read the active session. Must be used inside <SessionProvider> (mounted app-wide in components/Providers.tsx). */
export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside <SessionProvider> (see components/Providers.tsx)");
  return context;
}

export default function SessionProvider({ children }: { readonly children: React.ReactNode }) {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const snapshot = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot);

  const lower = isConnected && address ? address.toLowerCase() : null;

  /**
   * The linked-wallet probe result for the CONNECTED address (spec §4.3's
   * "decide without prompting a signature"). Tagged with its address so a
   * switch can never show a stale answer for the wrong wallet.
   */
  const [linkedProbe, setLinkedProbe] = useState<{ readonly address: string; readonly linked: boolean } | null>(null);

  /** Addresses the AUTOMATIC sign-in already ran for this page-load - the never-loop guarantee. The manual menu entry bypasses this. */
  const attempted = useRef(new Set<string>());

  // Job 1: the wagmi connection is the store's second input - push it on
  // every connect/disconnect/switch. Declared FIRST so the store is current
  // before the sign-in effect below reads it.
  useEffect(() => {
    setSessionWalletState({ connected: isConnected, address });
  }, [isConnected, address]);

  /**
   * The shared sign-in flow: challenge -> sign -> wallet:login over the shared
   * socket (lib/socket.ts). Every failure path returns silently - the
   * session simply stays guest (spec §4.3). Socket.IO buffers emits until
   * connected, so connecting here is safe even before the handshake lands;
   * the connection is left open (closing it could race a room screen that
   * mounted meanwhile - room screens manage connect/disconnect themselves).
   */
  const signIn = useCallback(
    async (target: string) => {
      const socket = getSocket();
      if (!socket.connected) socket.connect();

      // Challenge refused or signature rejected - silent downgrade to guest.
      const proof = await proveWallet(socket, target, "login", (message) => signMessageAsync({ message }));
      if (!proof.ok) return;

      socket.emit("wallet:login", { message: proof.message, signature: proof.signature }, (res) => {
        if (!res.ok) return; // WALLET_NO_ACCOUNT / in-room / bad signature - stay guest.
        // The rotated credential is the wallet's session now (server/API.md:
        // one live bearer token per account) - and when the guest slot holds
        // THE SAME account, this very rotation killed its token, so the twin
        // is cleared (and the legacy nickname migrated) rather than left to
        // re-present the wallet-bound account's data after a disconnect.
        // lib/session.ts's routeLoginAck decides, this applies.
        const decision = routeLoginAck(
          { playerId: res.playerId, token: res.token, wallet: res.wallet },
          getStoredAccountId(),
        );
        setWalletSession(decision.address, decision.slot);
        if (decision.clearGuestSlot) clearGuestIdentity();
        if (decision.migrateLegacyNickname) migrateLegacyNicknameTo(res.playerId);
        notifySessionStorageChanged();
      });
    },
    [signMessageAsync],
  );

  // Whether the CONNECTED address has a live stored session right now (the
  // active session IS that wallet). Part of the probe effect's deps: when a
  // stored session is dropped as stale mid-page (its token rotated on
  // another device, routeHelloAck removes the entry) this flips false and
  // re-arms the probe, so the menu re-OFFERS sign-in without a reload. The
  // `attempted` gate still caps the AUTOMATIC prompt at one per address per
  // page-load, so a re-probe never auto-prompts a second signature.
  const hasSessionForConnected =
    lower !== null && snapshot.active.kind === "wallet" && snapshot.active.address === lower;

  // Job 2: probe + one automatic sign-in per address per page-load. A stale
  // probe for a previous address needs no clearing here: it is tagged with
  // the address it answered for, and `canSignInWithWallet` below only
  // honors a tag matching the CURRENTLY connected address.
  useEffect(() => {
    if (!isConnected || !address || hasSessionForConnected) return;
    const target = address.toLowerCase();
    if (getWalletSessions()[target]) return; // Session already stored - reconnect restores it with no signature.
    let cancelled = false;
    (async () => {
      const res = await getWalletLinked(target);
      if (cancelled) return;
      const linked = res.ok && res.data.linked;
      setLinkedProbe({ address: target, linked });
      if (!linked) return; // Unlinked wallet: stay guest silently, never prompt.
      if (attempted.current.has(target)) return;
      attempted.current.add(target);
      void signIn(target);
    })();
    return () => {
      cancelled = true;
    };
  }, [isConnected, address, hasSessionForConnected, signIn]);

  // Job 3: if the shared socket is live while the active account changes
  // (wallet connect/disconnect/switch, a stored session appearing), re-run
  // the identity handshake so the socket's attached account follows the UI.
  // ensureIdentity is keyed per session, so an unchanged session is a no-op,
  // and a disconnected socket is left alone (its next connection's flows -
  // hooks/useRoom.ts, hooks/usePlaza.ts - handshake themselves).
  // `?ref=CODE` on whatever page the visitor lands on (lib/referral.ts).
  useEffect(() => capturePendingReferral(window.location.search), []);

  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected) return;
    ensureIdentity(socket).catch(() => {
      // Best-effort, like every ensureIdentity call site.
    });
  }, [snapshot.accountId]);

  const setNickname = useCallback((value: string) => {
    setNicknameFor(getSessionSnapshot().accountId, value);
    notifySessionStorageChanged();
  }, []);

  const signInWithWallet = useCallback(() => {
    if (lower === null) return;
    void signIn(lower);
  }, [lower, signIn]);

  const canSignInWithWallet =
    lower !== null &&
    snapshot.active.kind === "guest" &&
    linkedProbe !== null &&
    linkedProbe.address === lower &&
    linkedProbe.linked;

  return (
    <SessionContext.Provider
      value={{
        accountId: snapshot.accountId,
        kind: snapshot.active.kind,
        nickname: snapshot.nickname,
        setNickname,
        canSignInWithWallet,
        signInWithWallet,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
