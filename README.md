<img src="assets/logo.png" alt="TheBingoFi" width="96" />

# TheBingoFi

Strategic multiplayer bingo, free-to-play, non-gambling. Gameplay is 100% web2 (zero transactions while playing); monetization runs through Skill & Skin NFTs on GIWA (OP Stack L2). Full concept: [CONCEPT.md](CONCEPT.md).

## Architecture: Smart Contract ↔ BE ↔ FE

Principle: **on-chain = ownership & catalog; off-chain = all gameplay.** The server is authoritative, the client is never trusted. The FE touches the chain only to buy/view NFTs; the server only **reads** the chain (it never writes during a match).

```mermaid
flowchart LR
    subgraph FE["apps/web/ — Next.js (Vercel)"]
        UI["Pages + Components<br/><i>markup, polished by the UI team</i>"]
        Hooks["hooks/ + lib/<br/><i>useRoom, api.ts, socket.ts</i>"]
        Wallet["wagmi/viem<br/><i>NFT purchase/claim only</i>"]
        UI --> Hooks
        UI --> Wallet
    end

    subgraph BE["apps/server/ — Node.js (Railway/VPS)"]
        RT["realtime/ Socket.IO<br/><i>rooms of 2–5, Quick Match, draft,<br/>match, skills, Plaza chat, board redaction</i>"]
        HTTP["api/ HTTP JSON + CORS<br/><i>daily, leaderboard, quests, NFT metadata</i>"]
        Engine["@thebingofi/engine — engine (pure TS)<br/><i>board, lines, turns, win detection, 5 skills + Nullify</i>"]
        Bot["@thebingofi/engine — bot (pure TS)<br/><i>10-level AI, epsilon-greedy</i>"]
        Quest["@thebingofi/engine — quest + daily<br/><i>event → quest, bot ladder, seeded challenge</i>"]
        Chain["chain/ (viem, read-only)<br/><i>catalog, loadout verification</i>"]
        RT --> Engine
        RT --> Bot
        RT --> Quest
        HTTP --> Quest
        RT --> Chain
    end

    subgraph SC["contracts/ — GIWA Sepolia (91342), verified"]
        Factory["SkillFactory"]
        Registry["SkillRegistry<br/><i>SkillDef catalog</i>"]
        Market["Marketplace<br/><i>primary sale</i>"]
        Collection["SkillCollection<br/><i>ERC-1155, 5% royalty</i>"]
        Factory --> Registry
        Factory --> Market
        Market --> Collection
    end

    Hooks == "Socket.IO (typed protocol)<br/>+ HTTP JSON" ==> RT
    Hooks ==> HTTP
    Wallet -- "tx: Marketplace.buy()<br/>read: priceOf, sales, balanceOf, uri" --> Market
    Wallet -.-> Collection
    Chain -. "read-only RPC:<br/>getSkill, balanceOfBatch" .-> Registry
    Chain -.-> Collection

    style SC fill:#1a1a2e,stroke:#e94560,color:#eee
    style BE fill:#16213e,stroke:#0f3460,color:#eee
    style FE fill:#0f3460,stroke:#533483,color:#eee
```

The contracts between the layers are held by the compiler, not by documents:

- **FE ↔ BE**: the FE imports types from `@thebingofi/protocol` (Socket.IO events + HTTP responses) and `@thebingofi/engine` (the same board validation the server runs). The server compiles against those same types → drift is a build error.
- **BE/FE ↔ SC**: ABIs and addresses live in `packages/chain` (`abi/*.ts`, `deployments/91342.ts`), generated from the Foundry sources by `./contracts/export-artifacts.sh` — never hand-written.
- **Purchase flow** (the only path that mints a token): FE `buy()` + ETH → Marketplace mints through Collection → `Purchased`/`TransferSingle` event → the server refreshes entitlements → the skill is usable in a loadout. Per-contract detail + sequence diagram: [contracts/README.md](contracts/README.md).

## Live Contracts — GIWA Sepolia (chain 91342, all verified)

