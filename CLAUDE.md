# TheBingoFi

Strategic multiplayer bingo, free-to-play and NON-gambling. Gameplay is 100% web2; the platform sells Skill & Skin
NFTs on GIWA (you buy abilities, never bets). Game design lives in the public
whitepaper `docs/*.mdx`.

## Non-negotiables

- No stake, pot, betting pool, or wagering — ever. Rewards are XP, season points, leaderboard, non-tradeable
  cosmetics; never money or tokens.
- Server authoritative, client untrusted. On-chain = ownership + catalog only; skill effects run on the game server.
- Guest play without a wallet must always work. Wallet (wagmi + viem) is only for buying/claiming NFTs and linking.
- UI copy is `en` + `ko` only; code, comments, logs, docs are English (`pnpm lang:check` gates it).
- Never commit a private key; `.env` is gitignored.

## Game

5×5 board, players arrange their own numbers in the draft phase (opponent's board hidden), call numbers in turns;
a called number is marked on every board. First to 5 lines wins. 2–5 players; VS Bot has 10 levels. Modes: Casual
(no skills), Standard, Ranked. Max 2 skills per loadout, usually 1 charge. Starter skills: Wild Daub, Double Call,
Ghost Call, Cell Swap, Nullify.

Social loop (the GASOK Consumer/Social track judges this): Daily Challenge (seeded by date + server salt), data-driven
quests evaluated from engine events, leaderboards, Clubhouse (auto activity feed + stamps, Plaza posts, clubs with a
weekly goal and Club Battle), Daily challenge links, referrals. Not built yet: friends, spectator, emotes, weekend
events/tournaments, season pass, P2P marketplace.

## Layout

```
apps/landing  Next.js marketing site, en/ko by URL     → thebingofi.xyz (Vercel)
apps/web      Next.js game app                          → app.thebingofi.xyz (Vercel)
apps/server   Node 24, Socket.IO + HTTP JSON, Postgres  → api.thebingofi.xyz (Railway)
packages/     engine (pure rules, zero deps) · protocol (wire types) · chain (GIWA ABIs/addresses)
              · ui (tokens, assets) · i18n (zero deps) · config (tsconfig/eslint/prettier)
contracts/    Foundry: SkillRegistry, SkillFactory, SkillCollection (ERC-1155), Marketplace (EIP-2981 5%)
docs/         public Mintlify whitepaper — nothing internal goes here
```

Environments (DEPLOYMENT.md): production is branch `production`, fast-forwarded to a tested `main`. The server runs
on Railway (project `thebingofi`: `Postgres` + `server`, Hobby $5/month budget, no staging); deploy it with
`railway up --service server` from a clean checkout of `production`, never from a working tree. `deploy/` is the dead
VPS setup, kept as history.

Dependency rules (ESLint-enforced): apps never import other apps; no relative imports across workspaces;
packages never import apps; `engine` and `i18n` have zero runtime deps.

Packages ship TypeScript source (`exports` → `src/*.ts`); Next transpiles them, the server bundles with `tsup`.
Next.js 16 in both apps — check `node_modules/next/dist/docs` before Next-specific code.

## GIWA Sepolia

OP Stack L2. Chain ID `91342`, RPC `https://sepolia-rpc.giwa.io/`, explorer `https://sepolia-explorer.giwa.io`.
No mainnet yet. Deploy contracts with `forge script` and env vars.

## Conventions

- TypeScript strict. Game logic is pure functions, separate from transport, with unit tests (`node --test`;
  Foundry tests for contracts).
- Korean copy: brand/skill names stay Latin; established gaming loanwords where natural; polite formal register.

## Verify

```bash
pnpm turbo run lint typecheck test build
pnpm format:check && pnpm lang:check
pnpm test:contracts
```
