# Monorepo Restructure, Landing/App Split, and EN+KO Localization — Design

- **Status:** Approved design, awaiting implementation plans
- **Date:** 2026-08-31
- **Owners:** Logic team (contracts / server / FE logic). UI team (Bima) owns styling inside `apps/*/src/components` and `packages/ui` primitives.
- **Supersedes:** the flat `web/` + `server/` layout, the Indonesian/English UI, and the single Vercel project serving both marketing and game.

## 1. Summary

TheBingoFi has passed its funding milestone and is moving to production. This design:

1. Splits the frontend into a **marketing landing site** (`thebingofi.xyz`) and the **game app** (`app.thebingofi.xyz`), deployed independently.
2. Restructures the repository into an **extraction-ready monorepo** (`apps/*` + `packages/*` + Turborepo). Any app can later be lifted into its own repository by publishing the `@thebingofi/*` packages, with no source changes.
3. Replaces the Indonesian/English UI with **English + Korean**, moves every user-visible string out of the server, and makes the codebase (comments, docs, captions) **English-only**, enforced by CI.
4. Adds the production baseline the repo lacks: CI, formatting, dependency-boundary linting, deployment runbook.

Gameplay rules, the game engine, the contracts, and the server's behaviour do not change except where noted in §7 (protocol additions).

## 2. Goals and non-goals

### Goals

- Two deployables for the frontend, each buildable and deployable without the other.
- No app imports another app. No relative import leaves an app's or package's folder. Shared code lives in `packages/*` with `package.json` `exports`.
- Single source of truth for: game rules (`engine`), wire types (`protocol`), chain artifacts and network definition (`chain`), design tokens (`ui`), locale primitives and shared vocabulary (`i18n`).
- Server emits **data and codes, never sentences**; every user-visible string is rendered by the client in `en` or `ko`.
- Korean landing pages indexable by search engines (path-based routing with `hreflang`).
- English-only source and documentation, with a CI check preventing regression.
- Each phase ships as one PR that leaves `main` green and deployable.

### Non-goals (tracked as follow-ups, §17)

- Reconnect grace period, chain indexer, dedicated RPC, P2P marketplace, friends/referral, clubs, spectator, events, season pass.
- Dedicated asset origin/CDN for NFT metadata images.
- Protocol version handshake.
- End-to-end test suite for the game app (only a landing smoke suite is in scope).
- Korean version of the intro video; Korean NFT metadata (ERC-1155 metadata stays English).

## 3. Current state (what this design changes)

| Coupling today | Why it blocks extraction |
|---|---|
| `web/` imports `@thebingofi/server/protocol` and `/engine` (35 sites) — raw `.ts` from the server's source tree | The app depends on another app's source layout. |
| `web/src/lib/chain.ts` imports `../../../contracts/abi/*.json` and `../../../contracts/deployments/91342.json` | Relative path out of the package. |
| `server/` reads `contracts/deployments/91342.json` by filesystem path at boot (`index.ts`, `chain/defaultVerifier.ts`) | Runtime dependency on repo layout. |
| `giwaSepolia` `defineChain` duplicated in `web/src/lib/chain.ts` and `server/src/chain/config.ts` | Drift risk. |
| `video/` copies assets from `web/public` and imports the deployments JSON by relative path | Tolerated — `video/` is a standalone tool, not an app to extract; paths are repointed. |
| Server owns user-facing text: quest titles (`"Play 3 matches"` — formerly Indonesian copy), daily share-card text with an `id\|en` locale, free-text ack errors, `"Bot Lv3"` nicknames, Indonesian console warnings | Blocks Korean UI and violates the data-not-sentences principle. |
| ~62 source files and ~2,500 lines of Markdown contain Indonesian | Team language is English; partner market is Korean. |
| No CI, no formatter, no Turborepo, single Vercel project | Production baseline missing. |

Repository facts relevant to sequencing: only `main` exists, no open branches; Node 24 pinned (`.node-version`), pnpm 10.33; server tests 264 pass (2 opt-in skipped); `docs/` is the Mintlify site root and is published wholesale, so engineering documents live in `engineering/`, not `docs/`.

## 4. Target repository layout

```
.
├── apps/
│   ├── landing/          @thebingofi/landing   Next.js 16, marketing site, en/ko path routing   → thebingofi.xyz
│   ├── web/              @thebingofi/web       Next.js 16, the game app, client locale toggle   → app.thebingofi.xyz
│   └── server/           @thebingofi/server    Node 24, Socket.IO + HTTP JSON API               → Railway
├── packages/
│   ├── engine/           @thebingofi/engine    pure game rules, bot, daily challenge, quest engine
│   ├── protocol/         @thebingofi/protocol  wire types (Socket.IO events, views, HTTP responses, error codes)
│   ├── chain/            @thebingofi/chain     GIWA chain definition, typed ABIs, deployment addresses
│   ├── ui/               @thebingofi/ui        Tailwind theme tokens, brand assets, presentational primitives
│   ├── i18n/             @thebingofi/i18n      Locale type, negotiation, client locale store, shared vocabulary
│   └── config/           @thebingofi/config    shared tsconfig, ESLint, Prettier presets
├── contracts/            Foundry project (unchanged); export-artifacts.sh publishes into packages/chain
├── docs/                 Mintlify whitepaper site (public; unchanged in structure)
├── engineering/          specs/ and plans/ (this document lives here)
├── video/                Remotion intro film (standalone npm project; paths repointed)
├── scripts/              repo-level scripts (check-language.mjs)
├── .github/workflows/    ci.yml, contracts.yml
├── turbo.json  pnpm-workspace.yaml  package.json  .node-version  .prettierrc  .editorconfig
├── railway.json  .railwayignore  DEPLOYMENT.md  CLAUDE.md  CONCEPT.md  README.md  BRIEF.md
```

