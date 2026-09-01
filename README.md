<img src="assets/logo.png" alt="TheBingoFi" width="96" />

# TheBingoFi

Bingo strategis multiplayer, free-to-play, non-gambling. Gameplay 100% web2 (nol transaksi saat main); monetisasi lewat Skill & Skin NFT di GIWA (OP Stack L2). Konsep lengkap: [CONCEPT.md](CONCEPT.md).

## Arsitektur: Smart Contract ↔ BE ↔ FE

Prinsip: **on-chain = ownership & katalog; off-chain = seluruh gameplay.** Server authoritative, client tidak dipercaya. FE cuma menyentuh chain untuk beli/lihat NFT; server cuma **membaca** chain (tidak pernah menulis saat match).

```mermaid
flowchart LR
    subgraph FE["apps/web/ — Next.js (Vercel)"]
        UI["Pages + Components<br/><i>markup, dipoles tim UI</i>"]
        Hooks["hooks/ + lib/<br/><i>useRoom, api.ts, socket.ts</i>"]
        Wallet["wagmi/viem<br/><i>hanya beli/klaim NFT</i>"]
        UI --> Hooks
        UI --> Wallet
    end

    subgraph BE["apps/server/ — Node.js (Railway/VPS)"]
        RT["realtime/ Socket.IO<br/><i>room 2–5, quick match, draft,<br/>match, skill, plaza chat, redaksi board</i>"]
        HTTP["api/ HTTP JSON + CORS<br/><i>daily, leaderboard, quests, metadata NFT</i>"]
        Engine["@thebingofi/engine — engine (pure TS)<br/><i>board, garis, turn, menang, 5 skill + Nullify</i>"]
        Bot["@thebingofi/engine — bot (pure TS)<br/><i>AI 10 level, epsilon-greedy</i>"]
        Quest["@thebingofi/engine — quest + daily<br/><i>event → quest, bot ladder, seeded challenge</i>"]
        Chain["chain/ (viem, read-only)<br/><i>katalog, verifikasi loadout</i>"]
        RT --> Engine
        RT --> Bot
        RT --> Quest
        HTTP --> Quest
        RT --> Chain
    end

    subgraph SC["contracts/ — GIWA Sepolia (91342), verified"]
        Factory["SkillFactory"]
        Registry["SkillRegistry<br/><i>katalog SkillDef</i>"]
        Market["Marketplace<br/><i>primary sale</i>"]
        Collection["SkillCollection<br/><i>ERC-1155, royalti 5%</i>"]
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

Kontrak antar layer dijaga compiler, bukan dokumen:

- **FE ↔ BE**: FE import tipe dari `@thebingofi/protocol` (event Socket.IO + response HTTP) dan `@thebingofi/engine` (validasi board yang sama dengan server). Server di-compile pakai tipe yang sama → drift = build error.
- **BE/FE ↔ SC**: ABI dan address ada di `packages/chain` (`abi/*.ts`, `deployments/91342.ts`), generated dari source Foundry oleh `./contracts/export-artifacts.sh` — bukan tulis tangan.
- **Alur beli** (satu-satunya jalur token tercetak): FE `buy()` + ETH → Marketplace mint via Collection → event `Purchased`/`TransferSingle` → server refresh entitlement → skill kepakai di loadout. Detail per kontrak + sequence diagram: [contracts/README.md](contracts/README.md).

## Kontrak Live — GIWA Sepolia (chain 91342, semua verified)

| Kontrak | Address |
|---|---|
| SkillRegistry | [`0x453Ea80704A0d28c6a174c2eDACf49762813f308`](https://sepolia-explorer.giwa.io/address/0x453Ea80704A0d28c6a174c2eDACf49762813f308) |
| SkillFactory | [`0x1923eBbDd522c7FAd8BfCD8741372bff62109871`](https://sepolia-explorer.giwa.io/address/0x1923eBbDd522c7FAd8BfCD8741372bff62109871) |
| SkillCollection | [`0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077`](https://sepolia-explorer.giwa.io/address/0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077) |
| Marketplace | [`0xb3f468350c16906AA4E201CE4f7D464e0fb46D48`](https://sepolia-explorer.giwa.io/address/0xb3f468350c16906AA4E201CE4f7D464e0fb46D48) |

Marketplace v2: **dynamic pricing** on-chain (scarcity ramp + demand decay,
lihat `CONCEPT.md` §4 & `contracts/README.md`) — harga beli tiap skill
selalu di-quote lewat `Marketplace.priceOf(skillId)`, tidak statis lagi.
Katalog sudah berisi 5 skill awal (id 1–5: Wild Daub, Double Call, Ghost
Call, Cell Swap, Nullify) dengan supply & basePrice bertingkat untuk
mendemokan scarcity tier — dari 1000 unit @0.0005 ETH (Wild Daub) sampai 10
unit @0.01 ETH (Nullify, super rare). Machine-readable: `contracts/deployments/91342.json`.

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

Test totals: server 168 (plus 2 opt-in suites — chain integration and Postgres), engine 104, web 53, landing 14 unit + 23 Playwright, i18n 12, chain 5, contracts 52 (coverage 100%).

## API untuk FE

- `apps/server/API.md` — kontrak lengkap: event Socket.IO (typed, import dari `@thebingofi/protocol`) + HTTP API (daily challenge, leaderboard, quests).
- `packages/chain` — ABI (`abi/*.ts`) & address (`deployments/91342.ts`) untuk wagmi/viem, generated oleh `./contracts/export-artifacts.sh` (lihat `contracts/README.md`).

## Live

| Bagian | URL |
|---|---|
| Web (Vercel) | https://thebingofi.vercel.app |
| Docs / Whitepaper (Mintlify) | https://the-bingo-fi-a4951ed8.mintlify.site |
| Server (Railway) | https://server-production-623e.up.railway.app |

The Vercel project `thebingofi` must be configured to build from the repository
root with *Root Directory* = `apps/web` and "Include source files outside of the
Root Directory in the Build Step" enabled — required because `apps/web` imports
the `@thebingofi/*` workspace packages and resolves them through the root
`pnpm-lock.yaml`. See [DEPLOYMENT.md](DEPLOYMENT.md) for the switch sequence.

```bash
vercel --prod          # dari root repo, .vercel/ ada di root
```

Env yang harus ada di Vercel: `NEXT_PUBLIC_SERVER_URL` =
URL server Railway (bukan localhost).

## Deploy Server (Railway)

Server live: **https://server-production-623e.up.railway.app** (health: `/health`).

Konfigurasi ada di `railway.json` root (build: `pnpm --filter @thebingofi/server build`, start: `pnpm --filter @thebingofi/server start`; Node >=24.2 via `apps/server/package.json` engines). The server reads contract addresses from `@thebingofi/chain`, and `.railwayignore` excludes `contracts/` entirely; the deploy still runs from the repository root because the workspace packages the server bundles live in `packages/`. Full runbook: [DEPLOYMENT.md](DEPLOYMENT.md). Redeploy:

```bash
railway up --service server --detach   # butuh railway login + project link
```

**Persistence**: Postgres (service `Postgres` di project yang sama, `DATABASE_URL`
di-inject otomatis). Yang persist: identitas pemain, quest progress, leaderboard
harian, chat Plaza. Room/match yang sedang berjalan **sengaja tidak** dipersist
(durasi menit, terikat socket hidup). Tanpa `DATABASE_URL`, server otomatis
jalan mode in-memory — jadi test & dev lokal tidak butuh Postgres.

Catatan production yang tersisa: belum ada reconnect grace period (disconnect
saat match = match dibatalkan); RPC masih endpoint publik GIWA (rate-limited).

## Deploy Kontrak (GIWA Sepolia)

Salin `.env.example` → `.env`, isi `PRIVATE_KEY` (jangan pernah commit), lalu:

```bash
cd contracts
forge script script/Deploy.s.sol --rpc-url giwa_sepolia --broadcast \
  --verify --verifier blockscout --verifier-url https://sepolia-explorer.giwa.io/api
```
