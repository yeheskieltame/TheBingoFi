# @thebingofi/server

Authoritative game server: Socket.IO rooms, matchmaking, turn validation, skill execution, Plaza chat, and the HTTP JSON API (daily challenge, quests, leaderboard, NFT metadata). Game rules come from `@thebingofi/engine`; wire types from `@thebingofi/protocol`; chain addresses/ABIs from `@thebingofi/chain`.

```bash
pnpm --filter @thebingofi/server dev     # node --watch src/index.ts on :3001
pnpm --filter @thebingofi/server test    # node --test (opt-in: test:chain, test:db)
pnpm --filter @thebingofi/server build   # tsup → dist/index.js (workspace packages inlined)
pnpm --filter @thebingofi/server start   # node dist/index.js
```

API contract: `API.md`. Environment: `PORT`, `RPC_URL`, `REGISTRY_ADDRESS`, `COLLECTION_ADDRESS`, `MARKETPLACE_ADDRESS`, `DATABASE_URL`, `ASSET_BASE_URL` — all optional; without them the server runs in-memory against the committed GIWA Sepolia deployment. `DAILY_SALT` (secret behind the Daily Challenge call order) is required when `NODE_ENV=production` — the server refuses to boot without it; dev falls back to a fixed salt with a warning. `ALLOWED_ORIGINS` (comma-separated browser origins) defaults to `http://localhost:3000` in dev and is required in production. Image: `Dockerfile` (build from the repo root). Deploy: `deploy/README.md`. Migrations: `src/db/migrations/NNN_name.sql`.
