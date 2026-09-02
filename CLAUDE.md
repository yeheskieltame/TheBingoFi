# TheBingoFi

Strategic multiplayer bingo — free-to-play, NON-gambling. Gameplay is 100% web2 (zero on-chain transactions during a match). Monetization comes from the platform selling Skill & Skin NFTs on GIWA: the "modern chess GameFi" model — you buy abilities, never bets. The project is a pivot away from the old Bingochain (Celo, betting); never bring wagering, pot, or stake mechanics into it.

**Non-negotiables**

- Free-to-play and non-gambling. No stake, no pot, no betting pool, ever.
- The server is authoritative; the client is never trusted.
- On-chain = ownership + catalog only. All gameplay, including skill resolution, runs off-chain on the game server.
- Rewards are XP, season points, leaderboard placement, and non-tradeable cosmetics — never money or tokens.
- UI copy is `en` + `ko` only. Code, comments, logs, and documents are English (see Conventions).

**Read `CONCEPT.md` first** before changing any design. It is the source of truth for the game concept, and code comments cite it as "CONCEPT.md §N" — keep its section numbering stable.

## Core Rules

- 5×5 board. During the draft phase players arrange the number placement on their own board. The opponent's board is hidden.
- Players call numbers IN TURNS (turn-based), not a server random. A called number is marked on every board.
- Winning: the FIRST player to complete 5 lines (horizontal/vertical/diagonal). 1 line = 5 marked numbers. 5 lines = B-I-N-G-O.
- 2–5 players per room (the room creator sets the target; Quick Match picks the count; VS Bot has 10 difficulty levels).
- Win rewards: XP, season points, leaderboard, non-tradeable cosmetics. Never money or tokens.

## Skill System

