/**
 * Centralized `identity:hello` handshake (server/API.md's "Identity (stable
 * account)" section) - the ONE place `web/` emits this event, so hooks that
 * both want a stable accountId attached to the shared socket (hooks/
 * useRoom.ts, hooks/usePlaza.ts) never race each other into sending two
 * `identity:hello`s for the same connection.
 *
 * Phase 17 (wallet-bound sessions, spec §4.5): the token sent is the ACTIVE
 * session's (lib/sessionStore.ts) - the guest slot's, or the connected
 * wallet's stored session - never a raw localStorage read. The ack is routed
 * through lib/session.ts's `routeHelloAck`, which is where the spec §4.1
 * migration happens (a guest-slot token that turns out wallet-bound moves
 * into `walletSessions` and vanishes from the guest UI) and where a
 * rotated-away wallet token is recognized as stale (the server silently
 * mints a fresh guest for a dead token - it must never be presented as the
 * wallet account).
 *
 * `playerId` in the ack is the STABLE accountId (NOT the ephemeral per-room
 * seat id `room:create`/`room:join`/etc. return under the same field name -
 * see lib/storage.ts's doc comment and server/API.md's confusing-on-purpose
 * naming note). We call it `accountId` everywhere on this side to avoid
 * perpetuating that confusion in the frontend.
 */

import { claimPendingReferral } from "@/lib/referral";
import { routeHelloAck, type ActiveSession, type HelloSource } from "@/lib/session";
import { getSessionSnapshot, notifySessionStorageChanged } from "@/lib/sessionStore";
import type { AppSocket } from "@/lib/socket";
import {
  clearGuestIdentity,
  getStoredAccountId,
  getStoredIdentityToken,
  migrateLegacyNicknameTo,
  removeWalletSession,
  setStoredAccountId,
  setStoredIdentityToken,
  setWalletSession,
} from "@/lib/storage";

export interface IdentityResult {
  readonly accountId: string;
  readonly token: string;
}

/**
 * One handshake promise per socket connection, KEYED by the session it was
 * made for. The original pre-phase cache reset only on "disconnect", which is
 * exactly the bug class this phase kills: a wallet connect/disconnect/switch
 * changes the ACTIVE session mid-connection, and a stale cached promise
 * would keep answering with the previous session's account. Now a caller
 * whose active session no longer matches the cached key re-handshakes -
 * serialized behind the previous handshake, so there is still only ever ONE
 * `identity:hello` in flight per socket at a time (the promise chain is the
 * lock, same construction as before).
 */
interface PendingEntry {
  key: string;
  readonly promise: Promise<IdentityResult>;
}

const pendingBySocket = new WeakMap<AppSocket, PendingEntry>();

/** A key that changes exactly when the credential that `identity:hello` would send changes. */
function sessionKey(active: ActiveSession): string {
  if (active.kind === "wallet") return `wallet:${active.address}:${active.slot.token}`;
  return active.slot ? `guest:${active.slot.token}` : "guest:none";
}

function emitHello(
  socket: AppSocket,
  token: string | undefined,
): Promise<{ playerId: string; token: string; wallet: string | null }> {
  return new Promise((resolve, reject) => {
    socket.emit("identity:hello", { token }, (res) => {
      if (!res.ok) {
        reject(new Error(res.error));
        return;
      }
      resolve({ playerId: res.playerId, token: res.token, wallet: res.wallet });
    });
  });
}

/**
 * One handshake round: send the active session's token, route the ack into
 * storage (lib/session.ts's `routeHelloAck` decides, this applies), notify
 * the session store. If the account the ack resolved is NOT the account now
 * active - a stale rotated-away wallet token whose minted guest was
 * discarded, or the session changed mid-flight - re-handshake ONCE with the
 * now-active credential, so the socket ends attached to the account the UI
 * presents (quest/progression attribution follows the socket's account).
 */
async function handshake(socket: AppSocket): Promise<IdentityResult> {
  for (let attempt = 0; ; attempt++) {
    const active = getSessionSnapshot().active;
    const source: HelloSource =
      active.kind === "wallet"
        ? { kind: "wallet", address: active.address }
        : active.slot
          ? { kind: "guest" }
          : { kind: "none" };

    const ack = await emitHello(socket, active.slot?.token);

    // Evaluated BEFORE the decision is applied - "was there a guest slot to
    // protect from being clobbered by a minted orphan guest".
    const hasGuestSlot = getStoredIdentityToken() !== null && getStoredAccountId() !== null;
    const decision = routeHelloAck(ack, source, hasGuestSlot);

    if (decision.removeWalletSession !== null) removeWalletSession(decision.removeWalletSession);
    if (decision.clearGuestSlot) clearGuestIdentity();
    if (decision.migrateLegacyNickname) migrateLegacyNicknameTo(ack.playerId);
    if (decision.store !== null) {
      if (decision.store.target === "wallet") {
        setWalletSession(decision.store.address, decision.slot);
      } else {
        setStoredIdentityToken(decision.slot.token);
        setStoredAccountId(decision.slot.accountId);
      }
    }
    notifySessionStorageChanged();

    const after = getSessionSnapshot();
    if (attempt > 0 || after.accountId === null || after.accountId === ack.playerId) {
      return { accountId: ack.playerId, token: ack.token };
    }
  }
}

