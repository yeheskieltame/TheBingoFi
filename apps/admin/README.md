# @thebingofi/admin

The back office (Next.js 16, App Router, client-rendered): KPIs, the Metrics page (per-day numbers for the weekly
report, off-chain and on GIWA Sepolia, with the exclusion list for seeded and team accounts), player moderation (ban, BP adjustments, rename),
matches, the flag review queue, Plaza moderation, seasons, the audit log, admins and the game announcement. Internal
tool: English only, black and white, dense tables.

Sign-in is a wallet signature: connect an injected wallet, `POST /admin/auth/nonce`, sign the returned message
(`personal_sign`), `POST /admin/auth/login`. The token lives in `sessionStorage` (one tab) and goes out as
`Authorization: Bearer`; any 401 returns to the login screen. The wallet must be in the server's `ADMIN_WALLETS`
(owners) or added by an owner under Settings.

Roles: `viewer` reads; `admin` also moderates players, flags, Plaza and the announcement and edits the metrics
exclusion list; `owner` also manages admins and seasons. The UI hides what a role can't do (`src/lib/permissions.ts`); the server enforces it regardless.

```
src/
  app/          routes (one client page each)
  components/   presentational: props in, markup out (forms keep only their own input state)
  hooks/        react-query reads/writes, session, wallet login
  lib/          pure: API client, session storage, formatting, validation, permissions (unit tested)
```

API contract: `packages/protocol/src/admin.ts`; never redeclare its types here.

```bash
pnpm --filter @thebingofi/server dev   # :3001
pnpm --filter @thebingofi/admin dev    # :3003
pnpm --filter @thebingofi/admin test
```

Env (`.env.local`, see `.env.example`): `NEXT_PUBLIC_API_URL` (default `http://localhost:3001`; set it on the hosting
project, it is inlined at build time), optional `NEXT_PUBLIC_RPC_URL`. The server's `ALLOWED_ORIGINS` must list this
app's origin (locally `http://localhost:3003`; the server's dev default only allows `:3000`).
