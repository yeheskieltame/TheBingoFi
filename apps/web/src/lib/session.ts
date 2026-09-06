/**
 * Pure active-session selection and `identity:hello` ack routing for
 * wallet-bound sessions (Phase 17, spec engineering/specs/
 * 2026-09-05-wallet-bound-sessions-design.md §4). No storage, no socket, no
 * React in here - lib/sessionStore.ts feeds these functions what it read and
 * applies what they decide, so the two rules this phase exists for stay
 * unit-testable (session.test.ts):
 *
 *  - A wallet-bound session may be presented ONLY while its wallet is
 *    connected (the user ruling 2026-09-05: the data must vanish from the UI
 *    the moment the wallet disconnects).
 *  - A guest session behaves exactly as before this phase.
 */

/** One stored credential pair - the same `{ token, playerId-as-accountId }` an `identity:hello` or `wallet:login` ack carries. */
export interface SessionSlot {
  readonly token: string;
  readonly accountId: string;
}

/** What the client knows about the wallet CONNECTION (a wagmi/client-side concept the server never sees - see server/API.md's "Wallet login (sessions)"). */
export interface SessionWalletState {
  readonly connected: boolean;
  readonly address?: string;
}

/** Everything localStorage holds that could become the active session (lib/storage.ts): the legacy guest slot plus the per-address wallet-session map. */
export interface StoredSessions {
  readonly guest: SessionSlot | null;
  readonly walletSessions: Readonly<Record<string, SessionSlot>>;
}

/**
 * The one session the UI is allowed to present right now. `kind: "guest"`
 * with a null slot is the fresh-guest state (nothing stored, or everything
 * stored is wallet-bound and locked away) - consumers render exactly the
 * existing fresh-guest UI for it, no new visual states.
 */
export type ActiveSession =
  | { readonly kind: "wallet"; readonly address: string; readonly slot: SessionSlot }
  | { readonly kind: "guest"; readonly slot: SessionSlot | null };

/**
 * Spec §4.2, verbatim:
 *  - Wallet connected with address A: `walletSessions[A]` if present, else
 *    the guest slot (a guest playing with a wallet connected is normal -
 *    linking upgrades it, and the hello migration then moves the slot).
 *  - No wallet connected: the guest slot only. Wallet sessions are NEVER
 *    eligible while disconnected.
 * Addresses are lowercased before lookup (the map is keyed lowercase, wagmi
 * reports checksummed).
 */
export function selectSession(wallet: SessionWalletState, stored: StoredSessions): ActiveSession {
  if (wallet.connected && wallet.address) {
    const address = wallet.address.toLowerCase();
    const slot = stored.walletSessions[address];
    if (slot) return { kind: "wallet", address, slot };
  }
  return { kind: "guest", slot: stored.guest };
}

/** The `identity:hello` ack fields the routing decision needs (`IdentityHelloAckData` minus nothing - see @thebingofi/protocol). */
export interface HelloAck {
  readonly playerId: string;
  readonly token: string;
  readonly wallet: string | null;
}

/** Where the token that was handshaken came from - which stored slot supplied it, if any. */
export type HelloSource =
  { readonly kind: "guest" } | { readonly kind: "wallet"; readonly address: string } | { readonly kind: "none" };

/**
 * What lib/identity.ts must do to storage after an `identity:hello` ack -
 * decided purely from the ack and where the sent token came from.
 */
export interface HelloDecision {
  /**
   * Where the acked `{ token, accountId }` pair belongs - or null to discard
   * it entirely (see the stale-token case below: the server minted an orphan
   * guest that must not clobber the real guest slot).
   */
  readonly store: { readonly target: "wallet"; readonly address: string } | { readonly target: "guest" } | null;
  /** The credential pair to store (when `store` is non-null). */
  readonly slot: SessionSlot;
  /** The guest slot's token turned out wallet-bound - it has MOVED into `walletSessions`, clear the guest keys (spec §4.1's migration). */
  readonly clearGuestSlot: boolean;
  /** A `walletSessions` entry (lowercase address) whose token is dead or re-homed - remove it. Null when nothing is stale. */
  readonly removeWalletSession: string | null;
  /**
   * The legacy global nickname belonged to the guest-slot account that just
   * turned out wallet-bound - move it to `thebingofi:nickname:<accountId>`
   * so it vanishes from the guest UI along with the rest of the account.
   */
  readonly migrateLegacyNickname: boolean;
}

