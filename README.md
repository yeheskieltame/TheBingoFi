<img src="assets/logo.png" alt="TheBingoFi" width="96" />

# TheBingoFi

Bingo strategis multiplayer, free-to-play, non-gambling. Gameplay 100% web2 (nol transaksi saat main); monetisasi lewat Skill & Skin NFT di GIWA (OP Stack L2). Konsep lengkap: [CONCEPT.md](CONCEPT.md).

## Arsitektur: Smart Contract ↔ BE ↔ FE

Prinsip: **on-chain = ownership & katalog; off-chain = seluruh gameplay.** Server authoritative, client tidak dipercaya. FE cuma menyentuh chain untuk beli/lihat NFT; server cuma **membaca** chain (tidak pernah menulis saat match).

```mermaid
flowchart LR
    subgraph FE["web/ — Next.js (Vercel)"]
        UI["Pages + Components<br/><i>markup, dipoles tim UI</i>"]
        Hooks["hooks/ + lib/<br/><i>useRoom, api.ts, socket.ts</i>"]
        Wallet["wagmi/viem<br/><i>hanya beli/klaim NFT</i>"]
        UI --> Hooks
        UI --> Wallet
    end

    subgraph BE["server/ — Node.js (Railway/VPS)"]
        RT["realtime/ Socket.IO<br/><i>room 2–5, quick match, draft,<br/>match, skill, plaza chat, redaksi board</i>"]
        HTTP["api/ HTTP JSON + CORS<br/><i>daily, leaderboard, quests, metadata NFT</i>"]
        Engine["engine/ (pure TS)<br/><i>board, garis, turn, menang, 5 skill + Nullify</i>"]
        Bot["bot/ (pure TS)<br/><i>AI 10 level, epsilon-greedy</i>"]
        Quest["quest/ + daily/<br/><i>event → quest, bot ladder, seeded challenge</i>"]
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

- **FE ↔ BE**: FE import tipe dari `@thebingofi/server/protocol` (event Socket.IO + response HTTP) dan `@thebingofi/server/engine` (validasi board yang sama dengan server). Server di-compile pakai tipe yang sama → drift = build error.
- **BE/FE ↔ SC**: ABI di `contracts/abi/*.json`, address di `contracts/deployments/91342.json` — dua-duanya generated dari source, bukan tulis tangan.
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

## Struktur

```
contracts/   Solidity (Foundry) — Registry, Factory, Collection (ERC-1155), Marketplace
server/      Backend (Node.js + TS) — engine pure (+ 5 skill), bot AI 10 level, realtime Socket.IO (room/quick match/plaza), HTTP API, chain reader
web/         Web client (Next.js + TS + Tailwind) — kerangka fungsional, styling oleh tim UI
docs/        Whitepaper (Mintlify) — problem/solution, mekanisme, model bisnis
video/       Film perkenalan 63 detik (Remotion) — aset & alamat kontrak diambil dari web/ dan contracts/
```

`contracts`, `server`, dan `web` ada di pnpm workspace. `video/` sengaja berdiri
sendiri dengan `node_modules/` sendiri (lihat `video/README.md`) supaya deploy
Railway tidak ikut memasang toolchain render.

## Setup & Jalanin

```bash
pnpm install                                  # server + web (pnpm workspaces)
pnpm --filter @thebingofi/server dev          # realtime + HTTP API di :3001
pnpm --filter @thebingofi/web dev             # Next.js di :3000
```

## Test

```bash
pnpm test:contracts   # forge test (52 test, coverage 100%)
pnpm test:server      # node --test (230 test: engine, skill, bot, daily, quest, realtime, plaza, identity, db, http, chain)
```

## API untuk FE

- `server/API.md` — kontrak lengkap: event Socket.IO (typed, import dari `@thebingofi/server/protocol`) + HTTP API (daily challenge, leaderboard, quests).
- `contracts/abi/*.json` + `contracts/deployments/91342.json` — ABI & address untuk wagmi/viem (lihat `contracts/README.md`).

## Live

| Bagian | URL |
|---|---|
| Web (Vercel) | https://thebingofi.vercel.app |
| Docs / Whitepaper (Mintlify) | https://the-bingo-fi-a4951ed8.mintlify.site |
| Server (Railway) | https://server-production-623e.up.railway.app |

Web di-deploy dari **root repo** dengan project setting *Root Directory* = `web`
— wajib, karena `web/` mengimpor workspace `@thebingofi/server` dan file
`contracts/abi/*.json` + `contracts/deployments/91342.json` di luar foldernya.
Deploy dari dalam `web/` saja akan gagal (`npm error Unsupported URL Type
"workspace:"`, karena `pnpm-lock.yaml` root tidak ikut ter-upload).

```bash
vercel --prod          # dari root repo, .vercel/ ada di root
```

Env yang harus ada di Vercel: `NEXT_PUBLIC_SERVER_URL` =
URL server Railway (bukan localhost).

## Deploy Server (Railway)

Server live: **https://server-production-623e.up.railway.app** (health: `/health`).

Konfigurasi ada di `railway.json` root (start: `pnpm --filter @thebingofi/server start`; Node ≥22.18 via `server/package.json` engines — versi minimum yang punya TS type-stripping native secara default). Deploy dilakukan dari **root repo** supaya `contracts/deployments/91342.json` ikut terangkut — chain reader server resolve address dari file itu tanpa env tambahan. Redeploy:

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