Package names are unchanged where they exist (`@thebingofi/web`, `@thebingofi/server`) so deploy filters keep working. Directory names change; package names do not.

### 4.1 Dependency graph

```
apps/landing ──► ui, i18n, chain
apps/web ──────► ui, i18n, chain, protocol, engine
apps/server ───► engine, protocol, chain
packages/protocol ──► engine (types only)
packages/chain ─────► viem (peer)
packages/ui ────────► react, next (peers)
packages/engine, packages/i18n, packages/config ──► nothing
```

### 4.2 Dependency rules (enforced)

1. An app never depends on another app (`no-restricted-imports` on `@thebingofi/web`, `@thebingofi/landing`, `@thebingofi/server`).
2. No import may reach outside its own package or app directory (`import-x/no-relative-packages`).
3. `packages/*` never import from `apps/*`.
4. `packages/engine` and `packages/i18n` have zero runtime dependencies. `packages/protocol` is types plus one runtime value, the `ALL_ERROR_CODES` list.
5. Everything an app needs from the repo arrives through `@thebingofi/*` package imports or its own `public/`.

Violations fail `turbo run lint` in CI.

## 5. Packages

All packages are **just-in-time TypeScript**: `package.json` `exports` point at `src/*.ts`; consumers compile (Next via `transpilePackages`; Node via native type stripping in dev; the server bundles for production — §6). Every package `tsconfig` extends `@thebingofi/config/tsconfig/*.json`, which sets `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`, `module: nodenext`. Relative imports inside packages use explicit `.ts` extensions (Node requirement, already the convention).

### 5.1 `@thebingofi/engine`

