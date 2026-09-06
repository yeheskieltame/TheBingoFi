# Phase 17 Wallet-Bound Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the wallet a real credential: `wallet:login` (signature → account, token rotation) on the server, and a client session model where a wallet-linked account is visible/usable ONLY while its wallet is connected — disconnect ⇒ instant guest UI; guests stay untouched.

**Architecture:** Additive protocol (hello ack carries `wallet`; new `wallet:login`; `GET /wallet/:address`); `IdentityStore` gains wallet lookup/login-with-rotation; web splits credentials into a guest slot + per-address `walletSessions`, a pure `selectSession` picks the active one from wagmi state, and a `SessionProvider` becomes the single identity source for every surface.

**Tech Stack:** Socket.IO events (existing nonce+`verifyMessage` flow), node:crypto, pg, wagmi (`useAccount`/`useSignMessage`), `useSyncExternalStore` module store, node --test.

**Spec:** `engineering/specs/2026-09-05-wallet-bound-sessions-design.md` — §2 model, §4 selection rules, §6 tests are BINDING.

## Global Constraints

- Guest play without a wallet must always work (CLAUDE.md non-negotiable): a pure-guest account's behavior is byte-for-byte today's. The disconnect⇒empty rule applies ONLY to wallet-linked accounts.
- Server authoritative; the client is never trusted. The plaintext token is never stored server-side (sha256 only) and never rendered client-side.
- UI copy en + ko only; the exact new strings in Task 2 are binding. Code/comments English; `pnpm lang:check` green.
- Protocol changes are ADDITIVE: `identity:hello` ack keeps `playerId`/`token` (playtest harnesses and old clients must keep working); new error codes go into BOTH the `ErrorCode` type and `ALL_ERROR_CODES`.
- Beware the repo's `useSyncExternalStore` snapshot-identity bug class: every snapshot function must return a cached/stable reference, never a fresh object per call.
- No new dependencies. No schema migration (`players.wallet` is already `UNIQUE`).

---

### Task 1: Server + protocol — wallet login, hello wallet, linked probe

**Files:**
- Modify: `packages/protocol/src/protocol.ts` (IdentityHelloAckData + wallet; `WalletLoginPayload`/`WalletLoginAckData`; `"wallet:login"` in ClientToServerEvents)
- Modify: `packages/protocol/src/errors.ts` (add `WALLET_NO_ACCOUNT`, `WALLET_LOGIN_IN_ROOM` to the type AND `ALL_ERROR_CODES`)
- Modify: `apps/server/src/identity/identity.ts` + `identity.test.ts`
- Modify: `apps/server/src/realtime/server.ts` (`wallet:login` handler; `identity:hello` ack passes `wallet` through) + `realtime.test.ts`
- Modify: `apps/server/src/api/http.ts` (+ its options wiring in `apps/server/src/index.ts`): `GET /wallet/:address` + `http.test.ts`
- Modify: `apps/server/API.md`

**Interfaces (Task 2 consumes):**
- `IdentityHelloResult` becomes `{ playerId, token, wallet: string | null }` (wallet lowercase or null).
- `IdentityStore` adds:
  - `loginByWallet(wallet: string): Promise<IdentityHelloResult>` — finds the account linked to `wallet` (lowercase), generates a fresh 32-byte token, REPLACES the stored hash (old token dead), returns the new credential. Unknown wallet → `serverError("WALLET_NO_ACCOUNT", ...)`.
  - `isWalletLinked(wallet: string): Promise<boolean>` — pure probe, no side effects.
- Wire ack shapes: `identity:hello` ack `{ playerId, token, wallet: string | null }`; `wallet:login` ack `{ playerId, token, wallet: string }`; `GET /wallet/:address` → `{ ok: true, data: { linked: boolean } }`.

