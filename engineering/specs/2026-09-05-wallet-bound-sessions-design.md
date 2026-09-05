# Wallet-Bound Sessions (Phase 17)

## 1. Problem

Identity is a guest-first bearer token in localStorage (`identity:hello`).
Wallet linking (`wallet:link`) writes `players.wallet` but changes nothing
about how a session is established or presented:

- **The reported bug**: an account with a linked wallet keeps rendering its
  name/level/XP/streak after the wallet disconnects — the UI reads
  localStorage, never wagmi. The user ruling (2026-09-05): *a wallet-linked
  account's data must vanish from the UI the moment its wallet disconnects.*
- **The real auth gap**: there is NO login by wallet. A linked wallet cannot
  recover its account on a new device or after cleared storage —
  `wallet:link` from a fresh account answers `WALLET_ALREADY_LINKED` and the
  account is unreachable forever. The wallet is an attribute, not a
  credential.

Honest scoping: the screenshot is not a cross-user data leak (the data came
from that browser's own token). The fix is a session model, not a patch.

## 2. Identity model (binding)

Two kinds of account, one rule each:

- **Guest account** (`players.wallet IS NULL`): exactly today's flow —
  local token, no wallet needed, always playable (CLAUDE.md's guest
  guarantee). Untouched.
- **Wallet-bound account** (`players.wallet` set): the wallet IS the
  identity. Its session may be **presented and used only while that wallet
  is connected** (client-enforced presentation + credential scoping), and
  the wallet signature is a first-class login credential (server-enforced).

## 3. Server & protocol

1. `identity:hello` ack gains `wallet: string | null` — the account's linked
   address (lowercase) or null. Additive; existing clients unaffected.
2. New socket event `wallet:login { address, signature }` (nonce from the
   existing `wallet:nonce`, same signature verification as `wallet:link`):
   - Looks up the account linked to `address`. None → new error code
     `WALLET_NO_ACCOUNT` (the client falls back to guest / offers linking).
   - Found → **rotates the account token** (new 32-byte token, hash
     replaces `players.token_hash`) and acks `{ playerId, token, wallet }`,
     attaching the account to the socket like `identity:hello` does.
   - Token rotation means the previous token is dead: one live bearer token
     per account; any other device re-enters via its own `wallet:login`
     signature. This is deliberate (revocation on every login).
   - Rejected while the socket is in a room (new code
     `WALLET_LOGIN_IN_ROOM`) — switching accounts mid-room would corrupt
     quest/progression attribution.
3. New HTTP `GET /wallet/:address` → `{ linked: boolean }` — lets the
   client decide whether to offer/attempt sign-in WITHOUT prompting a
   signature first. Deliberately boolean-only (no accountId leak).
4. `IdentityStore` grows `loginByWallet(wallet)` and `hello` returns the
   linked wallet; both backends (in-memory + Postgres). No schema change
   (`players.wallet` is already `UNIQUE`).
5. `apps/server/API.md`: "Identity" and "Wallet link" sections updated, new
   "Wallet login (sessions)" section; the token-rotation and one-live-token
   rules documented.

The server keeps accepting a valid bearer token from `identity:hello` for
wallet-bound accounts — the server cannot see wallet "connection" (that is a
client-side concept), so presentation gating is the client's job (§4), while
possession of the credential stays equivalent to today. What the server adds
is the signature path in, rotation, and the lookup.

## 4. Web session model

1. **Credential storage split** (`lib/storage.ts`):
   - Guest slot: today's `identityToken`/`accountId` keys — now ONLY ever
     holds guest (unlinked) accounts.
   - Wallet sessions: `thebingofi:walletSessions` — JSON map
     `{ [lowercaseAddress]: { token, accountId } }`.
   - **Migration**: when an `identity:hello` ack reports `wallet != null`
     for a token that lives in the guest slot, move it into
     `walletSessions[wallet]` and clear the guest slot. (This alone fixes
     the reported browser: next load, the wallet is disconnected, the moved
     session is not eligible, the UI is guest.)
   - Nickname becomes account-scoped: `thebingofi:nickname:<accountId>`,
     with the legacy global key read/written only by the guest flow as
     fallback (and migrated to the active account's key on first write).
2. **Active-session selection** — one pure function (`lib/session.ts`),
   unit-tested, consumed by a new `SessionProvider`:
   - Wallet connected with address A: `walletSessions[A]` if present; else
     the guest slot (a guest playing with a wallet connected is normal —
     linking upgrades it, and the hello-migration then moves the slot).
   - No wallet connected: the guest slot only. Wallet sessions are NEVER
     eligible while disconnected — that is the user's rule.
   - Address switches follow the connected address reactively.
3. **Sign-in flow**: wallet connects with address A and no
   `walletSessions[A]` exists → probe `GET /wallet/A`; if `linked`, run
   `wallet:nonce` → sign → `wallet:login`, store the rotated session under
   A. Signature rejected → stay guest; the account chip menu shows a
   "Sign in with wallet" entry (new i18n key, en+ko) to retry while
   connected-but-signed-out. If not linked → stay guest silently (no
   signature prompt ever for unlinked wallets).
4. **Consumers**: `SessionProvider` (mounted in `Providers.tsx`, inside
   wagmi) becomes the single source of the active `accountId` + nickname;
   `ProgressionProvider`, PlayerChip, Home greeting/dashboard, quests,
   daily streak, profile, and `ensureIdentity`'s token source all read from
   it instead of raw storage. A locked/absent session renders exactly the
   existing fresh-guest state everywhere (no new "locked" visual language).
5. Socket handshake: `ensureIdentity` sends the ACTIVE session's token (or
   none → the server mints a guest, stored in the guest slot). It must
   re-evaluate per connection, not cache across wallet changes.

## 5. Non-goals

No SIWE/EIP-4361 message format (keep the existing nonce message), no
multi-token sessions table, no server-side "connection" tracking, no changes
to per-room seat ids, no logout-everywhere UI, no changes to how skills/
loadouts verify ownership (already wallet-based at matchmaking).

## 6. Tests (binding)

- Identity store: hello returns wallet; loginByWallet rotates (old token no
  longer resumes; new one does); unknown wallet errors; both backends.
- Realtime: wallet:login happy path, bad signature, `WALLET_NO_ACCOUNT`,
  `WALLET_LOGIN_IN_ROOM`, ack shape; hello ack carries wallet after link.
- HTTP: `GET /wallet/:address` linked/unlinked/invalid address.
- Web: session selection matrix (guest only / wallet session while
  connected / NEVER while disconnected / address switch), hello-migration,
  nickname scoping. Existing suites stay green.
- Manual/visual gate before PR: with a linked account — disconnect ⇒ Home
  shows guest instantly; reconnect same wallet ⇒ data returns without a new
  signature; fresh profile (new browser) ⇒ `wallet:login` signature
  restores the account.