- **Purpose:** the authoritative game rules and the pure helpers built on them. No I/O, no framework, no dependencies.
- **Moves from `server/src`:** `engine/{board,lines,match,skills,index}.ts`, `bot/bot.ts`, `daily/challenge.ts`, `quest/{quest,events,index}.ts`, and their tests.
- **Exports:** `.` (board, lines, match, skills — today's `engine/index.ts`), `./bot`, `./daily`, `./quest`.
- **Removed:** `daily/share.ts` (share-card *text*; moves to the app, §7.3). `daily/index.ts` re-exports `challenge.ts` only.
- **Added:** `EngineError` — `class EngineError extends Error { readonly code: ErrorCode }` (field declared and assigned in the constructor body; no parameter properties, per `erasableSyntaxOnly`). `match.ts`/`skills.ts` throw `EngineError` with codes from §7.2; messages stay English for logs.
- **Tests:** `node --test`; the existing engine, bot, daily, quest test files move unchanged (imports repointed), plus tests for `EngineError` codes.

### 5.2 `@thebingofi/protocol`

- **Purpose:** the one place the wire shape of every realtime event and HTTP response is declared. Types plus one runtime value, the `ALL_ERROR_CODES` list. Both the server (`new Server<ClientToServerEvents, ServerToClientEvents>`) and the app compile against it, so drift is a compile error.
- **Moves from `server/src`:** `api/protocol.ts`; the view *types* from `realtime/views.ts` (`LobbyPlayerView`, `LobbyView`, `RoomSummary`, `MatchPlayerPublicView`, `PendingSkillView`, `MyTurnArmedView`, `MatchView`); `PlazaMessage`/`PlazaAttachment` types from `plaza/plaza.ts`; `LeaderboardEntry` from `api/dailyLeaderboard.ts`; `SkillMetadataResponse`.
- **Newly declared here (were server-internal):** `RoomPhase`, `RoomMode`, `RoomVisibility`, `MatchEndReason` string unions — they are wire-visible.
- **Added:** `LocalizedText`, `ErrorCode`, `Ack<T>` / `ApiEnvelope<T>` failure shape with optional `code` (§7).
- **Depends on:** `@thebingofi/engine` for `Board`, `SkillArgs`, `SkillInstance`, `ChallengeResult`, `QuestDef`, `QuestProgress`.
- **Stays in the server:** the view *builders* (`lobbyView`, `roomSummaryView`, `matchViewFor`), Plaza validation and storage, leaderboard storage — all typed against this package.
- **Tests:** type-level only (`tsc --noEmit`). A `typecheck` task is the test.

### 5.3 `@thebingofi/chain`

- **Purpose:** everything a client of the contracts needs, generated from the Foundry project, never hand-written.
- **Contents:**
  - `src/chain.ts` — `giwaSepolia` (`viem` `defineChain`, id 91342, RPC `https://sepolia-rpc.giwa.io/`, explorer `https://sepolia-explorer.giwa.io`), replacing both duplicates.
  - `abi/{SkillRegistry,SkillFactory,SkillCollection,Marketplace}.ts` — `export const skillRegistryAbi = [...] as const satisfies Abi;` generated from `forge inspect <C> abi --json`. `as const` gives full `viem`/`wagmi` type inference (today's JSON imports are cast to the loose `Abi` type).
  - `deployments/91342.json` — copied from `contracts/deployments/91342.json`; `src/deployments.ts` types it (`Deployment = { chainId, contracts: { SkillRegistry, SkillFactory, SkillCollection, Marketplace }, treasury, timestamp }`) and exports `getDeployment(chainId): Deployment` and `DEFAULT_CHAIN_ID = 91342`.
  - `src/index.ts` — re-exports; helpers `explorerAddressUrl`, `explorerTxUrl`, `truncateAddress` (moved from `web/src/lib/chain.ts`; pure).
- **Generation:** `contracts/export-artifacts.sh` (renamed from `export-abi.sh`) writes the four `abi/*.ts` files and copies `deployments/*.json`. `forge script Deploy.s.sol` keeps writing `contracts/deployments/<chainId>.json` (its `fs_permissions` are unchanged); the export script is the bridge. CI job `artifacts-sync` runs the script and fails on `git diff --exit-code packages/chain`.
- **Depends on:** `viem` (peer, the version both apps and server already use).
- **Consumers:** server (`chain/config.ts` imports `giwaSepolia`; `defaultVerifier.ts` and `index.ts` resolve addresses as `env override → getDeployment(DEFAULT_CHAIN_ID)`, dropping the filesystem read; the DI parameter becomes `deployment?: Deployment` instead of a file path and tests pass a fixture object), web (`lib/chain.ts` keeps the wagmi config and `NEXT_PUBLIC_*` overrides, imports the rest), landing (contract table), video (relative import of `packages/chain/deployments/91342.json` — accepted for the standalone tool).
- **Tests:** `node --test` — deployment JSON shape, every ABI exports a non-empty array, `getDeployment(91342)` returns the four addresses as `0x`-prefixed 40-hex strings.

### 5.4 `@thebingofi/ui`

- **Purpose:** the shared visual foundation both Next apps build on; the seed of the design system the UI team owns.
- **Contents:**
  - `styles/theme.css` — the Tailwind v4 `@theme` block from today's `web/src/app/globals.css` (colour tokens `night`, `frost`, `snow`, `ice`, `glacier*`; font variables) plus the global button-cursor rules. Game-specific keyframes (`daub-pop`, `letter-pop`, `pulse-glow`) stay in `apps/web/src/app/globals.css`.
  - `assets/` — `logo.svg`, `skills/{wild-daub,double-call,ghost-call,cell-swap,nullify}.webp` (512×512, generated from the PNG masters with `cwebp -q 82`), `cards/{vs-player,vs-bot,create-room,open-room,card-marketplace}.webp`, `bg.webp`, `portrait-bg.webp`. Imported as static images (`import art from "@thebingofi/ui/assets/skills/wild-daub.webp"`) so Next optimises them and neither app duplicates them in `public/`.
  - `src/` — `Logo`, `SkillArt` (effectType → artwork), `Button`, `Pill`. Presentational only; no data fetching, no wallet, no socket.
- **Consumers' CSS:** each app's `globals.css` is `@import "tailwindcss"; @import "@thebingofi/ui/styles/theme.css"; @source "../../../../packages/ui/src";` — the `@source` line is required for Tailwind v4 to see class names used inside the package.
- **NFT metadata masters** (`apps/web/public/assets/skills/*.png`, 768×768) stay in the app because `GET /metadata/:id.json` points wallets at those URLs. Moving them to a dedicated asset origin is follow-up §17.
- **Depends on:** `react`, `next` (peers). Fonts (`next/font/google`) stay in each app's `layout.tsx`; the package only names the CSS variables (`--font-baloo`, `--font-nunito`, `--font-geist-mono`).
- **Tests:** `typecheck` + `lint`. Visual quality is the UI team's review.

### 5.5 `@thebingofi/i18n`

- **Purpose:** locale primitives and the vocabulary both apps share, so "Wild Daub" is described identically on the landing page and in the match.
- **Contents:**
  - `src/locale.ts` — `LOCALES = ["en", "ko"] as const`, `Locale`, `DEFAULT_LOCALE = "en"`, `isLocale(x)`, `negotiateLocale(acceptLanguageHeader: string | null): Locale` (RFC 7231 q-value parsing; `ko`, `ko-KR` → `ko`; anything else → `en`).
  - `src/store.ts` — the client locale store from today's `web/src/lib/locale.ts` generalised to `Locale` (`getLocale`, `setLocale`, `subscribeLocale`, storage key `thebingofi:locale`, syncs `document.documentElement.lang`).
  - `src/react.ts` (export `./react`) — `useLocale()` via `useSyncExternalStore`, server snapshot `DEFAULT_LOCALE`.
  - `src/vocabulary/` — shared dictionaries typed per locale: `skills.ts` (name, effect, counter, charge for each `effectType`; names stay in Latin script in both locales — see §8.4), `modes.ts` (Quick Match, VS Bot, Create Room, Room Browser), `brand.ts` (product name, tagline, "Launch App").
  - `src/parity.ts` — `assertKeyParity(base, other, path?)`: throws listing missing/extra keys; used by the package's own tests and by each app's dictionary test.
- **Depends on:** nothing (React is an optional peer, only for `./react`).
- **Tests:** `node --test` — `negotiateLocale` cases (`ko-KR,ko;q=0.9,en;q=0.8` → `ko`; `en-US` → `en`; `id-ID` → `en`; `null` → `en`; malformed → `en`), `isLocale`, key parity of every shared dictionary.

### 5.6 `@thebingofi/config`

- `tsconfig/base.json` (strict, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `skipLibCheck`, `forceConsistentCasingInFileNames`), `tsconfig/node.json` (`module: nodenext`, `target: es2022`, `allowImportingTsExtensions`, `noEmit`), `tsconfig/nextjs.json` (today's `web/tsconfig.json` settings on top of base), `tsconfig/react-library.json`.
- `eslint/base.js`, `eslint/next.js` (wraps `eslint-config-next/core-web-vitals` + `typescript`), `eslint/node.js` — flat config; base includes `eslint-plugin-import-x` with `import-x/no-relative-packages` and the `no-restricted-imports` app rule (§4.2).
- `prettier.config.js` — `printWidth: 120`, double quotes, `trailingComma: "all"`, semicolons (matches the prevailing style so the one-time format is small).

## 6. Build and runtime model

- **Turborepo** (`turbo.json`): tasks `build` (`dependsOn: ["^build"]`, outputs `.next/**` minus cache, `dist/**`), `typecheck` (`dependsOn: ["^typecheck"]`), `lint`, `test`, `format:check`, `dev` (`persistent`, uncached). Per-task `env` declares what affects output: `apps/web#build` → `NEXT_PUBLIC_SERVER_URL`, `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_*_ADDRESS`; `apps/landing#build` → `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL`; `apps/server#test` → `RUN_CHAIN_TESTS`, `RUN_DB_TESTS`, `DATABASE_URL`. Remote cache via Vercel (`turbo login && turbo link`) is recommended but not required.
- **Root `package.json`:** `packageManager: "pnpm@10.33.2"` (Corepack pin), `engines.node >=24`, scripts `build/lint/typecheck/test/format/format:check` delegating to `turbo run`, `dev` = `turbo run dev --filter=@thebingofi/web --filter=@thebingofi/server`, `dev:landing`.
- **Ports:** web 3000, server 3001, landing 3002.
- **Next apps:** `transpilePackages: ["@thebingofi/engine", "@thebingofi/protocol", "@thebingofi/chain", "@thebingofi/ui", "@thebingofi/i18n"]`; `turbopack.root` set to the repository root so the stray `video/package-lock.json` cannot confuse workspace-root inference.
- **Server dev:** `node --watch src/index.ts`. Node strips types natively; workspace packages resolve through pnpm symlinks to real paths under `packages/`, which is outside any `node_modules` directory, so Node's "no type stripping inside node_modules" rule does not apply. Phase 1 verifies this with a boot smoke test.
- **Server production:** `build` = `tsup src/index.ts --format esm --platform node --target node24` with `noExternal: ["@thebingofi/engine", "@thebingofi/protocol", "@thebingofi/chain"]` (workspace packages are inlined; `pg`, `socket.io`, `viem` stay external) → `dist/index.js`; `start` = `node dist/index.js`. Rationale: any pruned or containerised deploy would place JIT `.ts` packages under `node_modules`, where Node refuses to strip types; bundling removes that failure class entirely. `import.meta.main` (used to guard boot) is supported by Node 24 and left untouched by the bundler.
- **`apps/server/package.json`** loses its `./protocol` and `./engine` exports (moved). It is never imported by anything.

## 7. Protocol changes (backward compatible where marked)

### 7.1 `LocalizedText`

```ts
export type LocalizedText = Readonly<Record<Locale, string>>; // { en: string; ko: string }
```

- `QuestDef.title: LocalizedText` (was `string`), plus `QuestDef.description?: LocalizedText`.
- `QuestCompletedPayload.title: LocalizedText`.
- Quest catalog data (`exampleQuests`) carries both languages. Quests stay data-driven: a new quest is data only, no client deploy.

### 7.2 Error codes (additive)

```ts
export type ErrorCode =
  | "ROOM_NOT_FOUND" | "ROOM_FULL" | "ROOM_ALREADY_STARTED" | "ROOM_MODE_UNAVAILABLE"
  | "NOT_IN_ROOM" | "NOT_HOST" | "NOT_ENOUGH_PLAYERS"
  | "INVALID_NICKNAME" | "INVALID_ROOM_CODE" | "INVALID_PLAYER_COUNT" | "INVALID_BOT_LEVEL"
  | "INVALID_BOARD" | "BOARD_ALREADY_SUBMITTED" | "DRAFT_NOT_STARTED"
  | "NOT_YOUR_TURN" | "NUMBER_ALREADY_CALLED" | "INVALID_NUMBER" | "MATCH_FINISHED" | "MATCH_NOT_STARTED"
  | "SKILL_PENDING" | "SKILL_NOT_AVAILABLE" | "SKILL_ALREADY_USED_THIS_TURN" | "SKILL_INVALID_TARGET" | "NOT_AWAITING_RESPONSE"
  | "WALLET_NOT_CONNECTED" | "WALLET_NOT_LINKED" | "WALLET_SIGNATURE_INVALID" | "WALLET_NONCE_EXPIRED"
  | "LOADOUT_INVALID" | "LOADOUT_NOT_OWNED" | "LOADOUT_PHASE_CLOSED"
  | "RATE_LIMITED" | "MESSAGE_TOO_LONG" | "MESSAGE_EMPTY" | "INVALID_ATTACHMENT" | "REPLY_TARGET_NOT_FOUND" | "REPLY_DEPTH_EXCEEDED"
  | "CHAIN_UNAVAILABLE" | "INTERNAL";
```

- `Ack<T>` failure becomes `{ ok: false; error: string; code?: ErrorCode }`; `ApiEnvelope<T>` failure likewise. `error` keeps the English diagnostic; clients render `code` in the active locale and fall back to `error` when `code` is absent or unknown.
- Engine throws `EngineError(code, message)`; `realtime/rooms.ts` and `plaza/plaza.ts` throw the same class; `safeHandler` in `realtime/server.ts` maps `EngineError` → `{ ok:false, error, code }` and any other exception → `code: "INTERNAL"` with a generic message (raw internals are logged, not sent).
- The implementation plan enumerates every existing `throw` site and assigns a code; codes listed above and unused after that pass are removed from the union.

### 7.3 Daily share card moves to the client

- `POST /daily/play` returns `ChallengeResult` only (`number`, `callsToBingo`, `linesPerCall`, `score`, `markedAtBingo`). `shareCard` and `shareCardEn` are removed (breaking, coordinated in the same PR as the client change).
- `apps/web/src/lib/dailyShare.ts` renders the headline from the active dictionary and the 5×5 emoji grid from `markedAtBingo` (logic moved verbatim from `server/src/daily/share.ts`; the board's numbers are still never exposed). Unit-tested.

### 7.4 Bot identity as data

- `LobbyPlayerView.botLevel?: number` and `MatchPlayerPublicView.isBot: boolean`, `botLevel?: number` (additive). The server still sets a nickname for the bot seat; clients render `isBot` seats from `botLevel` in the active locale and ignore the nickname.

### 7.5 Reasons and phases as unions

- `MatchEndedPayload.reason?: MatchEndReason` with `MatchEndReason = "player_left" | "player_disconnected"`; `RoomPhase`, `RoomMode`, `RoomVisibility` declared in `protocol` (unchanged values).

## 8. Localization

### 8.1 Principle

The server never produces text for humans. It produces data (`LocalizedText` for content that must stay data-driven, such as quests) and codes (`ErrorCode`). Clients own rendering. Logs and diagnostics are English.

### 8.2 Game app (`apps/web`)

- Locale = client preference via `@thebingofi/i18n` store + `useLocale()`; switcher stays in the header; `document.documentElement.lang` follows it; SSR snapshot is `en`.
- `src/i18n/en.ts`, `src/i18n/ko.ts`, `src/i18n/index.ts` (`dictionaries: Record<Locale, AppDictionary>`, `AppDictionary = typeof en`, `ko` annotated `AppDictionary` so a missing key is a type error) — replacing `strings.ts`. Existing `id` strings are deleted; `en` is reviewed for quality; `ko` is written fresh. Dynamic-key lookups (`effectNames[effectType]`) use `Record<string, string>` slices as today.
- `src/i18n/errors.ts` — `ErrorCode → string` per locale, used by every place that shows `room.state.error`/HTTP errors. Unknown code → the server's `error` string.
- Shared vocabulary (skill names/effects, mode names, brand) comes from `@thebingofi/i18n` and is spread into the app dictionary, not re-declared.
- `src/i18n/*.test.ts` — key parity `en` ↔ `ko` (runtime, via `assertKeyParity`), every `ErrorCode` has a message in both locales, every skill `effectType` the engine exports has vocabulary.
- Rule for testability: `src/i18n/*` and `src/lib/*` use relative imports only (no `@/` alias), so `node --test` runs them without a path-alias loader. Components keep using `@/`.

### 8.3 Landing (`apps/landing`)

- Server Components for content, metadata and locale (no client locale store); motion lives in isolated `"use client"` leaf islands that receive resolved strings as props.
- Routes: `src/app/[locale]/layout.tsx` (`generateStaticParams` → `en`, `ko`; `dynamicParams = false`; `<html lang={locale}>`), `src/app/[locale]/page.tsx`, `src/app/[locale]/not-found.tsx`, `src/app/[locale]/opengraph-image.tsx` (per-locale OG image via `ImageResponse`), `src/app/sitemap.ts`, `src/app/robots.ts`.
- `src/proxy.ts` (Next 16 name for middleware): for `/` and any path without a locale prefix → redirect to `/${locale}${path}` where locale = `NEXT_LOCALE` cookie if valid, else `negotiateLocale(Accept-Language)`. On any request that already carries a valid locale prefix, set `NEXT_LOCALE` to it (so the switcher — a plain `<Link href="/ko">` — persists the choice). Matcher excludes `_next`, `api`, files with extensions, and the redirect paths in 9.3.
- Metadata per locale: `title`, `description`, `openGraph`, `alternates.canonical`, `alternates.languages` (`en`, `ko`, `x-default` → `en`), absolute URLs from `NEXT_PUBLIC_SITE_URL`.
- Dictionaries: `src/i18n/en.ts`, `src/i18n/ko.ts`, `getDictionary(locale)`; parity test as in the app.

### 8.4 Korean copy policy

- Product and brand nouns stay in Latin script in both locales: `TheBingoFi`, `GIWA`, `GASOK`, skill names (`Wild Daub`, `Double Call`, `Ghost Call`, `Cell Swap`, `Nullify`), `B-I-N-G-O` letters, room codes, wallet addresses.
- Feature names use established Korean gaming loanwords where natural (데일리 챌린지, 퀘스트, 마켓플레이스, 로드아웃, 랭킹) and Korean otherwise.
- Register: polite formal (`-습니다/-세요`) for UI, consistent across both apps. Numbers, dates, and plurals go through `Intl` with the active locale.
- The author (this team) writes the Korean to production standard; **a native-speaker review is a launch checklist item** (§14). One file per locale keeps the review surface to `apps/web/src/i18n/ko.ts`, `apps/landing/src/i18n/ko.ts`, `packages/i18n/src/vocabulary/*.ts`.
- ERC-1155 metadata (`name`/`description` from `GET /metadata/:id.json`) stays English — the standard is single-language and wallets display it as-is.

## 9. Landing site

### 9.1 Content (all from `CONCEPT.md`, en + ko)

1. **Hero** — eyebrow (free-to-play · non-gambling · GIWA L2), headline, sub-headline, primary CTA **Launch App** → `NEXT_PUBLIC_APP_URL`, secondary CTA → whitepaper; fact chips (2–5 players, 5 skill NFTs, zero transactions while playing, GIWA Sepolia).
2. **How to play** — three steps: draft your 5×5 board; players call numbers in turns; first to five lines wins (each line lights one B-I-N-G-O letter).
3. **Modes** — Quick Match, VS Bot (10 levels), Create Room (private code / public), Room Browser; card art from `@thebingofi/ui`; every card links to the app root.
4. **Skills** — five cards (art, name, effect, counter, charge) from shared vocabulary; note on loadout limits and server-side execution.
5. **Social & live-ops** — Daily Challenge, Quests, Plaza, Marketplace, public profiles; each tile deep-links to the app path.
6. **On-chain** — "web2 gameplay, web3 ownership" explainer; chain facts (GIWA Sepolia, chain id 91342, OP Stack); contract table (name, address, explorer link) from `@thebingofi/chain`; note that mainnet is not yet live.
7. **Footer** — whitepaper, GitHub, explorer, Launch App, locale switcher.

### 9.2 Environment

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | yes | Launch App target and redirect destination. Local: `http://localhost:3000`. Production: `https://app.thebingofi.xyz`. Build fails if unset (checked in `next.config.ts`). |
| `NEXT_PUBLIC_SITE_URL` | yes | Absolute base for canonical/hreflang/sitemap/OG. Production: `https://thebingofi.xyz`. |

### 9.3 Redirects for paths that used to be the app

`next.config.ts` `redirects()`: `/play`, `/daily`, `/quests`, `/market`, `/plaza`, `/profile/:path*` → `${NEXT_PUBLIC_APP_URL}<same path>`, `permanent: false` (307; query string preserved by Next). These run before `proxy.ts` and keep every Plaza/profile link already shared on the old domain working.

## 10. Game app changes (`apps/web`)

- Directory move `web/` → `apps/web/`; imports repointed to `@thebingofi/{engine,protocol,chain,ui,i18n}`; `lib/chain.ts` shrinks to the wagmi config + env overrides.
- `next.config.ts`: `transpilePackages` (§6), `turbopack.root`, `images.remotePatterns` for metadata images on `app.thebingofi.xyz` and the legacy `thebingofi.vercel.app`.
- i18n per §8.2; error rendering per §7.2; daily share card per §7.3; bot labels per §7.4.
- New `node --test` coverage for the pure modules the logic team owns and that are untested today: `lib/roomPhase.ts`, `lib/plazaThreads.ts`, `lib/relativeTime.ts`, `lib/matchShare.ts`, `lib/boardSkins.ts`, `lib/skillTier.ts`, `lib/dailyShare.ts`, `i18n/*`.
- Header logo links to the landing site (`NEXT_PUBLIC_LANDING_URL`, optional; falls back to `/`).
- No visual redesign in this project; styling remains the UI team's work and their working paths become `apps/web/src/components`, `apps/web/src/app`, `packages/ui`.

## 11. Server changes (`apps/server`)

- Directory move `server/` → `apps/server/`; engine/bot/daily/quest and protocol/view types removed (now packages); imports repointed.
- Chain addresses: `env override → @thebingofi/chain getDeployment(DEFAULT_CHAIN_ID)`; filesystem reads and `DEFAULT_DEPLOYMENTS_PATH` deleted; `defaultVerifier.ts` and `index.ts` share one `resolveChainAddresses(env, deployment)`.
- `EngineError` codes surfaced through `safeHandler` (§7.2); quest data in `LocalizedText` (§7.1); daily share text removed (§7.3); bot level in views (§7.4).
- Console output English (`"Chain not configured … 'standard' mode unavailable"`).
- `tsup` production bundle (§6). `API.md` moves to `apps/server/API.md`, rewritten in English and updated for §7.

## 12. Deployment

### 12.1 Vercel — two Git-integrated projects, same repository

| Project | Root Directory | Domains | Env |
|---|---|---|---|
| `thebingofi-landing` (new) | `apps/landing` | `thebingofi.xyz`, `www.thebingofi.xyz` → apex redirect | `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` |
| `thebingofi` (existing) | `apps/web` | `app.thebingofi.xyz`; keep the `thebingofi.vercel.app` alias until Railway's `ASSET_BASE_URL` is repointed | `NEXT_PUBLIC_SERVER_URL` (+ optional chain overrides), `NEXT_PUBLIC_LANDING_URL` |

- "Include source files outside of the Root Directory" enabled on both (monorepo packages).
- Ignored Build Step: `npx turbo-ignore` on both, so a landing-only commit does not rebuild the app and vice versa.
- Install/build commands left to Vercel's Turborepo detection (`pnpm install`, `turbo run build --filter=<app>`), with `packageManager` pinning pnpm.
- Sequencing for the existing project: change Root Directory to `apps/web` immediately before merging Phase 1 (previews of the PR are validated first by a temporary duplicate project pointed at the branch). Documented in `DEPLOYMENT.md`.

### 12.2 Railway — server

- Service root stays the repository root. `railway.json`: `build.buildCommand = "pnpm --filter @thebingofi/server build"`, `deploy.startCommand = "pnpm --filter @thebingofi/server start"`.
- `.railwayignore` excludes `apps/landing`, `apps/web`, `packages/ui`, `docs`, `video`, `assets`, `engineering`, `contracts` (the server now reads `packages/chain`), keeping `apps/server`, `packages/{engine,protocol,chain,i18n,config}` and the root manifests.
- Before merging Phase 1, `pnpm install --frozen-lockfile` is verified in a scratch copy of the repository with the ignored paths removed, to confirm pnpm accepts the lockfile with absent workspace directories (this is how the current deploy already works with `web/` excluded).
- Env unchanged (`PORT`, `RPC_URL`, `*_ADDRESS`, `DATABASE_URL`, `ASSET_BASE_URL`); `ASSET_BASE_URL` is repointed to `https://app.thebingofi.xyz` in Phase 5.

### 12.3 Runbook

`DEPLOYMENT.md` at the root: environment matrix per deployable, domain map, the Root-Directory switch sequence, rollback (Vercel instant rollback; Railway redeploy previous), verification checklist (§14 Phase 5), and the manual settings CI cannot enforce (branch protection requiring CI, Vercel/Railway project settings).

## 13. CI and tooling

- `.github/workflows/ci.yml` — on pull requests and pushes to `main`: checkout with history, Node from `.node-version`, pnpm via Corepack (`packageManager`), `pnpm install --frozen-lockfile`, `turbo run lint typecheck test build format:check` (PRs: `--filter='...[origin/main]'` for affected packages; `main`: everything), landing Playwright smoke (§14), language check (`node scripts/check-language.mjs`). `concurrency` cancels superseded runs. Turbo remote cache uses `TURBO_TOKEN`/`TURBO_TEAM` secrets when present.
- `.github/workflows/contracts.yml` — `foundry-toolchain`, `forge fmt --check`, `forge test`, then `contracts/export-artifacts.sh` and `git diff --exit-code packages/chain`.
- `.github/dependabot.yml` — weekly, grouped by ecosystem (npm root/workspaces, GitHub Actions).
- Prettier applied once across the repository as a **separate commit** inside the Phase 1 PR (moves first, so Git rename detection survives), then enforced via `format:check`.
- `.editorconfig`, `.node-version` (24) at the root, `engines` in every `package.json`.
- Branch protection on `main` requiring both workflows is a manual GitHub setting listed in the runbook.

## 14. Codebase language policy

- All source comments, identifiers, commit-facing documentation, logs, and on-screen video captions are English. UI text is `en` and `ko` only.
- `scripts/check-language.mjs` scans tracked text files (`.ts .tsx .js .mjs .cjs .sol .md .mdx .css .json .yml .yaml .sh .toml .sql .txt`, plus `.env.example` and extension-less dotfiles such as `.gitignore`) for whole-word, case-insensitive matches against a stop-list of Indonesian function and content words (`scripts/lib/language.mjs`, ~195 entries: `yang, untuk, dengan, tidak, supaya, karena, sudah, belum, hanya, kalau, jadi, bisa, saat, lewat, tiap, semua, adalah, akan, harus, wajib, bukan, sendiri, pemain, papan, angka, giliran, dipakai, tanpa, dalam, sehingga, agar, tetap, jangan, lihat, pakai, tambah, ubah, hapus, …`). Exclusions: `node_modules`, `pnpm-lock.yaml`, `video/public`, `contracts/lib`, `contracts/out`, binary files, and an explicit allowlist file (`scripts/check-language.allow`) for genuine false positives. Output is `file:line: word`; non-zero exit fails CI.
- Translation glossary (used by every agent in Phase 4 for consistency): draft phase, call (a number), called numbers, mark/marked cell, daub, line, B-I-N-G-O letters, board, seat, room code, host, loadout, charge, Nullify window, turn, opponent, guest play, wallet link, entitlement, share card, streak, season.

## 15. Testing strategy

| Layer | Tool | Scope |
|---|---|---|
| `packages/engine` | `node --test` | existing engine/bot/daily/quest suites (moved), `EngineError` codes |
| `packages/protocol` | `tsc --noEmit` | type-level contract |
| `packages/chain` | `node --test` | deployment shape, ABI presence, address format |
| `packages/i18n` | `node --test` | negotiation, `isLocale`, vocabulary parity |
| `apps/server` | `node --test` | existing realtime/http/plaza/identity/db/chain suites, updated for §7; `safeHandler` code mapping |
| `apps/web` | `node --test` | `lib/*` pure modules, `i18n/*` parity and error coverage |
| `apps/landing` | `node --test` + Playwright | dictionary parity; smoke: `/en` and `/ko` render key sections, Launch App `href`, `/` negotiates via `Accept-Language`, `/play?code=X` → app URL with query, `/ko` sets `NEXT_LOCALE` |
| `contracts` | `forge test` | unchanged (52 tests, 100% coverage) |
| repo | `check-language.mjs`, `format:check`, `lint` | policy gates |

## 16. Phases (one PR each; `main` stays green and deployable)

### Phase 1 — Restructure (no behaviour change)

Moves per §4; packages `engine` (without `EngineError`), `protocol` (types moved, nothing added), `chain`, `ui` (tokens + assets + `Logo`, `SkillArt`), `i18n` (locale primitives with `LOCALES = ["id","en"]` **temporarily**, so the app keeps working until Phase 2), `config`; Turborepo; server `tsup` build; Prettier commit; CI workflows; dependency-rule lint; `video/` paths repointed; root `README`, `CLAUDE.md`, `BRIEF.md` updated for paths (still their current language — Phase 4 translates).
**Acceptance:** 264 server-side tests pass in their new homes; `turbo run lint typecheck test build format:check` green for every workspace; `apps/web` route list identical to before; manual smoke — VS Bot match to victory, Quick Match across two tabs, `/market` catalog loads, `/daily` plays; `node --watch` server boot smoke; Railway frozen-lockfile scratch check passes; preview deploys of both apps succeed from the branch.

### Phase 2 — Localization foundation and server text removal

`LOCALES = ["en","ko"]`; §7 protocol additions; `EngineError`; quest `LocalizedText`; share card to client; bot data in views; `apps/web` dictionaries `en`/`ko` (+ `errors.ts`), `id` deleted; shared vocabulary; web `lib` tests.
**Acceptance:** parity and coverage tests green; realtime/http tests updated and green; every user-visible string in the app switches with the toggle, including errors, quest titles, bot labels, share card; no `id` remains in `apps/web`.

### Phase 3 — Landing app

`apps/landing` per §8.3 and §9; Playwright smoke; landing preview deploy.
**Acceptance:** `/en`, `/ko` static; Lighthouse SEO/accessibility ≥ 95 on both; hreflang/canonical/OG verified; redirects verified with query preservation; `NEXT_PUBLIC_APP_URL` unset fails the build with a clear message.

### Phase 4 — English-only codebase

Parallel agents, one per directory group, each with the glossary: `apps/web/src`, `apps/server/src`, `packages/*`, `video/src` (+ re-render captions), root Markdown (`README`, `CLAUDE.md`, `CONCEPT.md`, `BRIEF.md`), `apps/server/API.md`, `contracts/README.md`, `apps/web/README.md`, `video/README.md`, `contracts/deployments/README.md`. `CLAUDE.md` is rewritten around the new layout. `scripts/check-language.mjs` + CI job added last and must pass.
**Acceptance:** language check passes on the whole repository; `docs/` (already English) cross-references still resolve; test counts unchanged.

### Phase 5 — Production wiring

Vercel landing project + domains; existing project Root Directory + `app.` domain; `turbo-ignore`; Railway build command and `ASSET_BASE_URL`; `remotePatterns`; `DEPLOYMENT.md`; branch protection.
**Acceptance (runbook checklist):** both domains serve the right app over HTTPS; `www` redirects; `/ko` reachable and indexable (`robots`, `sitemap`); old app paths on the apex redirect to `app.` with query; skill metadata images resolve from the new host; `turbo-ignore` skips confirmed on a docs-only commit; server health endpoint green after redeploy; native-speaker Korean review recorded.

## 17. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Node refuses to strip types under `node_modules` | Dev relies on pnpm symlink real paths (verified by boot smoke in Phase 1); production server is bundled, so no `.ts` is loaded at runtime. Fallback if the smoke fails: switch `engine`/`protocol`/`chain` to compiled `dist` — `erasableSyntaxOnly` guarantees no source change is needed. |
| Turbopack picks the wrong workspace root (extra `video/package-lock.json`) | `turbopack.root` set explicitly in both Next configs. |
| Tailwind v4 misses classes used inside `packages/ui` | `@source` directive in each app's `globals.css`; a smoke check that `Button` renders with expected classes in the built CSS. |
| Vercel Root-Directory switch leaves a broken window | Validate the branch with a temporary duplicate project first; switch and merge back-to-back; Vercel instant rollback available. |
| Railway `--frozen-lockfile` with ignored workspace dirs | Scratch-copy verification before merge; fallback is an explicit `pnpm install --filter @thebingofi/server...`. |
| pnpm `--frozen-lockfile` on Vercel after workspace changes | Lockfile regenerated and committed in Phase 1; CI runs the same command. |
| Korean copy quality | Consistent glossary and register; single-file review surface; native review is a launch gate. |
| Share links on the old domain break | Landing redirects (§9.3) cover every app path, query preserved. |
| UI team disruption from path moves | Only `main` exists today; BRIEF updated with new paths; announce before merge. |
| Protocol break in §7.3 (share card) | Client and server change ship in the same PR (Phase 2); the app is deployed after the server. |

## 18. Follow-ups (explicitly out of this design)

Reconnect grace period · chain indexer and dedicated RPC · asset origin/CDN for NFT metadata (`assets.thebingofi.xyz` or IPFS) · protocol version handshake (`PROTOCOL_VERSION` in Socket.IO `auth`) · game-app e2e suite · Korean intro video · friends/referral, clubs, spectator, events, season pass (product specs) · Plaza moderation tooling.