- [ ] **Step 1: Protocol.** Types + the two error codes. `wallet:login` entry mirrors `wallet:link`'s doc comment style, noting: same nonce flow, token rotation, `WALLET_NO_ACCOUNT`, `WALLET_LOGIN_IN_ROOM`.
- [ ] **Step 2: Identity store (test-first).** Tests: hello on a fresh account returns `wallet: null`; after `linkWallet`, hello returns the address; `loginByWallet` returns the same playerId with a NEW token, after which hello(oldToken) mints a DIFFERENT account (rotation proof) and hello(newToken) resumes; `loginByWallet` on an unlinked address throws with code `WALLET_NO_ACCOUNT`; `isWalletLinked` true/false. Run both backends the way `identity.test.ts` already parameterizes them (if it only covers in-memory, keep that scope and note it). Implementation: in-memory — maintain `playerIdByWallet` (exists) + re-key `byTokenHash` on rotation; Postgres — `hello` SELECT/UPDATE gains `RETURNING id, wallet` (insert path returns `wallet: null`); `loginByWallet`: `UPDATE players SET token_hash = $2, last_seen_at = now() WHERE wallet = $1 RETURNING id` (0 rows → `WALLET_NO_ACCOUNT`); `isWalletLinked`: `SELECT 1 FROM players WHERE wallet = $1`.
- [ ] **Step 3: Realtime handler.** `wallet:login` after the `wallet:link` handler, sharing its structure exactly: validate address+signature, nonce present/TTL, `verifyMessage` with the same throw-folding; THEN `if (socket.data.roomCode) throw serverError("WALLET_LOGIN_IN_ROOM", "Leave the room before signing in with a wallet")`; consume the nonce on success only; `const result = await identity.loginByWallet(address.toLowerCase())`; set `socket.data.accountId = result.playerId` and `socket.data.walletAddress = result.wallet`; ack `{ ok: true, playerId: result.playerId, token: result.token, wallet: result.wallet! }`. Also: the existing `identity:hello` handler acks `wallet: result.wallet`. Realtime tests per spec §6 (happy path via a real signed message with viem `privateKeyToAccount` as `realtime.test.ts` already does for wallet:link; bad signature; no-account; in-room guard; hello-ack wallet after link).
- [ ] **Step 4: HTTP probe.** `GET /wallet/:address`: address must match `/^0x[0-9a-fA-F]{40}$/` (else 400 `INVALID_PAYLOAD` per http.ts's error convention), lowercase it, `{ linked: await identityStore.isWalletLinked(address) }`. `createHttpHandler` gains the identity store in its options (injected from index.ts, mirroring how other stores are passed; tests pass a stub). Cache-Control: no-store.
- [ ] **Step 5: API.md.** Update the ack shape in "Identity", add a "Wallet login (sessions)" subsection: flow, rotation + one-live-token rule, `WALLET_NO_ACCOUNT`, `WALLET_LOGIN_IN_ROOM`, the probe endpoint, and the client-side session rule (linked account shown only while its wallet is connected — presentation is the client's job).
- [ ] **Step 6: Verify.** `pnpm --filter @thebingofi/server test typecheck lint`, `pnpm --filter @thebingofi/protocol typecheck lint` (+ its test if present), `pnpm format:check`, `pnpm lang:check`.
- [ ] **Step 7: Commit** — `feat(server,protocol): wallet login with token rotation + linked-wallet probe`

---

### Task 2: Web — session model, provider, rewiring, sign-in flow

**Files:**
- Modify: `apps/web/src/lib/storage.ts` (wallet-session map, account-scoped nickname)
- Create: `apps/web/src/lib/session.ts` + `session.test.ts` (pure selection + migration decision logic)
- Create: `apps/web/src/lib/sessionStore.ts` (module store: stable-snapshot `get/subscribe/set` — see Global Constraints on snapshot identity)
- Create: `apps/web/src/components/SessionProvider.tsx` + hook `useSession`
- Modify: `apps/web/src/lib/identity.ts` (token source = active session; ack routing/migration), `apps/web/src/components/Providers.tsx` (mount inside wagmi), `apps/web/src/components/ProgressionProvider.tsx` (accountId from session), `apps/web/src/components/shell/PlayerChip.tsx`, `apps/web/src/app/page.tsx` (greeting nickname via session), the chip/profile menu that renders "Connect Wallet" (add "Sign in with wallet" when eligible), plus every other consumer `grep -rn "getStoredAccountId\|getStoredNickname\|useStoredAccountId" apps/web/src` finds — ALL identity display must flow through the session.
- Modify: `apps/web/src/lib/api.ts` (`getWalletLinked(address)`), `apps/web/src/i18n/en.ts`/`ko.ts` (new keys below), `apps/web/src/i18n/errors.ts` (2 new codes)
- Modify: `apps/web/README.md` + totals lines (all three files) if counts change

**Interfaces:**
- Consumes Task 1's ack shapes and endpoint exactly as specified there.
- `selectSession(wallet: { connected: boolean; address?: string }, stored: { guest: Slot | null; walletSessions: Readonly<Record<string, Slot>> }): Active` where `Slot = { token: string; accountId: string }` and `Active = { kind: "wallet"; address: string; slot: Slot } | { kind: "guest"; slot: Slot | null }` — rules verbatim from spec §4.2 (wallet connected: its session if present else guest slot; disconnected: guest slot only; address is lowercased before lookup).

- [ ] **Step 1: Storage.** New key `thebingofi:walletSessions` (JSON map, defensive parse like `getStoredLastBoard`); helpers `getWalletSessions()`, `setWalletSession(address, slot)`, `clearGuestIdentity()`. Nickname: `getNicknameFor(accountId: string | null)` reads `thebingofi:nickname:<accountId>` falling back to the legacy global key ONLY when `accountId` is null OR the scoped key is unset-and-the-account-is-the-guest-slot's; `setNicknameFor(accountId | null, value)` writes the scoped key when an accountId is known, else legacy. Keep the legacy `getStoredNickname` for the room-join default of a brand-new guest.
- [ ] **Step 2: Pure session lib (test-first).** `selectSession` matrix tests: disconnected+guest slot → guest; disconnected+only wallet sessions → guest kind with null slot (NEVER a wallet session); connected A with session → wallet A; connected A without session but guest slot → guest; connected A after switch from B → follows A; address case-insensitivity. Also a pure `routeHelloAck(ack, cameFromGuestSlot)` decision helper returning what to store/clear (wallet ≠ null → store under `walletSessions[ack.wallet]`, clear guest slot if it was the source, migrate legacy nickname to `nickname:<accountId>`; wallet null → guest slot) with its own tests.
- [ ] **Step 3: sessionStore + SessionProvider.** Module store holds the current `Active` + accountId; SessionProvider (inside wagmi, wrapping ProgressionProvider's children—mount order in Providers.tsx: wagmi → query → Session → Progression) derives it from `useAccount()` + a storage-version counter, pushes into the module store, and provides context. Sign-in effect: connected address A, no session for A, probe `getWalletLinked(A)`; if linked → `wallet:nonce` + `signMessage` + `wallet:login` over the shared socket (`getSocket()`/`lib/socket.ts`), store the returned slot, activate; ONE automatic attempt per address per page-load (a rejected signature must not loop the wallet prompt); failures downgrade silently to guest. Expose `signInWithWallet()` for the menu retry.
- [ ] **Step 4: Rewiring.** `ensureIdentity` reads its token from the ACTIVE session (via sessionStore, not raw storage), routes the ack through `routeHelloAck`, and re-derives per socket connection; `ProgressionProvider` takes accountId from the session (drop `useStoredAccountId` usage; delete the hook if nothing else uses it); PlayerChip + Home greeting + every grep hit from the Files list read accountId/nickname via `useSession` — a missing/locked session renders the existing fresh-guest state (no new visual states). Menu: when connected + not signed in + probe says linked, render the sign-in entry calling `signInWithWallet()`.
- [ ] **Step 5: i18n (binding copy).** en: `signInWithWallet: "Sign in with wallet"`; ko: `signInWithWallet: "지갑으로 로그인"` (place beside the existing Connect Wallet menu strings). `i18n/errors.ts`: `WALLET_NO_ACCOUNT` en `"No account is linked to this wallet yet."` ko `"이 지갑에 연결된 계정이 아직 없습니다."`; `WALLET_LOGIN_IN_ROOM` en `"Leave the room before signing in with a wallet."` ko `"지갑으로 로그인하려면 먼저 룸에서 나가세요."`.
- [ ] **Step 6: Verify.** `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm format:check`, `pnpm lang:check`, `pnpm turbo run build --filter @thebingofi/web`. Behavior check with the dev server + Playwright (no wallet extension available headless, so simulate storage states): (a) seed ONLY `walletSessions` + a scoped nickname, no wagmi connection → Home/chip render guest (THE reported bug, fixed); (b) legacy guest slot with a linked account is exercised in unit tests via `routeHelloAck` (migration); (c) untouched guest slot → unchanged guest behavior against a running local server. Screenshot (a) and LOOK at it.
- [ ] **Step 7: Commit** — `feat(web): wallet-bound sessions - linked accounts render only while their wallet is connected`

---

### Final verification (before the whole-branch review)

- `pnpm turbo run lint typecheck test build`, `pnpm format:check`, `pnpm lang:check`; totals refreshed everywhere if counts changed; README rows for the new lib/provider files.
- Grep audit: zero remaining direct `getStoredAccountId`/legacy-nickname reads on identity display paths outside the session layer.
- API.md and the spec agree with the shipped ack/event shapes.
