# TheBingoFi — web

Next.js frontend (App Router, TS strict) for TheBingoFi. Every core flow
(realtime room, daily challenge, quests) **and** the wallet/on-chain side
(connect, wallet link, skill NFT loadout, marketplace) works end to end:
guest play without a wallet stays 100% supported (CLAUDE.md); a wallet is
only used for `standard` mode (loadout) and `/market`.

**Visual status**: `/play/match` carries the phase 8 match juice; the other surfaces
are still a utilitarian Tailwind layout (spacing/hierarchy/loading-error-
disabled states/basic responsiveness). Re-skinning `components/`+`app/*` is free
(swap classes, markup, styling) as long as the **logic stays in `hooks/`+`lib/`**
and components keep receiving data through props/hook return values (see
"Division of work" below).

Read `../../CLAUDE.md` too (game rules & project architecture),
`../server/API.md` (the full API contract — realtime + wallet link + loadout +
in-match skills) and `../../contracts/README.md` (the on-chain contracts the FE
uses: Registry/Collection/Marketplace).

## Folder map

```
src/
  app/            <- routes (Next App Router). Polish freely.
  components/     <- components: take props, render markup. Polish freely.
  hooks/          <- state machines, socket, fetch orchestration, wagmi
                     wrappers. DO NOT change without understanding the
                     consequences.
  lib/            <- pure logic: socket client, HTTP client, localStorage,
                     chain/contract config. DO NOT change without
                     understanding the consequences. (Locale store:
                     @thebingofi/i18n.)
  i18n/           <- all UI text: en.ts (the base) + ko.ts (translation),
                     index.ts exports `strings`/`dictionaries`. Add/change
                     text here (in both, guarded by dictionary.test.ts), and
                     NEVER hardcode strings in JSX. Text shared across
                     surfaces (skill names, mode cards, brand) comes from
                     @thebingofi/i18n's vocabulary.
```

**Division of work**: `lib/` and `hooks/` are the "brain" — socket.io client,
HTTP fetch, viem/wagmi chain reads & writes, state reducer, localStorage.
`components/` and `app/*` are the "face" — they receive data through
props/hook return values and render HTML elements + Tailwind classes. To
polish the look, changing className/markup in `components/` and `app/*` is
enough — there is no need (and it is better not) to touch anything in
`lib/`/`hooks/`. The 5x5 board (`DraftBoard`/`MatchBoard`) uses Tailwind
`grid grid-cols-5` — swap in another approach freely while polishing.

A few small components hold **local, UI-only state** that is purely cosmetic
(it never touches socket/fetch): the "copied" button in `Lobby` (copy the room
code) uses a local `useState`, and `SkillPanel`'s 15-second Nullify window
countdown uses `useState`+`useEffect` (see the comment in that file, and
`match/NullifyRing.tsx` for the ring that draws it — the countdown is a
client-side approximation, the server never sends an exact deadline). This is
not a "dumb component" violation, it is simply not fetch/socket state.

### Detail on each new file in `lib/`

- `lib/chain.ts` — the web-side chain wiring, and the only place the app
  touches chain configuration. The chain definition (GIWA Sepolia, id 91342),
  the generated ABIs (`marketplaceAbi`/`skillCollectionAbi`/
  `skillRegistryAbi`), the committed deployment addresses, and the display
  helpers (`truncateAddress`/`explorerAddressUrl`/`explorerTxUrl`/
  `decodeEffectType`, bytes32 on-chain -> string "WILD_DAUB" etc.) all come from
  `@thebingofi/chain`, which `contracts/export-artifacts.sh` generates from the
  Foundry project — so they never drift from the last deploy. This file adds
  only the env overrides (`NEXT_PUBLIC_RPC_URL`, and `contractAddresses` with
  `NEXT_PUBLIC_*_ADDRESS`), `publicClient` (viem, read-only, used by the
  catalog/ownership/sales/price hooks — no wallet needed), and `wagmiConfig`
  (injected connector ONLY, no WalletConnect/cloud projectId, `ssr: true` so
  Next's SSR does not hydration-mismatch against a wallet that auto-reconnects
  in the browser).
- `lib/skillTier.ts` — skill rarity tier classification derived purely from the
  on-chain `maxSupply` (`tierForMaxSupply`: ≤10 Super Rare, ≤100 Rare, ≤500
  Uncommon, everything else Common) + a map of Tailwind classes per tier
  (`TIER_BADGE_CLASS`) — shared by `/market`, `/clubhouse`
  (skill cards in chat) and both profile pages (`/profile` and `/profile/[address]`,
  collection) through `SkillTierBadge`.
  Not an on-chain concept, purely a visual "premium feel" hook — the UI team
  is free to re-skin its classes.
- `lib/skillIdParam.ts` — `parseSkillIdParam(raw)`: the `/market/[skillId]`
  route segment → a positive skill id, or `null` (which the page turns into
  `notFound()`). Digits are matched FIRST (`/^[0-9]{1,9}$/`) and only then
  converted, so `"1e3"`, `"1.5"`, `"0x2"`, `" 3"` and a 16-digit string can
  never round into a number the URL did not say; `"0"` is rejected because
  on-chain ids start at 1, and a leading zero (`"007"`) is accepted as the
  same id. Lives in `lib/` so the rule is testable without React or a Next
  request (`lib/skillIdParam.test.ts`).