/**
 * Routes an `identity:hello` ack into storage decisions:
 *
 *  - `wallet != null`: the account is wallet-bound - store the pair under
 *    `walletSessions[wallet]`. If the token came from the GUEST slot, this
 *    is the spec §4.1 migration (clear the guest slot + move the legacy
 *    nickname); if it came from a wallet entry under a DIFFERENT address
 *    (the account was re-linked elsewhere), remove that stale entry.
 *  - `wallet == null` for a token that came from a wallet entry: that
 *    stored session is STALE - `wallet:login` elsewhere rotated its token
 *    and the server silently minted a brand-new guest (see server/API.md's
 *    one-live-token rule). Remove the dead entry, and NEVER present the
 *    minted guest as the wallet account: keep it as the guest slot only when
 *    there is no real guest slot to clobber, otherwise discard it (the
 *    caller then re-handshakes with the real guest credential).
 *  - `wallet == null` otherwise: today's guest flow - store in the guest
 *    slot, byte-for-byte.
 */
export function routeHelloAck(ack: HelloAck, source: HelloSource, hasGuestSlot: boolean): HelloDecision {
  const slot: SessionSlot = { token: ack.token, accountId: ack.playerId };

  if (ack.wallet !== null) {
    const address = ack.wallet.toLowerCase();
    const sourceAddress = source.kind === "wallet" ? source.address.toLowerCase() : null;
    return {
      store: { target: "wallet", address },
      slot,
      clearGuestSlot: source.kind === "guest",
      removeWalletSession: sourceAddress !== null && sourceAddress !== address ? sourceAddress : null,
      migrateLegacyNickname: source.kind === "guest",
    };
  }

  if (source.kind === "wallet") {
    return {
      store: hasGuestSlot ? null : { target: "guest" },
      slot,
      clearGuestSlot: false,
      removeWalletSession: source.address.toLowerCase(),
      migrateLegacyNickname: false,
    };
  }

  return {
    store: { target: "guest" },
    slot,
    clearGuestSlot: false,
    removeWalletSession: null,
    migrateLegacyNickname: false,
  };
}

/** The `wallet:login` ack fields the routing decision needs (`WalletLoginAckData` - see @thebingofi/protocol). */
export interface LoginAck {
  readonly playerId: string;
  readonly token: string;
  readonly wallet: string;
}

/** What components/SessionProvider.tsx must apply to storage after a successful `wallet:login`. */
export interface LoginDecision {
  /** Lowercased address the rotated credential is stored under. */
  readonly address: string;
  readonly slot: SessionSlot;
  /**
   * The guest slot holds THE SAME account that just signed in: this very
   * login rotated its token dead, and a twin left behind would keep
   * re-presenting the wallet-bound account's data (fetched by accountId
   * over HTTP) as a guest after the wallet disconnects - the phase's
   * reported bug, back on exactly the pre-phase browsers. Clear it.
   */
  readonly clearGuestSlot: boolean;
  /** Move the legacy global nickname to the account's scoped key along with the slot (same rule as the hello migration). */
  readonly migrateLegacyNickname: boolean;
}

/**
 * Routes a successful `wallet:login` ack into storage decisions - the
 * sign-in twin of `routeHelloAck`. `guestSlotAccountId` is what the guest
 * slot currently holds (null when empty).
 */
export function routeLoginAck(ack: LoginAck, guestSlotAccountId: string | null): LoginDecision {
  const guestTwin = guestSlotAccountId !== null && guestSlotAccountId === ack.playerId;
  return {
    address: ack.wallet.toLowerCase(),
    slot: { token: ack.token, accountId: ack.playerId },
    clearGuestSlot: guestTwin,
    migrateLegacyNickname: guestTwin,
  };
}
