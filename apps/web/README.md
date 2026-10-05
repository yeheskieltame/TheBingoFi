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