- `lib/skillPurchase.ts` — the buy flow's pure rules. `maxUnitPriceWei(quote,
  amount, pricing)` is the highest unit price `Marketplace.buy` can charge by
  the time the tx lands: the demand-decay discount reset to zero (any other
  purchase resets it, so a 50%-off quote can double) plus the scarcity ramp of
  a few units minted ahead of us, mirroring `_priceOf`; it falls back to
  quote + 10% when the `sales`/`pricingParams` reads failed. `buyValueWei` is
  that times the amount — the `msg.value`; the contract refunds the unused
  part in the same tx. Contracts v2's `maxUnitPrice` can take the ceiling
  as-is. `buyGate(...)` decides what the buy slot shows (`soldOut`/
  `unavailable`/`connect`/`wrongNetwork`/`ready`) for `SkillDetail` and
  `SkillCodexView`. Tested in `lib/skillPurchase.test.ts`.
- `lib/buyError.ts` — `buyErrorKind(error)`: walks a wallet/RPC/contract
  error's `cause` chain and reduces it to a `BuyErrorKind` (`rejected`,
  `wrongChain`, `insufficientFunds`, `soldOut`/`priceChanged`/`saleClosed`
  from the Marketplace's custom errors — decoded raw revert data included —,
  `network`, `unknown`), which the UI renders from `market.buyErrors`.
  Tested in `lib/buyError.test.ts`.
- Locale store — moved out of `lib/` into `@thebingofi/i18n`: a reactive
  en/ko store backed by localStorage with a small pub-sub (not React Context),
  so the `useLocale` hook re-renders every consumer the moment the language
  switcher (in `shell/PlayerChip`'s menu) is clicked.
- `lib/plazaThreads.ts` — `groupPlazaThreads(messages)`: turns the flat
  `PlazaMessage[]` array (the server contract, chronological oldest→newest)
  into X-style threads, `{ post, replies }[]`, newest post first, with replies
  inside a thread kept oldest→newest. A `PlazaMessage.replyTo` that does not
  point at any id in the buffer (the parent already aged out of the server's
  history buffer, see `apps/server/src/plaza/plaza.ts`) is treated as a normal
  post rather than dropped. Used by `hooks/usePlaza.ts` (exposed as `threads`),
  not by components directly.
- `lib/relativeTime.ts` — `relativeTime(at, strings, now?)`: a short relative
  time label ("2m"/"2분", "1h"/"1시간", "yesterday"/"어제") from the
  `PlazaMessage.at` timestamp (epoch ms). Pure, with `now` overridable. All
  text goes through the `strings` parameter (see `i18n/{en,ko}.ts`'s
  `plaza.time*`); the function itself never reads the locale. Used by
  `PlazaPost`/`PlazaReply`.
- `lib/greeting.ts` — `greetingKeyFor(hour)`: the time-of-day bucket
  (`"morning"` 5–11 / `"afternoon"` 12–17 / `"evening"` 18–4) behind Home's
  greeting row. Pure — the caller passes the LOCAL hour it read, so the
  greeting is honest for a player in any timezone and the rule is unit-tested
  without a clock (`lib/greeting.test.ts`). `app/page.tsx` maps the bucket to
  `home.greetingMorning/Afternoon/Evening`. `stackedGreeting(template)` then
  splits that template into the LUMEN two-line arrangement — `{ lead, glue,
  leadBelow }` — driven by the template itself, so no dictionary entry changes
  and no locale is special-cased: `en` ("Good afternoon, {name}") puts its
  sentence in `lead` ABOVE the name, `ko` ("{name}님, ...") keeps `님,` in
  `glue` welded to the name and drops the rest BELOW it. Reading order (and so
  the heading a screen reader announces) is identical to the one-line version
  in both locales.
- `lib/avatarTint.ts` — `avatarTint(nickname)`: an avatar color derived from a
  hash of the nickname (the same nickname always gets the same color, with no
  state/storage). Six tints since phase 12, re-picked 2026-09-04 for the
  night-frost + gold HALL canvas (violet/fuchsia → rose → orange → amber →
  yellow) — the two accent-reused slots were swapped off `arctic` (the
  theme's own action-blue) so avatars don't read as stray buttons or blend
  into the navy canvas. Previously inline in the old chat component, moved
  into `lib/` once more than one Plaza component needed it (`PlazaAvatar`).
- `lib/boardSkins.ts` — `boardSkinsFrom(metadata, balances)`: board-number ->
  `{ imageUrl, skillName }` for skills that are OWNED (`balance > 0n`, from
  `useSkillOwnership`) AND carry a `"Featured Number"` attribute in their
  off-chain metadata (`GET /metadata/:id.json`, served by
  `apps/server/src/api/http.ts`'s `EFFECT_FEATURED_NUMBER` — deliberately NOT
  re-hardcoded in web, the number is read from the metadata). A skill without
  that attribute simply has no skin; that is not an error. Two skills with the
  same Featured Number (does not happen today — 5 skills, 5 distinct numbers)
  resolve to the smallest skillId, deterministically. Pure, used by
  `hooks/useBoardSkins.ts`.

Existing (contracts unchanged, see `apps/server/API.md`):

- `lib/socket.ts` — singleton typed Socket.IO client.
- `lib/api.ts` — fetch wrapper for the HTTP JSON API (daily/quests/progression),
  plus `getPlazaRecent(limit?)` — `GET /plaza/recent`, the read-only newest-first
  projection of top-level Clubhouse posts the right rail peeks at (the live feed
  stays on the socket, `hooks/usePlaza.ts`), and `getDailyStreak(playerId, date?)`
  — `GET /daily/streak/:playerId` (Phase 13 §1), this account's server-side
  daily streak, and `getWalletLinked(address)` — `GET /wallet/:address`
  (Phase 17), the boolean linked-account probe the sign-in flow checks before
  ever prompting for a signature.
- `lib/storage.ts` — localStorage nickname/playerId, the identity handshake
  pair (Phase 17: now the GUEST slot only), the wallet-session map
  (`thebingofi:walletSessions` — `{ [lowercaseAddress]: { token, accountId } }`,
  defensively parsed through a cached identity, `cachedWalletSessionsFromRaw`,
  so it can feed a `useSyncExternalStore` snapshot), the account-scoped
  nickname (`getNicknameFor`/`setNicknameFor` on `thebingofi:nickname:
  <accountId>`, the legacy global key as the guest flow's storage and
  fallback, `migrateLegacyNicknameTo` moving it when an account turns out
  wallet-bound), the last finished board, and the Daily Challenge streak
  record.
- `lib/roomPhase.ts` — derives the UI phase from `LobbyView`+`match:ended`.
- `lib/playHub.ts` — `legacyMatchQuery(params)`: the `/play` hub's
  forwarding rule for links shared while the live room still lived at
  `/play` (a query carrying `code`/`quick`/`bot`/`maxPlayers` →
  `/play/match?<same query>`; anything else → `null`). Pure.
- `lib/shellNav.ts` — the game shell's navigation model: `SHELL_NAV_ITEMS`
  (the five destinations + their `shell.*` i18n key, one list feeding both the
  desktop sidebar and the mobile tab bar), `isNavActive(pathname, href)`
  (exact match for `/`, `/`-boundary prefix for the rest — so `/market/12`
  lights Market and `/marketplace` does not) and `isImmersive(pathname)`
  (`/play/match` and below → the shell renders no chrome at all). Pure, so
  both rules are unit-tested without a DOM; the icons stay in `GameShell`.
- `lib/playerChip.ts` — `playerChipDisplay(progression, accountId, nickname)`:
  everything `shell/PlayerChip` prints, as plain data (the own-account
  `/profile` reads the same name/initial/tint fields) — trimmed name (`null`
  → the localized `shell.guest`), avatar initial + `avatarTint` seed
  (accountId first, so the disc survives a rename), `level` and `xpPercent`.
  `xpForNextLevel` is the level's SIZE (the engine's `LEVEL_XP`), not "xp
  remaining", so the bar is `xpIntoLevel / xpForNextLevel`, clamped — the same
  `xpPercent` is exported for Home's level ring. A `null`
  progression (a known account still loading) reports `level: null` so the
  chip renders no level rather than a guess.
- `lib/progression.ts` — the honesty rules around `GET /progression`, pure and
  unit-tested: `GUEST_PROGRESSION` (the genuinely zeroed level-1 view, built
  from the engine's `levelForXp(0)`), `resolveProgression(fetched, accountId)`
  (guest → the zero state, known account mid-flight → `null`, never a guess)
  and `progressionFetchKey(accountId, pathname, demand)` — the provider's
  effect key, which reads `demand` as a BOOLEAN so a second or third consumer
  mounting on the same page cannot fire a duplicate request, returns `null`
  for a guest or for a page that wants no level, and changes with `pathname`
  so arriving at Home after a match refetches exactly once.
- `lib/homeDashboard.ts` — everything the Home dashboard derives:
  `questSnapshot(quests, progress, limit=3)` (incomplete quests only, closest
  to complete first by `count/target`, ties keep catalog order),
  `homeCardState(data, error)` (`ready` as soon as a card HAS its data —
  which is what keeps one failed fetch from blanking a sibling — otherwise
  `error` or `loading`), and the Daily streak pair `advanceDailyStreak` /
  `dailyStreakStatus`. The LOCAL record this pair reads/writes
  (`lib/storage.ts`'s `getStoredDailyRecord`/`setStoredDailyRecord`, written
  by `hooks/useDailyChallenge.ts` when a play is accepted) is now only the
  GUEST fallback (Phase 13 §1) — the date it counts is always the server's
  own `GET /daily/today` date, never a client clock. Pure, unit-tested.
- `lib/dailyStreakSource.ts` — `resolveStreak(server, local)` (Phase 13 §1):
  the pure merge rule between the server's per-account streak (`GET
  /daily/streak/:playerId`, fetched by `hooks/useDailyChallenge.ts` whenever
  a stored accountId exists) and the local record above. PREFERS the server
  value whenever one was fetched — a real server zero (an account that has
  genuinely never played) beats a local guess, since the server is
  authoritative (CLAUDE.md). A guest (no accountId, so the fetch never runs)
  or an in-flight/failed fetch falls back to the local record exactly as
  before this phase. Pure, unit-tested (failing-first).
- `lib/profileStats.ts` — what the own-account `/profile` derives:
  `questSummary(progress)` → `{ completed, total } | null`, counted off the
  server's own `completed` flag (never recomputed from `count` against a
  target — the quest evaluator owns that rule). `null` in, `null` out, so a
  guest and an in-flight fetch both render a dash; an EMPTY array is the
  opposite case and returns a genuine `{ 0, 0 }`. Pure, unit-tested.

- `lib/session.ts` — the pure Phase 17 session rules, unit-tested
  (`lib/session.test.ts`): `selectSession(wallet, stored)` — a wallet-bound
  session is eligible ONLY while its wallet is connected (disconnected means
  the guest slot or nothing; lookups lowercased), a guest with a wallet
  connected but no stored session for it stays on the guest slot — and
  `routeHelloAck(ack, source, hasGuestSlot)` — where an `identity:hello`
  ack's credential belongs: a guest-slot token that acks a wallet MIGRATES
  (store under `walletSessions[wallet]`, clear the guest slot, move the
  legacy nickname); a wallet-slot token that acks `wallet: null` is STALE
  (rotated away by a `wallet:login` elsewhere — the server silently mints a
  fresh guest), so the dead entry is removed and the minted guest is
  discarded rather than presented as the wallet account (kept as the guest
  slot only when no real one exists). Plus `routeLoginAck(ack,
  guestSlotAccountId)` — the sign-in twin: store the rotated `wallet:login`
  credential under the wallet, and when the guest slot holds THE SAME
  account, clear it and migrate the nickname (that login just rotated the
  guest slot's token dead — a leftover twin would re-present the account's
  data after a disconnect).
- `lib/sessionStore.ts` — the module-level store binding those rules to the
  world: wagmi connection state pushed in by `SessionProvider`
  (`setSessionWalletState`), localStorage re-read on
  `notifySessionStorageChanged()` (there is no same-tab storage event), all
  exposed as a CACHED `useSyncExternalStore` snapshot
  (`getSessionSnapshot`/`subscribeSession`/`getServerSessionSnapshot` — a
  stable reference between changes, replaced only when a recompute actually
  differs) plus `getSessionNickname()` for plain callers (`/play/match`'s
  join-on-mount default, which for a guest resolves through the same legacy
  fallback as before this phase).

### Detail on each new hook in `hooks/`

- `hooks/useWallet.ts` — a wagmi wrapper (`useAccount`/`useConnect`/
  `useDisconnect`/`useSignMessage`/`useSwitchChain`), the single place that
  resolves "which connector to use" (the first registered injected one) and
  detects `wrongNetwork`. Used by `shell/PlayerChip`, `/play/match` (wallet link), `/market`.
- `hooks/useSkillCatalog.ts` — reads the on-chain skill catalog
  (`SkillRegistry.nextSkillId`, then `getSkill` 1..n) through `lib/chain.ts`'s
  `publicClient` — no wallet needed. The `enabled` param (default true) lets a
  `casual` room make no RPC call at all (`/profile` passes it the wallet
  connection, so a guest issues no RPC). Used by the loadout picker
  (`/play/match`), `/market`, `/clubhouse` and both profile pages.
- `hooks/useSkillOwnership.ts` — `SkillCollection.balanceOfBatch(owner,
skillIds)`, a no-op (empty map) when `owner` is undefined or `skillIds` is
  empty. A react-query read under `SKILL_OWNERSHIP_QUERY_KEY`: readers of the
  same owner + ids share one request, it refetches on window focus (a
  purchase made in another tab), and `useBuySkill` invalidates it after a
  confirmed purchase. `loading` is true only until the first read lands. Used by `/play/match` (loadout picker), `/market` (your balance), `/clubhouse`
  (which skills can be attached), `/profile` + `/profile/[address]` (collection).
- `hooks/useMarketplaceSales.ts` — `Marketplace.sales(skillId)` per skill
  (Marketplace v2: `basePrice`/`maxSupply`/`minted`/`active`/`lastPurchaseAt`)
  — stock + base price (NOT a purchase quote, see `useSkillPrices.ts`). Used by
  `/market`, `/clubhouse` (tier from `maxSupply`), `/profile` + `/profile/[address]`.
- `hooks/useSkillPrices.ts` — `Marketplace.priceOf(skillId)`, the ONLY source
  of a price quote (contracts/README.md: "The FE MUST quote through `priceOf`
  and never compute the price by hand from `basePrice`" — the price moves with
  the scarcity ramp + demand decay). Refetches every 30 seconds while the page
  is open, plus a manual `reload()` (called by `/market` after a purchase tx
  confirms).
- `hooks/useSkillMetadata.ts` — fetches `GET <NEXT_PUBLIC_SERVER_URL>/metadata/
<id>.json` (apps/server/API.md) per skill — name/description/image/
  animation_url (CONCEPT.md §3, "premium identity"). Purely decorative: an id
  that fails/404s/503s is silently absent from the map and the caller falls
  back to the name from `effectNames` (i18n) — it never turns into a page
  error.
- `hooks/useBuySkill.ts` — wraps `useWriteContract`+
  `useWaitForTransactionReceipt` into a single purchase status
  (`isSubmitting`/`isConfirming`/`isConfirmed`/`errorKind`/`hash`) for
  `Marketplace.buy(skillId, amount)`. `buy(skillId, amount, quotedUnitPriceWei)`
  re-reads `priceOf`/`sales`/`pricingParams` and sends `lib/skillPurchase.ts`'s
  `buyValueWei` (the contract refunds the excess in the same tx). The write
  is pinned to GIWA Sepolia (`chainId`), so a wallet on another chain fails
  with `wrongChain` instead of sending ETH there. `buy` resets the previous
  attempt and ignores calls while one is in flight (a ref, set synchronously
  on click). Failures arrive as `lib/buyError.ts`'s `BuyErrorKind`.
- `hooks/usePlaza.ts` — state for the global Plaza feed (apps/server/API.md's
  "Plaza chat"): connects/disconnects the socket on mount/unmount of the
  `/clubhouse` page (the same singleton as `useRoom.ts`, see `lib/socket.ts`),
  `plaza:history` once on connect, listens to `plaza:message` (broadcast to
  ALL sockets including the sender itself — so no optimistic local append is
  needed), `send(nickname, text, skillId?)` for a new post,
  **`reply(nickname, text, parentId, skillId?)`** for a reply (`plaza:send`
  with `replyTo`), plus **`threads`** — the result of `lib/plazaThreads.ts`'s
  `groupPlazaThreads(messages)`, memoized from the same `messages`.
- `useLocale` — no longer a file in `hooks/`: import it from
  `@thebingofi/i18n/react`. It reads the shared locale store via
  `useSyncExternalStore` (SSR-safe; the server snapshot is always the default
  locale, `en`).
- `hooks/useBoardSkins.ts` — a thin hook that assembles `useSkillCatalog` +
  `useSkillMetadata` + `useSkillOwnership` + `useWallet` into one ready-to-use
  `ReadonlyMap<number, BoardSkin>` (`lib/boardSkins.ts`'s `boardSkinsFrom`), so
  `DraftBoard`/`MatchBoard` can paint board cells with the artwork of skills
  the player owns (a cosmetic skin; the opponent's board is still never sent).
  It applies in every mode (casual included) — this is about wallet ownership,
  not the match loadout. Wallet not connected -> all three hooks underneath are
  no-ops (`enabled false`/owner undefined/empty id list) and this hook returns
  an empty map, so guest play triggers no extra RPC/HTTP at all.

Existing (logic unchanged, only new actions added — see below):

- `hooks/useRoom.ts` — the main `/play/match` state machine. Actions:
  `createRoom(nickname, mode?, { maxPlayers?, isPublic? })`, `joinRoom`,
  **`quickMatch(nickname, size)`** (`room:quick` — auto-join/auto-create a
  public 2–5 room, the draft starts automatically once it is full),
  **`createBotRoom(nickname, level)`** (`room:createBot` — 1v1 vs a bot
  Lv1–10, straight into the draft), **`listRooms()`** (`room:list`,
  Promise-based for the Room Browser on the landing page),
  `linkWallet(address, signMessage)` (the `wallet:nonce` → sign →
  `wallet:link` flow), `setLoadout(skillIds)`, plus every older action
  (`draft:start`/`match:call`/`skill:use`/etc.). The state keeps `entryKind`
  (`"create" | "join" | "quick" | "bot"`) — used by "Play Again" to repeat the
  same mode and by the Lobby to know it is a Quick Match room (no host
  button).
- `hooks/useDraftBoard.ts` — arranges the board: `selectCell` (click 2 cells to
  swap) and **`swapCells(a, b)`** (also used by drag & drop in `DraftBoard`).
- **`hooks/useJuice.ts`** — the match "juice" subscription: keeps the previous
  server snapshot in a ref, runs `lib/juice.ts`'s pure diff once per snapshot,
  and hands out `{ events, consume, play, muted, toggleMute }`. Every animation
  and every sound is a REACTION to a view that already arrived, each event
  carries a monotonic id so it fires exactly once (React StrictMode included),
  and the hook owns the single `lib/sfx.ts` instance behind the mute button.
  Its inputs include `useRoom`'s `state.skillResolutions`: a `MatchView` cannot
  tell a Nullify from a skill that simply resolved, so the server's own
  `skill:resolved` payloads are what drive the `clash`. `play(name)` is for
  DIRECT user-action feedback only (a button press) — server moments must go
  through `lib/juiceQueue.ts`'s `soundsFor`, which is what keeps them
  exactly-once (the win arpeggio and the lose note included). Leaving the
  playing phase retires every board-only event still in the queue, so a
  half-finished daub never animates on the next match's board; leaving the
  finished phase retires an un-consumed `match_won` the same way, so "Play
  Again" clicked inside the celebration window can't leave a stale win riding
  into the next match's queue (Task 4 review round 1, C1).
- `hooks/useProgression.ts` — `{ progression, accountId, error }` (same shape
  as `useQuests`, the error keeping both the wire `code` and the English
  diagnostic), read from the ONE app-wide fetch that
  `components/ProgressionProvider.tsx` owns. The hook itself no longer
  fetches: a page mounts up to three consumers (the shell's sidebar
  `PlayerChip`, its mobile one, and Home's `PlayerBanner`), and each of them
  fetching meant duplicate `GET /progression/:playerId` calls for the same
  account. Its `enabled` param (default true, same idea as
  `useSkillCatalog`'s) is now what SUBSCRIBES to the provider, so the
  semantics are unchanged — the compact chip prints no level, passes `false`,
  and adds no demand; if nothing on a page wants a level, no request is made
  at all. A guest with no accountId is not an error: `progression` is a zeroed
  level-1 view built from the engine's own `levelForXp(0)` (never hardcoded
  numbers) and no request is made; `progression` is `null` only between
  knowing an accountId and its response landing. Called by `shell/PlayerChip`
  (cross-cutting chrome, so it reads the hook itself) and by `app/page.tsx`,
  which hands the result down to the dumb `home/PlayerBanner` as props.
- `hooks/usePlazaRecent.ts` — `{ posts, error }` from `GET /plaza/recent`,
  fetched once on mount (same shape as `useQuests`, the error keeping both the
  wire `code` and the English diagnostic). Deliberately NOT `usePlaza`: the
  right rail's three-line peek sits on every page and must not open a socket
  or hold the whole feed. An empty Clubhouse is `[]`, not an error.
- `hooks/useDailyChallenge.ts` — keyed on the ACTIVE session's accountId
  (`useSession`, Phase 17) for both the server-streak fetch (`GET
  /daily/streak/:playerId`, Phase 13 §1) and the accountId `play` submits;
  the fetched streak is tagged with the account it belongs to and used only
  while that account is still active, so a wallet disconnect never leaves the
  wallet account's streak on a guest's Daily card. Exposes the resolved
  figure as `streak` (`lib/dailyStreakSource.ts`'s `resolveStreak`, merged
  against the local record from `lib/homeDashboard.ts`'s
  `dailyStreakStatus`) — `null` until `today` has loaded, same as every
  other today-derived value on this hook. The local record read is a
  `useSyncExternalStore` (not a plain `useState`) so it never disagrees with
  the server-rendered markup during hydration.
- `hooks/useQuests.ts` — accountId from the session (`useSession`); the
  progress rows are tagged with the account they were fetched for and handed
  out only while that account is still the active one (the Phase 17
  ownership rule), so an account switch never shows another account's
  progress.
- `hooks/useStoredAccountId.ts` — DELETED in Phase 17: every identity read
  flows through `components/SessionProvider.tsx` + `lib/sessionStore.ts` now.

## Running it

```bash
# from the repo root
pnpm --filter @thebingofi/server dev   # server on :3001 (PORT is free)
pnpm --filter @thebingofi/web dev      # web on :3000 (Next --port is free)
```

Open `http://localhost:3000`. Guest play, no wallet/login of any kind needed.
For the wallet features (link/loadout/market) you need an injected wallet
extension (MetaMask and friends) in the browser on the GIWA Sepolia network
(chain id 91342) — the app offers "Switch to GIWA Sepolia" automatically via
`wallet_addEthereumChain` if the wallet does not know the chain yet.

