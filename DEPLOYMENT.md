# Deployment

| Deployable | Where | Domain |
| --- | --- | --- |
| `apps/web` | Vercel project `thebingofi`, Root Directory `apps/web` | `app.thebingofi.xyz` |
| `apps/landing` | Vercel project `landing`, Root Directory `apps/landing` | `thebingofi.xyz` (`www` → apex) |
| `apps/server` + Postgres | Docker Compose on the shared VPS — see [deploy/README.md](deploy/README.md) | `api.thebingofi.xyz` |

Both Vercel projects: Git-integrated, "Include source files outside of the Root Directory" ON, Ignored Build Step
`npx turbo-ignore` (in each `vercel.json`). Rollback: Vercel → Deployments → Instant Rollback.

## Environment

| Variable | Where | Value |
| --- | --- | --- |
| `NEXT_PUBLIC_SERVER_URL` | web (required) | `https://api.thebingofi.xyz` |
| `NEXT_PUBLIC_LANDING_URL` | web | `https://thebingofi.xyz` |
| `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_*_ADDRESS` | web | optional; defaults from `@thebingofi/chain` |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` | landing (required) | `https://app.thebingofi.xyz`, `https://thebingofi.xyz` |
| server env | `deploy/.env` on the VPS | see `deploy/.env.example` |

## Manual items

- GitHub branch protection on `main`: require `CI / checks`, `CI / landing e2e`, `CI / server image`,
  `Contracts / forge`.
- Turborepo remote cache (optional): `TURBO_TOKEN` secret, `TURBO_TEAM` variable.
- Native-speaker review of `apps/web/src/i18n/ko.ts`, `apps/landing/src/i18n/ko.ts`,
  `packages/i18n/src/vocabulary/*.ts` before the Korean launch — not yet recorded.
