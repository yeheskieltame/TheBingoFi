# Deployment

Three environments. Nothing reaches production without passing staging first.

| Environment | What runs it | Web / admin / landing | API + database | Contracts |
| --- | --- | --- | --- | --- |
| dev | your machine: `pnpm dev` + a local Postgres | `localhost:3000` / `:3003` / `:3002` | `localhost:3001` | committed deployment |
| staging | branch `main` (every merge) | `app-staging` / `admin-staging` / `staging` `.thebingofi.xyz` | `api-staging.thebingofi.xyz`, own Postgres | its own set on GIWA Sepolia |
| production | branch `production` | `app` / `admin` / `www` `.thebingofi.xyz` | `api.thebingofi.xyz` | committed deployment (`packages/chain`) |

Flow: feature branch → PR (CI + Vercel preview) → merge to `main` → staging updates → test it live → promote:

```sh
git fetch origin && git push origin origin/main:production   # fast-forward only: production = a tested main
deploy/deploy.sh production root@201.18.211.8                 # only if apps/server or packages changed
```

Vercel deploys `production` to the production domains by itself. Each app only rebuilds when its own code or a
package it uses changed (`npx turbo-ignore`), so promoting a web-only change leaves admin and landing alone.

| Deployable | Where | Production domain |
| --- | --- | --- |
| `apps/web` | Vercel project `thebingofi`, Root Directory `apps/web` | `app.thebingofi.xyz` |
| `apps/admin` | Vercel project `thebingofi-admin`, Root Directory `apps/admin` | `admin.thebingofi.xyz` |
| `apps/landing` | Vercel project `landing`, Root Directory `apps/landing` | `thebingofi.xyz` (`www` → apex) |
| `apps/server` + Postgres | Docker Compose on the shared VPS — see [deploy/README.md](deploy/README.md) | `api.thebingofi.xyz` |

Vercel projects: Git-integrated, Production Branch `production`, "Include source files outside of the Root
Directory" ON, Ignored Build Step `npx turbo-ignore` (in each `vercel.json`). The staging domains are assigned to
branch `main`; Preview env vars (every non-production deployment) point at staging. Previews stay behind Vercel
Authentication; the team opens them through each project's Protection Bypass link (in the Linear Home doc). Rollback: Vercel → Deployments →
Instant Rollback; the server: `deploy/deploy.sh` with the previous commit pushed to the branch, or `/opt/<dir>.prev`.

## Environment

| Variable | Where | Production | Preview (staging) |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SERVER_URL` | web (required) | `https://api.thebingofi.xyz` | `https://api-staging.thebingofi.xyz` |
| `NEXT_PUBLIC_LANDING_URL` | web | `https://thebingofi.xyz` | `https://staging.thebingofi.xyz` |
| `NEXT_PUBLIC_*_ADDRESS` | web, admin | unset (committed deployment) | staging's four contracts |
| `NEXT_PUBLIC_API_URL` | admin (required) | `https://api.thebingofi.xyz` | `https://api-staging.thebingofi.xyz` |
| `NEXT_PUBLIC_ENV_LABEL` | web, admin, landing | unset | `STAGING` (the tag pinned to the top) |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` | landing (required) | `https://app.thebingofi.xyz`, `https://thebingofi.xyz` | `https://app-staging…`, `https://staging…` |
| server env | `deploy/.env` on the VPS | `/opt/thebingofi` | `/opt/thebingofi-staging` — see `deploy/.env.example` |

## Manual items

- GitHub branch protection on `main`: require `CI / checks`, `CI / landing e2e`, `CI / server image`,
  `Contracts / forge`.
- Turborepo remote cache (optional): `TURBO_TOKEN` secret, `TURBO_TEAM` variable.
- Native-speaker review of `apps/web/src/i18n/ko.ts`, `apps/landing/src/i18n/ko.ts`,
  `packages/i18n/src/vocabulary/*.ts` before the Korean launch — not yet recorded.