/**
 * Ensures this socket has completed (or attempted) the identity handshake
 * FOR THE CURRENTLY ACTIVE SESSION, and returns the resulting
 * `{ accountId, token }` - persisting the pair to the session's storage slot
 * as a side effect (see `handshake`).
 *
 * Best-effort by design: `identity:hello` is optional server-side (an
 * anonymous per-connection identity is created automatically the first time
 * one is needed - see server/API.md), so callers should NEVER let a
 * rejection here block gameplay. The convention in this codebase is
 * `ensureIdentity(socket).catch(() => {})` followed by proceeding with the
 * action regardless (see hooks/useRoom.ts's `withIdentity`, hooks/
 * usePlaza.ts's connect effect).
 */
export function ensureIdentity(socket: AppSocket): Promise<IdentityResult> {
  const key = sessionKey(getSessionSnapshot().active);
  const existing = pendingBySocket.get(socket);
  if (existing && existing.key === key) return existing.promise;

  // Serialize behind any in-flight handshake (success or failure) so two
  // hellos never race on one socket.
  const prior = existing ? existing.promise.catch(() => undefined) : Promise.resolve(undefined);
  const entry: PendingEntry = { key, promise: prior.then(() => handshake(socket)) };
  pendingBySocket.set(socket, entry);

  entry.promise.then(
    (result) => {
      claimPendingReferral(socket);
      if (pendingBySocket.get(socket) !== entry) return;
      // Re-key to what the handshake actually landed on (routing may have
      // rotated/moved slots), so an unchanged session hits the cache next
      // call. If the socket somehow ended attached to a non-active account
      // (a mid-flight session change past the retry), poison the key so the
      // next caller re-handshakes.
      const after = getSessionSnapshot();
      entry.key = after.accountId === result.accountId ? sessionKey(after.active) : "stale:re-handshake";
    },
    () => {
      // Forgotten, so the next caller tries again: the server refuses an
      // account switch while this socket holds a seat, and the switch should
      // land once the seat is given up. Callers treat identity as best-effort.
      if (pendingBySocket.get(socket) === entry) pendingBySocket.delete(socket);
    },
  );

  socket.once("disconnect", () => {
    if (pendingBySocket.get(socket) === entry) pendingBySocket.delete(socket);
  });

  return entry.promise;
}

/**
 * Says hello as a SPECIFIC account (`token`) without touching stored
 * sessions or the active one: a reconnect takes back the seat its account
 * holds even when the UI has switched session since (hooks/useRoom.ts). The
 * next ensureIdentity re-handshakes as the active session, which the server
 * lets through once the seat is given up.
 */
export function helloAs(socket: AppSocket, token: string): Promise<IdentityResult> {
  const existing = pendingBySocket.get(socket);
  const prior = existing ? existing.promise.catch(() => undefined) : Promise.resolve(undefined);
  const entry: PendingEntry = {
    key: "stale:re-handshake",
    promise: prior.then(() => emitHello(socket, token)).then((ack) => ({ accountId: ack.playerId, token: ack.token })),
  };
  pendingBySocket.set(socket, entry);
  socket.once("disconnect", () => {
    if (pendingBySocket.get(socket) === entry) pendingBySocket.delete(socket);
  });
  return entry.promise;
}

/**
 * Immediately adopts a JUST-LINKED wallet (hooks/useRoom.ts's `linkWallet`
 * success path): the active GUEST slot's account now has `players.wallet`
 * set server-side, so by the user ruling its presentation must become
 * wallet-gated NOW - not at the next connection's hello migration. Moves the
 * guest slot into `walletSessions[address]` and migrates the nickname, the
 * same moves `routeHelloAck` would decide at the next handshake. No-op
 * unless the active session IS a populated guest slot (linking from a
 * wallet-bound session has nothing to move).
 */
export function adoptLinkedWallet(address: string): void {
  const snap = getSessionSnapshot();
  if (snap.active.kind !== "guest" || snap.active.slot === null) return;
  const { token, accountId } = snap.active.slot;
  setWalletSession(address.toLowerCase(), { token, accountId });
  clearGuestIdentity();
  migrateLegacyNicknameTo(accountId);
  notifySessionStorageChanged();
}