- A skill is an active action card used in-match. At most 2 skills per loadout, with limited charges (usually 1 per match).
- The 5 starter skills: Wild Daub (mark one of your own cells without its number being called), Double Call (2 numbers in one turn), Ghost Call (the number is marked only on your own board), Cell Swap (swap 2 of your own cells), Nullify (cancel an opponent's skill).
- Skill effects execute in the GAME SERVER, not on-chain. On-chain holds only ownership and the catalog.
- Modes: Casual (no skills), Standard, Ranked.

## Social & Live-Ops (REQUIRED — the heart of the GASOK Consumer/Social track)

GASOK has no GameFi track; what is judged is the social loop and reaching many users. These features are first-class, not decoration. Full detail in CONCEPT.md §7.

- **Daily Challenge** (Wordle-style): a solo daily puzzle, the call order deterministic from a date seed (every player worldwide gets the same puzzle), score = lines + speed. Daily leaderboard + share card (emoji/image grid). Streaks of 3/7/30 days.
- **Quest system**: daily/weekly/seasonal quests, data-driven — a quest is defined as data (id, type, target, window, reward), NOT hardcoded; the engine evaluates match events (match_played, match_won, skill_used, line_completed, friend_invited) against the active quests.
- **Recurring events**: weekend events (special winning patterns/modifiers), a monthly tournament (Dojang-verified final), community goals (a global milestone rewards every player).
- **Social graph**: friends, invite/referral links (both sides rewarded), private rooms by code, rematch, spectator mode, preset emotes/quick chat in-match, clubs/guilds (club quests + club leaderboard).
- **Leaderboards**: global, weekly reset, friends, club, daily challenge. Identity uses GIWA ID.
- **Free Season Pass** (cosmetics); the premium track is cosmetic-only. Rewards are ALWAYS XP/cosmetics/tickets — never money or tokens.
- Target metrics (GASOK KPIs): DAU, D1/D7/D30 retention, referral K-factor, guest → wallet conversion.

Implementation note: the engine emits gameplay events (event bus) → the quest evaluator and leaderboard stay separate from match logic; the Daily Challenge reuses the solo-mode engine with a call sequence from a seeded PRNG (seed = YYYY-MM-DD + a server salt).

## Architecture

Principle: on-chain = ownership and catalog; off-chain = all gameplay. Server authoritative, client untrusted.

```
apps/
  landing/   @thebingofi/landing  Next.js marketing site, en/ko path routing  → thebingofi.xyz
  web/       @thebingofi/web      Next.js game app, client locale toggle      → app.thebingofi.xyz
  server/    @thebingofi/server   Node 24, Socket.IO + HTTP JSON API          → Railway
packages/
  engine/    pure game rules, bot AI, daily challenge, quest engine (zero runtime deps)
  protocol/  wire types (Socket.IO events, views, HTTP responses, error codes) + the ALL_ERROR_CODES list
  chain/     GIWA chain definition, generated typed ABIs, deployment addresses
  ui/        Tailwind theme tokens, brand assets, presentational primitives
  i18n/      Locale type, negotiation, client locale store, shared vocabulary (zero runtime deps)
  config/    shared tsconfig / ESLint / Prettier presets
contracts/   Foundry project; export-artifacts.sh publishes generated ABIs into packages/chain
docs/        public Mintlify whitepaper site — never put internal documents here
engineering/ specs/ and plans/ (internal design documents live here)
scripts/     repo-level scripts (check-language.mjs)
video/       Remotion intro film (standalone npm project, outside the pnpm workspace)
```

- `contracts/` — Solidity with Foundry.
  - `SkillRegistry` — the SkillDef catalog: skillId, effectType (a bytes32 identifier such as "WILD_DAUB"), charges, cooldown, maxPerLoadout, rarity, active flag, metadataURI.
  - `SkillFactory` — `createSkill(SkillDef, maxSupply, price)`, CREATOR_ROLE (the platform) only. Adding a skill is 1 tx, with no new deploy.
  - `SkillCollection` — one ERC-1155 for every skill and skin, `tokenId = skillId`.
  - `Marketplace` — primary sale (mint on purchase) + EIP-2981 royalty (5%).
  - effectType is NOT executed on-chain — it is only an identifier mapped to logic in the game server.
- `apps/server/` — the authoritative backend: turn validation, number calls, skill execution, win detection. Realtime over Socket.IO; skill ownership is verified at matchmaking through a read-only RPC/indexer.
- `apps/web/` — the game app (Next.js + TypeScript + Tailwind). Wallet connect (wagmi + viem) is ONLY for buying/claiming NFTs and linking an account; guest play without a wallet must always work.
- `apps/landing/` — the editorial landing: Server Components own all content, locale comes from the URL (`/en`, `/ko`), no client locale store. Two client islands under `src/components/motion/` — the bar with its curtain menu, and a 500vh pinned hero whose film is scrubbed by a hand-written rAF engine (no animation library).

**Dependency rules** (ESLint enforces them; violations fail `turbo run lint`)

1. An app never imports another app; apps import only `@thebingofi/*` packages or their own `public/`.
2. No import reaches outside its own package or app directory (no relative paths across workspaces).
3. `packages/*` never import from `apps/*`.
4. `packages/engine` and `packages/i18n` have zero runtime dependencies; `packages/protocol` is types plus one runtime value, the `ALL_ERROR_CODES` list.

**Build model**: packages are just-in-time TypeScript — `exports` point at `src/*.ts`, Next compiles them via `transpilePackages`, Node strips types in dev, and the server bundles for production with `tsup`. Local dev ports: web 3000, server 3001, landing 3002.

## GIWA Chain (deploy target)

GIWA is an Ethereum L2 on the OP Stack, built by Dunamu/Upbit (a partner of the Optimism Foundation). Fully EVM-compatible, 1-second block time; standard Ethereum tooling (Foundry, viem) works directly.

### GIWA Sepolia (testnet — the current target)

- Chain ID: `91342`
- RPC: `https://sepolia-rpc.giwa.io/` (rate-limited; not for production)
- Flashblocks RPC: `https://sepolia-rpc-flashblocks.giwa.io/`
- Currency: ETH — gas is Sepolia ETH bridged from Ethereum Sepolia (use a normal Sepolia faucet, then bridge)
- Explorer: `https://sepolia-explorer.giwa.io`
- Mainnet: does NOT exist yet (still in development). Everything deploys to Sepolia for now.
- Docs: https://docs.giwa.io/
- GIWA ecosystem to integrate later: GIWA ID (on-chain username, ENS subdomain), Dojang (KYC attestation — for verified ranked play), Giwa Wallet.

Business context: the project targets GASOK (the GIWA accelerator, https://giwa.io/gasok), Consumer/Social track. Positioning: "web2 gameplay, web3 ownership".

## Conventions

- TypeScript strict in every workspace (presets in `packages/config`). Solidity ^0.8.24 with OpenZeppelin for ERC-1155/AccessControl/EIP-2981.
- Tests are mandatory: Foundry tests for every contract; `node --test` for `packages/engine`, `packages/i18n`, `packages/chain`, `apps/server`, `apps/web`, `apps/landing`; Playwright for the landing smoke suite. Game logic needs unit tests for win detection, turn order, and each skill plus its Nullify interaction.
- Game logic (bingo rules, skill resolution) is written as pure functions separated from transport/WebSocket so it stays easy to test.
- Never store a private key in the repository. Use `.env` (already in `.gitignore`) and deploy via `forge script` with environment variables.
- Language policy (spec §14): code, comments, logs, and documents are English; UI copy is `en` + `ko` only. `pnpm lang:check` (`scripts/check-language.mjs`) gates it in CI — add an entry to `scripts/check-language.allow` only for a genuine false positive, never to skip untranslated text. Korean copy policy: see the spec §8.4 (`engineering/specs/2026-08-31-monorepo-fe-split-design.md`).
- The UI team's working agreement (which paths they own, the component/props contract) lives in `BRIEF.md`.

## Verify

```bash
pnpm turbo run lint typecheck test build     # everything CI runs
pnpm format:check
pnpm lang:check
pnpm test:contracts                          # forge test
pnpm --filter @thebingofi/landing test:e2e   # Playwright smoke suite (needs a build)
```

Test totals: engine 104 · server 170 (168 + 2 skipped) · web 181 · landing 37 unit + 31 Playwright · i18n 12 · chain 5 · contracts 52 (100% coverage).

## Programme Status

The restructure/localization/landing work is described in `engineering/specs/2026-08-31-monorepo-fe-split-design.md` (§16 lists the phases), with one plan per phase in `engineering/plans/`.

- Phases 1–4 (restructure, en/ko localization, landing app, English-only codebase) — implemented on stacked branches (`phase-1/restructure` → `phase-2/i18n-en-ko` → `phase-3/landing` → `phase-4/english`), pushed, awaiting pull requests. Merge order and compare-URL pattern: `DEPLOYMENT.md` "Production cutover (Phase 5)" step 1.
- Phase 5 (production wiring, `phase-5/production-wiring`) — the runbook is written: `apps/web/vercel.json` and `apps/landing/vercel.json` (`turbo-ignore`), domain cutover, `ASSET_BASE_URL` repoint, branch protection. Ordered steps and the verification checklist: `DEPLOYMENT.md` "Production cutover (Phase 5)".
- Phases 6–7 (landing redesign) — merged into `main` on 2026-09-02 (PRs #19, #20). The live landing is the Phase 7 "OBSIDIAN" editorial design (plan `engineering/plans/2026-09-01-phase-7-obsidian-landing.md`, Adaptations 1–12); Phase 6's scroll-played board hero (plan `2026-09-01-phase-6-landing-motion.md`) was superseded the same day. The hero footage is temporary reference material — a Remotion-rendered brand asset replaces it after review.
- Phase 8 (match juice, `phase-8/match-juice`) — `apps/web`'s `/play` match made to feel like a game: a pure view-diff event layer (`src/lib/juice.ts`) drives every animation and a zero-asset Web Audio synth, all as reactions to server state. Plan `engineering/plans/2026-09-02-phase-8-match-juice.md`. PR pending.

Actions only the user can perform (never attempt them autonomously): every dashboard/DNS/CLI step in `DEPLOYMENT.md` "Production cutover (Phase 5)" — switching the Vercel project `thebingofi` Root Directory to `apps/web` immediately before merging Phase 1; creating the Vercel project `landing`; setting DNS records at the registrar; setting the `ASSET_BASE_URL` env var on Railway; configuring GitHub branch protection; authenticating `gh` so the pull requests can be opened; and the native-speaker Korean review that is a launch gate.

Not built yet (do not assume they exist): friends/referral, clubs, spectator mode, in-match emotes, weekend events and tournaments, the season pass, and the user-to-user P2P marketplace.
