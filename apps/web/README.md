# @thebingofi/web

The game app (Next.js 16, App Router) → `app.thebingofi.xyz`. Guest play needs no wallet; a wallet is only for
`standard` mode loadouts and `/market`.

```
src/
  app/          routes
  components/   presentational: props in, markup out
  hooks/        state machines, socket, fetch, wagmi wrappers
  lib/          pure logic: socket/HTTP clients, storage, chain config
  i18n/         UI copy: en.ts + ko.ts (never hardcode strings in JSX)
```

Wire types come from `@thebingofi/protocol`; never redeclare them here. Server contract: `apps/server/API.md`.

```bash
pnpm --filter @thebingofi/server dev   # :3001
pnpm --filter @thebingofi/web dev      # :3000
```

Env (`.env.local`, see `.env.example`): `NEXT_PUBLIC_SERVER_URL` (default `http://localhost:3001`). Chain
addresses default to the deployment committed in `@thebingofi/chain`.

## Social templates

`pnpm social` (Node 24) renders the brand templates in `scripts/social/out/`: a 1080×1080 skill spotlight for each skill in en and ko (name and effect line taken from the Learn page's dictionaries), plus example 1600×900 and 1080×1350 screenshot frames. A new frame is one command: `pnpm social frame --kind desktop|phone --title "…" --shot path/to/screenshot.png`. First run: `pnpm exec playwright install chromium`.