## Environment

Copy `.env.example` to `.env.local`:

```
NEXT_PUBLIC_SERVER_URL=http://localhost:3001
```

`NEXT_PUBLIC_RPC_URL`/`NEXT_PUBLIC_REGISTRY_ADDRESS`/
`NEXT_PUBLIC_FACTORY_ADDRESS`/`NEXT_PUBLIC_COLLECTION_ADDRESS`/
`NEXT_PUBLIC_MARKETPLACE_ADDRESS` are optional — they default to the
deployment committed in `@thebingofi/chain` (see `lib/chain.ts` +
`.env.example`) and follow the latest redeploy automatically; fill them in
only to target another RPC/deployment.

## Pages

- `/` — the **Home dashboard** (it picks no game mode any more — that moved to
  the `/play` hub): a display-scale greeting row that opens the page by name
  (`lib/greeting.ts`, guest fallback `shell.guest`) over a full-width
  `home/PlayerBanner` (level ring + XP bar, season points, `W n · P n`, and a
  nickname prompt for a guest who has none) and five cards — the dominant PLAY card (art panel → `/play`),
  Daily Challenge (today's number + played/not-played + streak → `/daily`),
  the three quests closest to done with mini bars (→ `/quests`), the skills
  the connected wallet owns (guest → "Link a wallet to own skills", → `/market`)
  and the daily leaderboard's top 5 (→ `/daily`). Mobile stacks in that order;
  from `lg:` it is a 12-column grid (7+5, 5+7, 12). GILT (spec 2026-09-04
  §4) + LUMEN (§5): the greeting is STACKED — a small tracked-caps line in
  cream-muted and the huge `font-regal` gilt NAME with a `Sparkle` closing it
  (which line sits where is `lib/greeting.ts`'s `stackedGreeting` decision,
  not the component's) — the banner and every card wear a `GiltFrame` (corners
  dropped on the list-dense quests/leaderboard cards), the PLAY card's hero
  word is gilt display type one size step up over a `GiltButton` CTA, and the
  Daily card's `#N` is a gilt numeral. The greeting name, PLAY, `#N` and the
  market headline are the four DISPLAY MOMENTS that take `.text-gilt-bloom`;
  every other gilt text keeps `.text-gilt`'s faint base bloom. Every card is fed by
  `app/page.tsx`'s hooks with its OWN data and its OWN error, so a failed
  fetch renders a compact error in that card and never blanks a sibling —
  there is no page-level early return.
- `/play` — the Play hub: nickname + **4 mode cards** in a 2×2 grid, each
  opening its options in a `Dialog` with the card art as backdrop — Quick
  Match (2–5 → `/play/match?quick=N`), VS Bot (levels 1–10, default 3 →
  `/play/match?bot=N`), With Friends (three tabs: create a room →
  `/play/match?mode=&maxPlayers=&public=`, join by code →
  `/play/match?code=X`, and the open-room browser via `listRooms()` with a
  10s poll + manual refresh, live only while that tab is on screen), and
  **Ranked, which is locked** (dimmed art, a gold gilt-framed lock badge,
  "Season 1 — coming soon", `aria-disabled`, never navigates — there is no
  ranked season yet). GILT (spec 2026-09-04 §4): the hub title is
  `font-regal` gilt caps between two `Sparkle`s, the nickname field sits on
  its own gilt-framed card, every mode card carries a `GiltFrame`, and each
  dialog's primary action is a `GiltButton` (same `type`/`disabled`/handler
  — the plaque only replaces the arctic pill's styling).
  A visit carrying a legacy room-entry query (`?code=`/`?quick=`/`?bot=`/
  `?maxPlayers=`, i.e. a link shared while the room still lived at `/play`)
  is `router.replace`d onto `/play/match` with the query intact — see
  `lib/playHub.ts`'s `legacyMatchQuery`.
- `/play/match` — the whole room flow: lobby ("X/Y players", Public/Private/BOT
  badge, Quick Match auto-starts with no host button; + wallet link & loadout
  picker in `standard` mode) → draft (click 2 cells OR drag & drop) → playing
  (**your own board is the number picker**: click an unmarked cell on your
  turn — there is no separate 1–25 grid; the **B-I-N-G-O** letters per
  completed line, large for yourself + compact per player; skill panel,
  Nullify banner) → finished (+ "Play Again" repeats the same mode; + "Share
  to Clubhouse" — only shown for a match that ended organically / has a
  `winnerId`, sends `plaza:send` with `attachment: {kind:"result", won,
lines, calls, opponent?}` built from the `MatchView`/`MatchEndedPayload`
  already held in `hooks/useRoom.ts` — not invented numbers — then redirects
  to `/clubhouse`, see `hooks/usePlazaShare.ts`). The player's own board is saved
  to `lib/storage.ts` (`setStoredLastBoard`, via `lib/matchShare.ts`'s
  `boardAttachmentFrom`) whenever a match ends, whether or not the share
  button was pressed — that is what feeds the "attach Board" option in the
  `/clubhouse` composer. Reads `?code=`/`?mode=`/`?quick=`/`?bot=` from the URL
  (set by `/play`).
  See `hooks/useRoom.ts`.
- `/daily` — Daily Challenge: `shell/PageHeader` (the leaderboard dialog is
  its header action), then arrange the board (reuses `DraftBoard`), play, see
  the score + share card. GILT (spec 2026-09-04 §4): the one big card wears a
  `GiltFrame`, today's `#N` and the result card's score/calls numerals are
  gilt `font-regal`, Play is a `GiltButton`, the share card takes its own
  frame (it is made to be screenshotted) and the leaderboard dialog gilds the
  LEADER's row only, with the hairline variant.
- `/quests` — the quest catalog + a progress bar per quest, in the bespoke
  "system window" (double frame + corner brackets) it is the only surface to
  wear — re-skinned to the HALL palette in phase 12, then converged with GILT
  in phase 15 (spec 2026-09-04 §4): the window keeps its HUD identity and only
  its STROKES change paint — a gilt hairline outside, a `gold/20` rule inside,
  four SQUARE corner brackets stroked with the gilt gradient (`HudBracket`,
  local to the page — no volute, so it still reads as a HUD and not as a
  card), a gilt-framed `!` plate with a gilt glyph, and gold `font-regal`
  window sub-headings in `QuestList`.
- `/market` — the on-chain skill catalog + dynamic price
  (`Marketplace.priceOf`, refetched periodically + a discount/premium badge,
  ▼/▲ x% against `basePrice`) + stock with a progress bar + rarity tier
  (`lib/skillTier.ts`, from `maxSupply`) + off-chain metadata (`GET
/metadata/:id.json` — name/description, `image`/`animation_url` with an
  initials fallback through `SkillMedia`) + your balance
  (`SkillCollection.balanceOfBatch`) + buying (`Marketplace.buy`, sending
  `buyValueWei`, the excess is refunded in the same tx). Without a wallet: the
  catalog is still visible, the buy button is disabled and prompts you to
  connect. On another chain: the buy button becomes "Switch to GIWA Sepolia".
  Sold out → the button is disabled. Storefront layout: one
  `rounded-3xl` hero panel filled with the spotlight skill's art (the
  smallest `maxSupply` whose sale has loaded — name, tier, live `priceOf` and
  a CTA that opens that skill's detail dialog; a pulse panel of the same
  height while it resolves), then the catalog as an art-first grid
  (2 / sm:3 / lg:4). The page lives inside the shell's `max-w-7xl` container
  — no full-bleed break-out, which used to slide under the right rail.
  GILT (spec 2026-09-04 §4): the hero takes the full `GiltFrame`, a gilt
  `font-regal` display name, a gilt price numeral and a `GiltButton` CTA (the
  wallet gate it used to show as an arctic-vs-muted fill is now the plaque's
  weight — it still only OPENS the dialog and is never disabled); catalog
  cards and the dialog's art take the hairline-only frame, so the artwork
  keeps the stage; the price PILL hands its arctic fill to the Buy button
  beside it and becomes a gold-framed `hall-deep` well with a gilt numeral
  (two arctic fills in one commerce block diluted the action — gold frames,
  arctic acts); the dialog's Buy is a `GiltButton` with the same handler,
  disabled gate and status labels. Every catalog card and the detail dialog
  also carry ONE link out to that skill's codex page below.