| Contract | Address |
|---|---|
| SkillRegistry | [`0x453Ea80704A0d28c6a174c2eDACf49762813f308`](https://sepolia-explorer.giwa.io/address/0x453Ea80704A0d28c6a174c2eDACf49762813f308) |
| SkillFactory | [`0x1923eBbDd522c7FAd8BfCD8741372bff62109871`](https://sepolia-explorer.giwa.io/address/0x1923eBbDd522c7FAd8BfCD8741372bff62109871) |
| SkillCollection | [`0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077`](https://sepolia-explorer.giwa.io/address/0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077) |
| Marketplace | [`0xb3f468350c16906AA4E201CE4f7D464e0fb46D48`](https://sepolia-explorer.giwa.io/address/0xb3f468350c16906AA4E201CE4f7D464e0fb46D48) |

Marketplace v2: on-chain **dynamic pricing** (scarcity ramp + demand decay,
see `CONCEPT.md` §4 and `contracts/README.md`) — the purchase price of every
skill is always quoted through `Marketplace.priceOf(skillId)`; it is no longer
static. The catalog already holds the 5 starter skills (ids 1–5: Wild Daub,
Double Call, Ghost Call, Cell Swap, Nullify) with tiered supply and basePrice
to demonstrate the scarcity tiers — from 1000 units @0.0005 ETH (Wild Daub) to
10 units @0.01 ETH (Nullify, super rare). Machine-readable: `contracts/deployments/91342.json`.

## Repository layout

```
apps/
  landing/     Marketing site (Next.js) — thebingofi.xyz
  web/         Game app (Next.js) — app.thebingofi.xyz
  server/      Authoritative game server (Node 24, Socket.IO, HTTP JSON API) — Railway
packages/
  engine/      Pure game rules, bot AI, daily challenge, quest engine
  protocol/    Wire types shared by server and clients
  chain/       GIWA chain definition, generated typed ABIs, deployment addresses
  ui/          Tailwind theme tokens, brand assets, presentational primitives
  i18n/        Locale primitives
  config/      Shared tsconfig / ESLint / Prettier presets
contracts/     Solidity (Foundry) — SkillRegistry, SkillFactory, SkillCollection, Marketplace
docs/          Whitepaper (Mintlify)
engineering/   Design specs and implementation plans
video/         Intro film (Remotion; standalone npm project)
```

Apps depend only on `@thebingofi/*` packages — never on each other. Packages export TypeScript source; Next compiles them, the server bundles them with `tsup`. `video/` deliberately stays outside the workspace with its own `node_modules/` (see `video/README.md`) so the Railway deploy never installs the render toolchain.

## Develop

```bash
pnpm install
pnpm dev                                  # web :3000 + server :3001 + landing :3002 via Turborepo
pnpm --filter @thebingofi/server dev      # or individually
pnpm --filter @thebingofi/web dev
pnpm --filter @thebingofi/landing dev
```

## Verify

```bash
pnpm turbo run lint typecheck test build   # everything CI runs
pnpm format:check
pnpm lang:check                            # fails on Indonesian text outside the allowlist (spec §14)
pnpm test:contracts                        # forge test
./contracts/export-artifacts.sh            # regenerate packages/chain after a contract change
pnpm --filter @thebingofi/landing test:e2e # Playwright smoke suite (separate CI job, needs a build)
```

Test totals: engine 104, server 170 (168 + 2 opt-in skipped — chain integration and Postgres), web 53, landing 14 unit + 23 Playwright, i18n 12, chain 5, contracts 52 (coverage 100%).

## API for the FE

- `apps/server/API.md` — the full contract: Socket.IO events (typed, imported from `@thebingofi/protocol`) + HTTP API (daily challenge, leaderboard, quests).
- `packages/chain` — ABIs (`abi/*.ts`) and addresses (`deployments/91342.ts`) for wagmi/viem, generated by `./contracts/export-artifacts.sh` (see `contracts/README.md`).

## Live

| Surface | URL |
|---|---|
| Landing (Vercel) | https://thebingofi.xyz (project `thebingofi-landing`; live after the Phase 5 cutover) |
| Game app (Vercel) | https://app.thebingofi.xyz (project `thebingofi`; currently also reachable at https://thebingofi.vercel.app) |
| Docs / Whitepaper (Mintlify) | https://the-bingo-fi-a4951ed8.mintlify.site |
| Server (Railway) | https://server-production-623e.up.railway.app |

Both Vercel projects are Git-integrated (deploys on push to `main`, no local `vercel --prod` step). The
Vercel project `thebingofi` must be configured to build from the repository root with *Root Directory* =
`apps/web` and "Include source files outside of the Root Directory in the Build Step" enabled — required
because `apps/web` imports the `@thebingofi/*` workspace packages and resolves them through the root
`pnpm-lock.yaml`. Project `thebingofi-landing` needs the same Root Directory setting for `apps/landing`.
See [DEPLOYMENT.md](DEPLOYMENT.md) for the switch sequence and the full production cutover runbook.

Full environment variable matrix for both Vercel projects and Railway: see
[DEPLOYMENT.md](DEPLOYMENT.md#environment).

## Deploy the Server (Railway)

Server live: **https://server-production-623e.up.railway.app** (health: `/health`).

The configuration lives in the root `railway.json` (build: `pnpm --filter @thebingofi/server build`, start: `pnpm --filter @thebingofi/server start`; Node >=24.2 via the `apps/server/package.json` engines field). The server reads contract addresses from `@thebingofi/chain`, and `.railwayignore` excludes `contracts/` entirely; the deploy still runs from the repository root because the workspace packages the server bundles live in `packages/`. Full runbook: [DEPLOYMENT.md](DEPLOYMENT.md). Redeploy:

```bash
railway up --service server --detach   # needs railway login + a linked project
```

**Persistence**: Postgres (service `Postgres` in the same project, `DATABASE_URL`
injected automatically). What persists: player identity, quest progress, the
daily leaderboard, Plaza chat. Rooms/matches in progress are **deliberately not**
persisted (they last minutes and are tied to a live socket). Without
`DATABASE_URL` the server runs in in-memory mode automatically — so tests and
local development need no Postgres.

Remaining production caveats: there is no reconnect grace period yet (a
disconnect during a match cancels the match); the RPC is still GIWA's public
endpoint (rate-limited).

## Deploy the Contracts (GIWA Sepolia)

Copy `.env.example` → `.env`, fill in `PRIVATE_KEY` (never commit it), then:

```bash
cd contracts
forge script script/Deploy.s.sol --rpc-url giwa_sepolia --broadcast \
  --verify --verifier blockscout --verifier-url https://sepolia-explorer.giwa.io/api
```
