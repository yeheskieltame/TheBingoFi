/**
 * The module-level active-session store (Phase 17, spec §4) - the ONE place
 * "who am I right now" is computed, so React consumers (via
 * components/SessionProvider.tsx's `useSession`) and plain callers in
 * effects/handlers (lib/identity.ts's `ensureIdentity`, /play/match's
 * join-on-mount nickname) read the same answer.
 *
 * It derives `selectSession(walletState, storage)` (lib/session.ts) from two
 * inputs it does not own:
 *  - the wagmi wallet connection, pushed in by SessionProvider
 *    (`setSessionWalletState`) - the server cannot see it, the store cannot
 *    poll it;
 *  - localStorage (lib/storage.ts), re-read after every session-relevant
 *    write (`notifySessionStorageChanged`) - localStorage has no same-tab
 *    change event, so writers tell the store.
 *
 * Snapshot discipline (the repo's twice-shipped bug class): `getSessionSnapshot`
 * is a `useSyncExternalStore` snapshot getter, so it MUST return a stable
 * reference between changes - the snapshot is cached and only replaced when
 * a recompute actually differs (`sameSnapshot`), never rebuilt per call.
 */

import { clampNickname } from "./playerName.ts";
import { selectSession, type ActiveSession, type SessionWalletState } from "./session.ts";
import { getNicknameFor, getStoredAccountId, getStoredIdentityToken, getWalletSessions } from "./storage.ts";

export interface SessionSnapshot {
  /** The one session the UI may present - see lib/session.ts's selection rules. */
  readonly active: ActiveSession;
  /** The active session's stable accountId, or null for a fresh guest (nothing to fetch, nothing to show). */
  readonly accountId: string | null;
  /** The active account's nickname (account-scoped, legacy-global for guests - lib/storage.ts's `getNicknameFor`). */
  readonly nickname: string;
}

/**
 * What the server (and the first hydration pass) sees: a fresh guest. A
 * stable constant, so SSR markup and the pre-reconcile client render agree -
 * the same trick as hooks/useDailyChallenge.ts's null server snapshot.
 */
const SERVER_SNAPSHOT: SessionSnapshot = {
  active: { kind: "guest", slot: null },
  accountId: null,
  nickname: "",
};

let walletState: SessionWalletState = { connected: false };
let cached: SessionSnapshot | null = null;
const listeners = new Set<() => void>();

function compute(): SessionSnapshot {
  const token = getStoredIdentityToken();
  const guestAccountId = getStoredAccountId();
  const guest = token !== null && guestAccountId !== null ? { token, accountId: guestAccountId } : null;
  const active = selectSession(walletState, { guest, walletSessions: getWalletSessions() });
  const accountId = active.slot?.accountId ?? null;
  return { active, accountId, nickname: getNicknameFor(accountId) };
}

function sameSnapshot(a: SessionSnapshot, b: SessionSnapshot): boolean {
  if (a.accountId !== b.accountId || a.nickname !== b.nickname) return false;
  if (a.active.kind !== b.active.kind) return false;
  if (a.active.kind === "wallet" && b.active.kind === "wallet" && a.active.address !== b.active.address) return false;
  const aSlot = a.active.slot;
  const bSlot = b.active.slot;
  if (aSlot === null || bSlot === null) return aSlot === bSlot;
  return aSlot.token === bSlot.token && aSlot.accountId === bSlot.accountId;
}

function refresh(): void {
  const next = compute();
  if (cached !== null && sameSnapshot(cached, next)) return;
  cached = next;
  for (const listener of [...listeners]) listener();
}

/** `useSyncExternalStore` snapshot getter - stable reference between changes (see the module doc). Safe to call from plain effects/handlers too. */
export function getSessionSnapshot(): SessionSnapshot {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (cached === null) cached = compute();
  return cached;
}

/** The matching `getServerSnapshot`: always the fresh-guest constant. */
export function getServerSessionSnapshot(): SessionSnapshot {
  return SERVER_SNAPSHOT;
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * SessionProvider pushes the wagmi connection state here whenever it changes
 * (connect, disconnect, address switch). The address is normalized to
 * lowercase once, so every downstream lookup key agrees.
 */
export function setSessionWalletState(next: SessionWalletState): void {
  const address = next.connected ? next.address?.toLowerCase() : undefined;
  if (walletState.connected === next.connected && walletState.address === address) return;
  walletState = { connected: next.connected, address };
  refresh();
}

/** Call after any write that can change the active session or its nickname (wallet-session store, guest slot, nickname) - localStorage has no same-tab event. */
export function notifySessionStorageChanged(): void {
  if (typeof window === "undefined") return;
  refresh();
}

/**
 * The active session's nickname for plain (non-React) callers -
 * /play/match's join-on-mount flow. For a guest this resolves through the
 * same legacy fallback `getStoredNickname` served before this phase, so the
 * brand-new-guest room-join default is unchanged.
 */
export function getSessionNickname(): string {
  // What the server is sent: a name stored before the inputs were capped still enters a room.
  return clampNickname(getSessionSnapshot().nickname);
}