- `/market/[skillId]` — a single skill's **codex page** (spec
  `engineering/specs/2026-09-05-skill-codex-design.md`): its own URL per
  on-chain skill id, deep-linkable and shareable. `app/market/[skillId]/page.tsx`
  is a Server Component purely so `generateMetadata` can run (Next 16: `params`
  is a Promise, awaited) — it parses the segment with `lib/skillIdParam.ts`
  and `notFound()`s anything that is not a positive integer (`/market/abc` →
  404), then renders `SkillCodexView`. No `generateStaticParams`: ids grow
  with every drop, so the route stays dynamic and a new skill gets a working
  page the moment it is registered. Top to bottom: a large portrait media
  stage (`SkillMedia`, so an `animation_url` intro video plays here the day
  the server starts returning one), the identity + stat strip, the codex
  story, ordered how-to steps + the modes note, strengths + the honest
  counterplay line, and the live sale — the same `priceOf` quote, wallet /
  sold-out / inactive gates, `AmountStepper`, `GiltButton` and refund note the
  detail dialog uses, for one id. An id the live catalog does not carry is not
  an error: it renders the calm `market.codex.notFound*` treatment with a way
  back.
- `/clubhouse` — the global X/Twitter-style social feed (CONCEPT.md §7.4b);
  the surface was named Plaza until wave 2, and `/plaza` still resolves to it
  through a permanent, query-preserving redirect in `next.config.ts` (the
  socket events and the `Plaza*` component/hook names are deliberately
  unchanged — that identifier refactor is a recorded follow-up, not this
  wave). Realtime via `plaza:send`/`plaza:history`/`plaza:message`
  (apps/server/API.md). The server still sends history FLAT & chronological
  (`PlazaMessage[]`, with an optional `replyTo` — max depth 1 level); grouping
  it into threads (a post + its replies, newest post first) is purely client
  logic (`lib/plazaThreads.ts`, exposed by `hooks/usePlaza.ts` as `threads`).
  Full guest play for posting/replying (nickname from storage, asked for
  inline when empty — the gate only closes the composer, the feed stays
  readable without a nickname). GILT (spec 2026-09-04 §4): the top-of-feed
  composer (and the nickname gate that stands in for it) is the page's primary
  card and takes the full `GiltFrame` with a `GiltButton` Send; every post in
  the feed takes the hairline-only frame and the inline reply composer takes
  none — a frame and a plaque per open reply box is the "mustard" the spec's
  Risks warn about.

  **Attachments** (`attachment: PlazaAttachment`, `@thebingofi/protocol`
  — a union over `kind: "skill" | "result" | "board"`; the server normalizes
  older `skillId` messages into `attachment: {kind:"skill", skillId}`, so the
  client only ever reads `message.attachment`) are rendered as Twitter
  Card-style cards through `PlazaAttachmentCard` (one switch per `kind`, used
  by `PlazaPost` and `PlazaReply`):
  - **Skill** (`PlazaSkillAttachment`) — a large card: the real artwork from
    `GET /metadata/:id.json` (`hooks/useSkillMetadata.ts`, through
    `SkillMedia`, which already has the initials fallback), the name, the tier
    badge (`lib/skillTier.ts`), click → `/market`. Replaces the old
    `PlazaSkillCard` (deleted).
  - **Result** (`PlazaResultAttachment`) — the win/loss status up front, lines
    as B-I-N-G-O letters (`BingoLetters`, `compact` variant), the number of
    calls, and the opponent's name when there is a single obvious one.
  - **Board** (`PlazaBoardAttachment`) — a mini 5×5 board from `numbers` +
    `marked`, DELIBERATELY plain with no skin artwork: the skins belong to the
    post's author, but `PlazaMessage` does not carry their address, so there
    is no way to know which skins they own (see the comment in the component).

  The composer (`PlazaComposer`) can attach one of them (not both — same as
  the `PlazaAttachment` wire shape, a single field): an "Attach a skill"
  dropdown (skills the wallet OWNS, as before — without a wallet the option
  does not appear) and an "Attach board" toggle button (the player's last
  board from `lib/storage.ts`, if any — no wallet needed). Picking one shows a
  preview using EXACTLY the same card component (WYSIWYG) plus a button to
  remove the attachment. Replying opens an inline composer inside the thread
  (no page change, and with NO attachment menu — it stays as light as X's
  reply box); a thread with many replies shows the top 2 plus an expand
  button. The server rate limit is surfaced as an error banner.

- `/profile` — the player's **own account** page (no address in the URL, works
  for a guest): `shell/PageHeader` (label `shell.myProfile`, title = the
  nickname or `myProfile.guestTitle`), an identity card (avatar tint disc from
  `lib/avatarTint.ts` keyed on the accountId so it survives a rename, plus an
  inline-editable `NicknameField` writing straight to `lib/storage.ts`), a
  Progress card (`Lv n`, XP bar from `lib/playerChip.ts`'s `xpPercent`, season
  points, `W n · P n` — a `CardSkeleton` while a known account's `GET
/progression` is in flight, never a guessed zero), a Quests card
  (`lib/profileStats.ts`'s `questSummary` — a dash, not `0 / 0`, when the
  server has served no progress rows → `/quests`), and a Wallet section:
  connected → the collection grid (`ProfileSkillCard`, the same components the
  public page uses) plus a link to `/profile/<address>`; guest → the
  link-wallet nudge and a Connect button (a `GiltButton`, same handler and
  disabled/`title` gate). GILT (spec 2026-09-04 §4): the identity, Progress
  and Quests cards wear a `GiltFrame` and the Wallet card the hairline-only
  variant (it holds the collection grid, whose tiles are framed already), the
  avatar disc sits in a `GiltRing`, every card micro-label is gold
  `font-regal`, and `Lv n` / the quest fraction are gilt numerals. **The stable accountId never enters
  a URL or a share surface** (wave-2 spec §3): sharing happens on the public
  page below, which is keyed on the wallet address.
- `/profile/[address]` — a shareable public profile (CONCEPT.md §7.4b):
  address validation (viem `isAddress`, invalid → 404 through `notFound()`),
  the on-chain skill collection (`balanceOfBatch` over the whole catalog) +
  tier badge + total items, share buttons (copy link, X, Telegram — the text
  "Check out my TheBingoFi skill collection"). GILT (spec 2026-09-04 §4): the
  identity card is the thing that gets shared, so it takes the full
  `GiltFrame`, a `font-regal` cream heading, a gilt total-items numeral and a
  gold micro-label; the X share (the primary one) is a `GiltButton` while copy
  link and Telegram stay quiet pills — three plaques in a row would read as
  three primary actions. `generateMetadata` per address
  (dynamic title/description) — a Server Component (`page.tsx`) + a Client
  Component (`components/ProfileView.tsx`) for the on-chain/`window`/
  `navigator` reads.

Game shell (every page, `components/shell/GameShell.tsx`, mounted in
`app/layout.tsx` — it replaced the old `Header`): on `lg:` a fixed 4.5rem
rail of ICONS ONLY (brand mark via `Logo` from `@thebingofi/ui`, the five nav
entries as square pills, an en/ko toggle pinned at the bottom) — the labels
live on for assistive tech as `aria-label`+`title`, they just stop taking a
column of width from the content. From `xl:` a second, right-hand rail
(`shell/RightRail`) carries the account chip and the social modules, and the
content is inset by both (`lg:pl-[4.5rem] xl:pr-72`, container `max-w-7xl`).
Below `lg:` the SAME `<nav>` element re-lays-out as a fixed bottom tab bar
(one navigation landmark, not two) with the icon over its label. The
`PlayerChip` is wherever it can be reached: the right rail's top card from
`xl:`, a floating compact avatar button top-right below that (mobile AND the
`lg:` band, where the icon rail has no room and the right rail is not mounted
yet). Inside a live match (`/play/match` and below) the shell renders its
children and nothing else — the board owns the viewport. The chip
carries the identity (avatar, nickname or `shell.guest`, `Lv n` + XP bar from
`GET /progression`) and the menu the header used to hold: "My Profile" →
`/profile` (always shown — the own-account page needs no wallet; it used to
link `/profile/<wallet>` and was hidden from guests entirely),
Connect/Disconnect + the truncated address, the wrong-network switch, a
"Sign in with wallet" entry while the connected wallet has a linked account
but no live session here (Phase 17's manual `wallet:login` retry), and the
en/ko language toggle.
The nickname of a player who has already run `wallet:link` also becomes a link
to their profile in the `/play/match` lobby (`PlayerList`/`Lobby`) — `/clubhouse`
does not (the `PlazaMessage` payload does not carry an address, see
apps/server/API.md).

## Components (`src/components/`)

| Component               | Props                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Used in                                                                                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shell/GameShell`       | `children` — the app's only chrome owner: the 4.5rem icon rail (`lg:`) / bottom tab bar (mobile) / `shell/RightRail` (`xl:`) / content container (`max-w-7xl`, inset by both rails); renders `children` plus the match's night background art, and nothing else, inside a live match (`lib/shellNav.ts`'s `isImmersive`). Outside the match it also mounts `ornament/EmberField` once (GILT ambient dust - launcher only). The rail/tab bar is `hall-deep` chrome with gold-tinted idle icons (`text-gold/70` since LUMEN), a gold-emblem logo slot (`GiltRing`, the mark itself blooming), two faint fade-to-nothing gilt separators (`lg:` only, grouping crest / navigation / settings), and an arctic pill on the ACTIVE ICON only, now wearing a hairline `GiltFrame`, a gold aura and — from `lg:` — a glowing gilt side-indicator bar in the rail's gutter (below `lg:` the bar would point at a neighbouring tab, so the aura and the cream label carry the state instead) — on phone the tab's 10px label sits outside that pill, on the bar, for layout consistency with the `lg:` icon-only rail (cream-on-arctic is 4.86:1, clearing WCAG AA-normal on its own)                                                                                                                                                                                                                                                                                                                                                                                    | every page (`app/layout.tsx`)                                                                                                                                               |
| `shell/PlayerChip`      | `compact?` (avatar disc only, for the floating corner button below `xl:`) — reads wagmi/locale/progression/session directly (nickname + the "Sign in with wallet" menu entry come from `useSession`, so a wallet-bound account's name vanishes the moment its wallet disconnects); both presentations sit at the top of their container, so both menus open downward. GILT: the tinted initial disc sits in a `GiltRing`, and the chip itself carries a `GiltFrame` (hairline-only when `compact`, so the two rings do not fight)                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `shell/RightRail` (top card, full) + `shell/GameShell` (floating button, compact)                                                                                           |
| `shell/RightRail`       | _(no props)_ — the `xl:`-only right rail: `PlayerChip`, the daily leaderboard's top 5 (`getDailyLeaderboard()` on mount) and the Clubhouse's 3 newest posts (`hooks/usePlazaRecent.ts`), each module footer-linked to its full surface. GILT: every module card is a `GiltFrame` with a gold `font-regal` micro-label. Every module owns its OWN fetch and error and renders `home/HomeCard`'s `CardSkeleton`/`CardError` from `lib/homeDashboard.ts`'s `homeCardState`, so one failed request never blanks a sibling                                                                                                                                                                                                                   | `shell/GameShell`                                                                                                                                                           |
| `shell/PageHeader`      | `label, title, action?, children?` — the one header pattern for content surfaces: 10px tracked uppercase micro-label over a **`font-regal` gilt-display `h1`** (tracked caps, cream — gold stays on the micro-label rank; GILT spec 2026-09-04 §3, so every surface using this header inherits the regal title), an optional right-side action on the title's baseline, and an optional supporting line under it. Presentational only (no hooks): the page passes strings already localized. `/quests` deliberately keeps its bespoke (phase-12 HALL-palette) "system window" instead                                                                                                                                                                                                                                                            | `/market`, `/clubhouse`, `/daily`, `/profile`                                                                                                                               |
| `ornament/GiltFrame`    | `children?, corners = true, inset = false, className?` — THE ornate card treatment, and the kit's contract: an absolutely-positioned, `pointer-events-none` OVERLAY (gilt hairline + `--shadow-gilt` aura + a LUMEN lit inner edge one pixel inside that hairline + four blooming `GiltCorner` filigrees), so it drops into any card that is already `relative` without changing that card's layout by a pixel. `corners={false}` is the hairline-only pressure valve for list-dense cards; `inset` floats it one step inside the edge. Also exports `GiltCorner` (the hand-drawn corner: L-bracket + log-spiral volute + dot terminal) and `GiltGradients` (the shared `<defs>` pair, so a frame defines its paint servers ONCE)                                                                                                                                                                                                                                    | `shell/RightRail`, `shell/PlayerChip`, `shell/GameShell` (the active nav pill), `home/PlayerBanner`, `home/HomeCard`, `home/DashboardCards`, `/play` (mode cards, the Ranked lock badge, the nickname panel), `/market` (hero) + `SkillMarketCard`/`SkillDetail` (hairline), `/quests` (the HUD's outer line + `!` plate), `PlazaComposer`/`PlazaFeed`/`PlazaPost`, `/daily` + `DailyResult`/`DailyLeaderboard`, `/profile` + `ProfileView`/`ProfileSkillCard`                                                                                              |
| `ornament/GiltButton`   | `as?, children, className?, ...rest` — the ornate primary action: gilt-edged plaque, a chevron finial at each end, tracked `font-regal` caps. Its lit top bevel, resting gold aura and hover step all live on `.gilt-plaque` in `globals.css` (a `shadow-*` utility on the component would win the cascade and erase them). Renders whatever `as` names (default `button`) and forwards every other prop, so a `<Link href>` keeps its prefetch and a `<button onClick disabled>` keeps its semantics                                                                                                                                                                                                                                                                                                                                                            | `home/DashboardCards` (the PLAY card's CTA, `as="span"`), `/play` (every mode dialog's primary action), `/market` (hero CTA) + `SkillDetail` (Buy), `/clubhouse` (Send + the nickname gate) via `PlazaComposer`, `/daily` (Play), `/profile` (Connect wallet), `ProfileView` (share on X)                                                                                                                                    |
| `ornament/GiltRing`     | `size, children?, className?` — the jewelled avatar frame (gradient band, inner bevel hairline, four compass finials). `children` are centred in a box 78% of `size`, and the SVG is `aria-hidden`/`pointer-events-none`, so an interactive avatar keeps its own hit area and name                                                                                                                                                                                                                                                                                                                                                                                                | `shell/PlayerChip` (avatar), `shell/GameShell` (logo emblem), `home/PlayerBanner` (the level medallion), `/profile` (the identity disc, 80px)                                                                                                                |
| `ornament/Sparkle`      | `className?` — the decorative four-point star beside a display name or section title (`aria-hidden`, no text)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `app/page.tsx` (the greeting line), `/play` (the hub title)                                                                                                                                                  |
| `ornament/EmberField`   | _(no props)_ — the launcher's ambient layer: the LUMEN aurora (four soft radial patches — a gold bloom upper-right, a teal mist lower-right, a warm patch low-left, a cool wash upper-left — over a deep edge vignette; plain static gradients, no keyframes) plus 14 gold specks on ONE shared keyframe (`ember-drift`, `globals.css`), transform/opacity only, staggered delays, fixed positions (not `Math.random()`, or hydration would mismatch). `fixed`/`pointer-events-none`/`-z-10`; frozen, not removed, under `prefers-reduced-motion`                                                                                                                                                                                                                                                                                                                                | `shell/GameShell` (non-immersive branch only — a live match gets none)                                                                                                       |
| `Providers`             | `children`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `app/layout.tsx` (WagmiProvider + QueryClientProvider + `SessionProvider` + `ProgressionProvider`, in that order — Session needs wagmi, Progression needs Session)                                                                                              |
| `SessionProvider`       | `children` — Phase 17's single source of "who am I right now": derives the active session from wagmi × localStorage (`lib/sessionStore.ts` + `lib/session.ts` — a wallet-bound session is presented ONLY while its wallet is connected), exposes `useSession()` (`accountId, kind, nickname, setNickname, canSignInWithWallet, signInWithWallet`), runs the probe-then-`wallet:login` sign-in flow (`GET /wallet/:address` first, so an unlinked wallet is never prompted; ONE automatic attempt per address per page-load, a rejected signature stays guest silently) and re-handshakes the shared socket when the active account changes                                                                                                                                                                                                                                                                                                                                                                             | `Providers`                                                                                                                                                                 |
| `ProgressionProvider`   | `children` — the single owner of `GET /progression`: fetches only while a consumer has subscribed (`useProgression(enabled)`), once per account per page view, and shares it through context. Its accountId is the SESSION's (`useSession`), and the fetched view is tagged with the account it was made for and handed out only while that account is still active — a wallet disconnect never shows the previous account's numbers for even one frame                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `Providers`                                                                                                                                                                 |
| `home/PlayerBanner`     | `progression, error, nickname, onNicknameChange` — Home's identity banner, the numbers only (the greeting moved up into `app/page.tsx`'s own display row): level ring (`lib/playerChip.ts`'s `xpPercent`), XP bar, season points, `W n · P n`, plus a `NicknameField` (carrying Home's own `home.nicknameHint`) while the nickname is empty. No progression yet → an empty ring and dashes, never a guessed number. GILT: the card wears a `GiltFrame`, the level ring became a jewelled medallion inside a `GiltRing` (one fixed 80px diameter, since the ring sizes in px), and the SEASON POINTS / RECORD micro-labels are gold `font-regal`                                                                                                                                                                                                                                       | `/`                                                                                                                                                                         |
| `home/HomeCard`         | `href, label, className?, corners = true, children` + `CardError` (`error`) and `CardSkeleton` (`rows?`) — the shared card frame (solid `bg-card`, a `GiltFrame` overlay, a gold `font-regal` 10px tracked micro-label linking to the full surface; `corners={false}` is the hairline-only variant the list-dense quest/leaderboard cards take). `CardError` is THE error treatment outside the match: a muted `cream-muted` note in a `hall-deep` well, never a red box                                                                                                                                                                                                                                                                                                                                                                                                                                        | `home/DashboardCards`; `/profile` reuses `CardError`/`CardSkeleton` alone (they carry no Home-specific copy — the fallback line is `home.cardError`, "Could not load this") |
| `home/DashboardCards`   | GILT: `PlayHeroCard` = `GiltFrame` + gilt `PLAY` display word + a `GiltButton as="span"` CTA (the whole card is the `Link`, so the plaque must never be a nested interactive element); `DailyCard`'s `#N` is a gilt numeral; the quest/leaderboard cards pass `corners={false}`; owned-skill tiles get a hairline `GiltFrame` over the art. `PlayHeroCard` (`className?`), `DailyCard` (`today, error, status, className?` — `status` is `hooks/useDailyChallenge.ts`'s resolved streak, `lib/dailyStreakSource.ts`'s `ResolvedDailyStreak \| null`), `QuestSnapshotCard` (`quests, progress, error, className?`), `OwnedSkillsCard` (`walletConnected, catalog, balances, metadata, error, className?` — real per-skill art from `hooks/useSkillMetadata.ts`, the marketplace webp as the fallback), `LeaderboardPeekCard` (`entries, error, className?`) — all dumb; each renders its own loading/error state from `lib/homeDashboard.ts`'s `homeCardState`                                                                                                                                                                 | `/`                                                                                                                                                                         |
| `Lobby`                 | `code, players, hostId, mode, maxPlayers, visibility, isQuickMatch, playerId, isHost, canStart, pending, onStartDraft, onLeave, connectedWalletAddress?, walletLinkPending?, onLinkWallet?, loadoutPicker?`                                                                                                                                                                                                                                                                                                                                                                                                                                              | `/play/match` (lobby phase)                                                                                                                                                 |
| `PlayerList`            | `players, hostId, mode?` (renders a BOT badge for `isBot`; rows slide in/out as seats fill)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `Lobby`, `/play/match` (draft phase)                                                                                                                                        |
| `LoadoutPicker`         | `catalog, ownedSkillIds, selected, savedLoadout, catalogLoading, catalogError, ownershipLoading, ownershipError, saving, onToggle, onSave, onRetryCatalog, onRetryOwnership` — "you own no skills" only once ownership was actually read; a failed read shows a retry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `Lobby` (the `loadoutPicker` slot, standard mode)                                                                                                                           |
| `DraftBoard`            | `numbers, selectedIndex, onSelectCell, onSwapCells, onShuffle, valid, validationError?, skins?` (click 2 cells + drag & drop; `skins` from `useBoardSkins` — a skinned cell uses the skill artwork + a scrim + text-shadow, and stays readable)                                                                                                                                                                                                                                                                                                                                                                                                          | `/play/match` (draft phase), `/daily` (without `skins`)                                                                                                                     |
| `MatchBoard`            | `view (MatchView), playerId, onCall, pending, skillSelection?, onSelectSkillCell?, onActivateSkill?, skins?, juice?` — your own board is the number picker; BINGO letters via `BingoLetters`; `skins` same as `DraftBoard`; `juice` (`{ events, consume }` from `useJuice`) drives the daub, the call stamp, the line sweep and the played skill card, and is optional — without it the board renders identically, just still; `onActivateSkill` adds the `SkillHand` under the grid (and with it the "may I play a skill now?" rule, which used to live in `SkillPanel`)                                                                                | `/play/match` (playing phase)                                                                                                                                               |
| `BingoLetters`          | `count, compact?` (1 line = B ... 5 = BINGO)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `MatchBoard`                                                                                                                                                                |
| `match/CallStamp`       | `calls ({id, value}[]), onDone` — the called number drops onto the board and stamps; `pointer-events-none`, `aria-hidden`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `MatchBoard`                                                                                                                                                                |
| `match/LineSweep`       | `lines ({id, lineIndex}[]), onDone` — a frost beam along each newly completed engine `LINES` index (`lib/lineGeometry.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `MatchBoard`                                                                                                                                                                |
| `match/CallTicker`      | `calls (number[])` — the last 8 calls, newest first, in one non-wrapping row                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `MatchBoard`                                                                                                                                                                |
| `match/SkillHand`       | `loadout (SkillInstance[]), disabled, onPlay` — your own loadout as a fanned hand of cards (`lib/handFan.ts`) at the board's bottom edge, charges as pips, keyboard-operable; `disabled` is the whole `<fieldset>`'s state                                                                                                                                                                                                                                                                                                                                                                                                                               | `MatchBoard`                                                                                                                                                                |
| `match/SkillCastCard`   | `cast (SkillCast \| null), name, casterName, onDone` — the played card flying to the board centre, holding through the Nullify window, then fading (resolved) or smashing amber (nullified); `pointer-events-none`, `aria-hidden`                                                                                                                                                                                                                                                                                                                                                                                                                        | `MatchBoard`                                                                                                                                                                |
| `match/NullifyRing`     | `windowMs, secondsLeft, label, children` — the existing amber `pulse-glow` banner plus a 15s depleting SVG ring; the ring is an APPROXIMATION (see the file's honesty note), the server's broadcast is the authority                                                                                                                                                                                                                                                                                                                                                                                                                                     | `SkillPanel`                                                                                                                                                                |
| `SkillPanel`            | `view (MatchView), viewerPlayerId, pending, selection, resolutions, onCancelSelection, onNullify, onPass` — the Nullify banner, the armed Double/Ghost Call notes and the resolution history; the loadout itself moved to `match/SkillHand` under the board                                                                                                                                                                                                                                                                                                                                                                                              | `/play/match` (playing phase)                                                                                                                                               |
| `MatchResult`           | `winnerId, reason?, players, viewerPlayerId?, stats?, juice?, onBackToLanding, onPlayAgain?, onShareToPlaza?, sharePending?, shareError?` — the win/lose moment. `viewerPlayerId` decides win vs defeat, `stats` (`{ lines, calls }`, straight off the finished `MatchView` — there is no XP figure in any server payload) is what counts up, and `juice`'s `match_won` event is what STARTS the sequence: letters cascade → `win-burst` + particles (`match/WinBurst`) → the name springs in → the numbers count up, all inside 1.77 s (`lib/winSequence.ts`). Without `juice`, with reduced motion, or on a defeat the card renders complete and still | `/play/match` (finished phase)                                                                                                                                              |
| `QuestNotifications`    | `notifications (QuestCompletedPayload[])`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `/play/match`                                                                                                                                                               |
| `DailyResult`           | `number, score, callsToBingo, shareCard, markedAtBingo, copied, onCopy` — GILT: the share card carries a full `GiltFrame` (it is made to be screenshotted) with gilt `#N`/score/calls numerals; the three share buttons keep their existing pills                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `/daily`                                                                                                                                                                    |
| `DailyLeaderboard`      | `entries (DailyLeaderboardEntry[])` — GILT: the LEADER's podium row only takes a hairline `GiltFrame` and a gilt score; ranks 2–3 and the table are untouched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `/daily`                                                                                                                                                                    |
| `QuestList`             | `quests, progress` — GILT: the per-window sub-heading is gold `font-regal` with a gold rule; rows, brackets and the gold "done" checkbox are unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `/quests`                                                                                                                                                                   |
| `SkillMarketCard`       | `entry, sale, currentPrice, priceLoading, metadata, onBuy` — art-first with exactly TWO actions (user ruling 2026-09-05): the whole 3:4 art block is an overlay `Link` to the skill's codex page `/market/<skillId>` ("view details"), and the single Buy button only calls `onBuy` to OPEN the detail dialog — the card never submits a transaction itself (amount, wallet gate, quote and tx feedback all live in `SkillDetail`). Commerce block keeps the gold-framed price pill + discount/premium badge and the stock bar. GILT: hairline `GiltFrame` over the whole card (`z-10`). Also exports the `BuyStatus` type the dialog wiring uses | `/market`                                                                                                                                                                   |
| `SkillCodexView`        | `skillId` — the whole `/market/[skillId]` page body (client): the media stage + identity/stats, the codex story, how-to steps, strengths + counterplay, and the live sale. NOT dumb by the rule below — like `/market`'s page it owns the market hooks (`useSkillCatalog`/`useSkillOwnership`/`useMarketplaceSales`/`useSkillPrices`/`useSkillMetadata`/`useBuySkill`/`useWallet`) for its one id, because the route's own page component is a Server Component and cannot. Copy comes from `market.codex` (`entries[effectType] ?? fallback`); the buy wiring is `SkillDetail`'s, unchanged                                                             | `/market/[skillId]`                                                                                                                                                         |
| `SkillMedia`            | `imageUrl?, animationUrl?, label`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `SkillMarketCard`, `home/DashboardCards` — the art slot with an initials fallback (`onError`)                                                                               |
| `NicknameField`         | `id, value, onChange, hint?` — the nickname input plus its "fill this in first" line while the value is empty; `hint` overrides the default mode-picking wording (Home passes `home.nicknameHint`, since Home picks no mode)                                                                                                                                                                                                                                                                                                                                                                                                                             | `/play` (hub + every mode dialog), `home/PlayerBanner`, `/profile` (the own-account page, where it is the permanent inline editor rather than a one-off prompt)             |
| `SkillTierBadge`        | `tier`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `SkillMarketCard`, `PlazaSkillAttachment`, `ProfileSkillCard`                                                                                                               |
| `PlazaFeed`             | `threads (readonly PlazaThread[]), skillName, skillTier, skillImage, nickname, sending, onReply(parentId, text, attachment?)` — GILT: the EMPTY state is one card, so it takes the full `GiltFrame`; a populated feed is a list and gilds per post instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `/clubhouse`                                                                                                                                                                |
| `PlazaPost`             | `post (PlazaMessage), replies (readonly PlazaMessage[]), skillName, skillTier, skillImage, nickname, sending, onReply(text, attachment?)` — GILT: a hairline `GiltFrame` per post, never corners (a feed scrolls forever)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `PlazaFeed` (one per thread)                                                                                                                                                |
| `PlazaReply`            | `reply (PlazaMessage), skillName, skillTier, skillImage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `PlazaPost` (one per reply)                                                                                                                                                 |
| `PlazaComposer`         | `nickname, placeholder, submitLabel, sending, onSubmit(text, attachment?), skillPicker? { label, noneLabel, options: {skillId, label, name, imageUrl?, tier?}[] }, boardOption? { label, activeLabel, numbers, marked }, removeAttachmentLabel?, compact?, onCancel?, cancelLabel?, autoFocus?` — GILT keys off `compact`: the main composer gets a `GiltFrame` and a `GiltButton` Send, the inline reply box keeps its plain arctic pill and no frame                                                                                                                                                                                                                                                                                                                                                          | `/clubhouse` (the main composer, with `skillPicker`/`boardOption`), `PlazaPost` (the inline reply composer, `compact`, without the attachment menu)                         |
| `PlazaAvatar`           | `nickname, className?` (size/text-size through classes, color from `lib/avatarTint.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `PlazaComposer`, `PlazaPost`, `PlazaReply`                                                                                                                                  |
| `PlazaAttachmentCard`   | `attachment (PlazaAttachment), skillName, skillTier, skillImage` — one switch per `kind`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `PlazaPost`, `PlazaReply` (messages/replies with an `attachment`)                                                                                                           |
| `PlazaSkillAttachment`  | `skillId, name, imageUrl?, tier?` — a large card, real artwork through `SkillMedia`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `PlazaAttachmentCard`, `PlazaComposer` (preview)                                                                                                                            |
| `PlazaResultAttachment` | `won, lines, calls, opponent?`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `PlazaAttachmentCard`                                                                                                                                                       |
| `PlazaBoardAttachment`  | `numbers, marked?` — a mini 5×5 board, deliberately without skins (see the comment in the component)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `PlazaAttachmentCard`, `PlazaComposer` (preview)                                                                                                                            |
| `ProfileView`           | `address` — GILT: `GiltFrame` + `font-regal` heading + gilt total-items numeral on the identity card, `GiltButton` for the X share only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `app/profile/[address]/page.tsx` (Client Component body)                                                                                                                    |
| `ProfileSkillCard`      | `entry, balance, tier` — GILT: a hairline `GiltFrame` over the art (`z-10`); the gold ×N badge is lifted to `z-20` so the edge never crosses it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `ProfileView`, `/profile` (the own-account collection grid)                                                                                                                 |

Every component above (except `shell/*`/`Providers`, which are genuinely
cross-cutting) stays "dumb": no direct fetch/socket, it only takes props and
renders markup + calls the callbacks passed down from `app/*/page.tsx` (which
orchestrates the hooks). `shell/PlayerChip` reads
`useWallet`/`useLocale`/`useProgression`/`useSession` directly because
wallet, locale, progression and the session belong to no single page/hook; its display rules still live in
`lib/playerChip.ts` so they stay testable. `useProgression` is a context read
(`ProgressionProvider`), so the chips and Home's banner share one request.
`SkillCodexView` is the other exception: `/market/[skillId]`'s page component
must stay a Server Component (`generateMetadata` only runs in one), so the
view below it plays the orchestrating-page role and owns the hooks.

## Match juice (phase 8)

Every animation and sound in a match is a REACTION to a server view change,
never a prediction. The chain is one way:

1. `hooks/useJuice.ts` keeps the previous `{ phase, match, myPlayerId,
resolutions }` snapshot in a ref and runs `lib/juice.ts`'s pure
   `diffJuice(prev, next)` once per new snapshot.
2. `diffJuice` returns `JuiceEvent`s — `phase_changed`, `number_called`,
   `cells_marked`, `lines_completed`, `turn_changed`, `skill_pending`,
   `skill_resolved`, `match_won` — each with a monotonic id.
3. `lib/juiceQueue.ts`'s `advanceJuice` admits only the kinds a component
   actually consumes, caps the queue, and retires an event when its consumer
   calls `consume(ids)` — so every effect fires exactly once, never twice on
   a re-render.
4. Consumers are dumb components: `MatchBoard` (daub, `match/CallStamp`,
   `match/LineSweep`, `match/CallTicker`, `match/SkillHand`,
   `match/SkillCastCard`), `SkillPanel` (`match/NullifyRing`) and
   `MatchResult` (`match/WinBurst`, the count-up in `lib/winSequence.ts`).
5. Sounds fan out from one pure table, `soundsFor(event)` — keeping them in a
   single function is what makes "exactly once" testable.

**Honesty rules (the server is authoritative).** No fake timers and no
invented numbers. There is no turn deadline in `MatchView`, so the active
turn gets a _pulse_, not a countdown. The Nullify ring may draw 15 s only
because the server's window really is 15 s (`DEFAULT_NULLIFY_TIMEOUT_MS`); it
is labelled an approximation, and the authority over when the window ends is
the server's broadcast alone. The result card counts up lines and calls — the
two figures the finished `MatchView` actually carries — not an XP number no
payload contains. Nothing is marked optimistically: a cell daubs because
`cells_marked` said the server marked it.

**SFX** (`lib/sfx.ts`): six sounds synthesised with plain oscillators and gain
envelopes, no audio files. Sound is ON by default; the `AudioContext` is
constructed lazily and only after a real user gesture (autoplay policy), and
the mute button on `/play/match` (`aria-pressed`, both locales) persists to
`localStorage` under `SFX_STORAGE_KEY` — an unreadable storage falls back to
ON. Reduced motion does NOT mute: motion and sound are separate accessibility
choices, and mute is the only control over audio.

**LUMEN light layer** (spec 2026-09-04 §5, `globals.css` + `@thebingofi/ui`'s
`theme.css`): the light over GILT's metal, implemented CENTRALLY so it lands
everywhere at once and no card is hand-tuned.

- `theme.css` adds `--glow-gilt` / `--glow-gilt-strong` (an ornament's resting
  and attention bloom) and `--shadow-lift` (a card's real elevation shadow,
  as opposed to `--shadow-gilt`, which is an aura).
- `.card-lit` replaced the one drop-shadow string all ~24 launcher cards used
  to repeat: a lit 1px top edge, a dark under-edge, `--shadow-lift`, and a
  vertical wash (`background-image`, so `bg-card` / `hover:bg-card-raised`
  still work underneath). A card with full-bleed ART stacks its `<Image>`
  above the wash, so only the shadow and the frame's own lit edge show there.
- `.gilt-bloom` / `.gilt-bloom-strong` are `filter: drop-shadow` (never
  `box-shadow` — these are SVG paths, and only a drop-shadow follows the drawn
  shape). `.text-gilt` carries a faint base bloom; `.text-gilt-bloom` is the
  strong one, reserved for the four display moments and REPLACING the base
  filter rather than adding to it.
- Everything in the layer is STATIC — no keyframes, so `prefers-reduced-motion`
  has nothing to switch off and the aurora, the card light and every ornament
  bloom look identical with it on.

**Reduced motion**: every new keyframe is switched off in the same
`@media (prefers-reduced-motion: reduce)` block in `globals.css` that defines
it, the phase cross-fade collapses to `duration: 0`, `DraftBoard` drops
`layout` so a swap is an instant re-render, and the result card mounts
settled — full BINGO and the final numbers on its first frame. Verified with
a full VS Bot match under Playwright `reducedMotion: "reduce"`: zero CSS
animations and zero JS-driven motion at every sample, the game fully
playable.

## Types from the server (do not duplicate)

- `import type { ... } from "@thebingofi/protocol"` — every Socket.IO event
  type (`ClientToServerEvents`, `ServerToClientEvents`, `LobbyView`,
  `MatchView`, `PlazaMessage`, `SkillMetadataResponse`, etc.).
- `import { ... } from "@thebingofi/engine"` — the pure engine
  functions/constants (`validateBoard`, `BOARD_SIZE`, `MIN_NUMBER`,
  `MAX_NUMBER`, `MIN_PLAYERS`, `WILD_DAUB`/`CELL_SWAP`/etc.,
  `markedCellsFor`).
- Apps never import `@thebingofi/server`; the ESLint boundary rule enforces this.
- Contract ABIs and addresses: `import { ... } from "@thebingofi/chain"` (see
  `lib/chain.ts`) — generated from the Foundry project by
  `contracts/export-artifacts.sh`, see `../../contracts/README.md`. NEVER
  hardcode a contract address outside `lib/chain.ts`.

## Verification

```bash
pnpm --filter @thebingofi/web exec tsc --noEmit
pnpm --filter @thebingofi/web exec eslint .
pnpm --filter @thebingofi/web test    # 284 unit tests (lib/ + i18n/)
pnpm --filter @thebingofi/web build
```

All four must be clean before a PR. The wallet/marketplace flows (connect,
sign, buy) need a real browser + wallet extension to be tested by hand — they
cannot be tested headless; the unit tests over `lib/`/`i18n/` plus the code
structure (typecheck+build) are the guarantees available in CI.
