# Deployment

Two live environments since the VPS died (BIN-85, December 2026): dev and production. The backend runs on Railway;
staging's API and database died with the VPS and are not rebuilt (budget), so Vercel previews have no API until it is.

| Environment | What runs it | Web / admin / landing | API + database | Contracts |
| --- | --- | --- | --- | --- |
| dev | your machine: `pnpm dev` + a local Postgres | `localhost:3000` / `:3003` / `:3002` | `localhost:3001` | committed deployment |
| staging | branch `main` (every merge) | `app-staging` / `admin-staging` / `staging` `.thebingofi.xyz` | none (was `api-staging` on the VPS) | its own set on GIWA Sepolia |
| production | branch `production` | `app` / `admin` / `www` `.thebingofi.xyz` | `api.thebingofi.xyz` on Railway | committed deployment (`packages/chain`) |

Flow: feature branch → PR (CI + Vercel preview) → merge to `main` → test it → promote:

```sh
git fetch origin && git push origin origin/main:production   # fast-forward only: production = a tested main
# only if apps/server or packages changed: deploy the server from a clean checkout of production
git worktree add /tmp/tbf-prod origin/production && cd /tmp/tbf-prod
railway link -p thebingofi && railway up --service server --ci -m "production $(git rev-parse --short HEAD)"
cd - && git worktree remove /tmp/tbf-prod
```

Vercel deploys `production` to the production domains by itself. Each app only rebuilds when its own code or a
package it uses changed (`npx turbo-ignore`), so promoting a web-only change leaves admin and landing alone.

| Deployable | Where | Production domain |
| --- | --- | --- |
| `apps/web` | Vercel project `thebingofi`, Root Directory `apps/web` | `app.thebingofi.xyz` |
| `apps/admin` | Vercel project `thebingofi-admin`, Root Directory `apps/admin` | `admin.thebingofi.xyz` |
| `apps/landing` | Vercel project `landing`, Root Directory `apps/landing` | `thebingofi.xyz` (`www` → apex) |
| `apps/server` + Postgres | Railway project `thebingofi` (see [Server on Railway](#server-on-railway)) | `api.thebingofi.xyz` |

Vercel projects: Git-integrated, Production Branch `production`, "Include source files outside of the Root
Directory" ON, Ignored Build Step `npx turbo-ignore` (in each `vercel.json`). The staging domains are assigned to
branch `main`; Preview env vars (every non-production deployment) point at staging. Previews stay behind Vercel
Authentication; the team opens them through each project's Protection Bypass link (in the Linear Home doc). Rollback: Vercel → Deployments →
Instant Rollback; the server: Railway → server → Deployments → Redeploy an earlier one (or `railway up` an older commit).

## Environment

| Variable | Where | Production | Preview (staging) |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SERVER_URL` | web (required) | `https://api.thebingofi.xyz` | `https://api-staging.thebingofi.xyz` |
| `NEXT_PUBLIC_LANDING_URL` | web | `https://thebingofi.xyz` | `https://staging.thebingofi.xyz` |
| `NEXT_PUBLIC_*_ADDRESS` | web, admin | unset (committed deployment) | staging's four contracts |
| `NEXT_PUBLIC_API_URL` | admin (required) | `https://api.thebingofi.xyz` | `https://api-staging.thebingofi.xyz` |
| `NEXT_PUBLIC_ENV_LABEL` | web, admin, landing | unset | `STAGING` (the tag pinned to the top) |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` | landing (required) | `https://app.thebingofi.xyz`, `https://thebingofi.xyz` | `https://app-staging…`, `https://staging…` |
| server env | Railway service `server` → Variables | see [Server on Railway](#server-on-railway) | none |

## Server on Railway

Hobby plan, $5/month including $5 of usage: keep it to exactly two services, `Postgres` and `server`, one replica,
no staging and no sidecars. `deploy/` (Compose, Caddy, `deploy.sh`) is the old VPS setup, kept as history only.

- `server` builds `apps/server/Dockerfile` from the repo root (service variable `RAILWAY_DOCKERFILE_PATH`) and runs
  migrations on boot. Variables: `DATABASE_URL=${{Postgres.DATABASE_URL}}` (private network), `DAILY_SALT`,
  `ALLOWED_ORIGINS`, `ADMIN_WALLETS`, `ASSET_BASE_URL`, `PORT=3001`, `NODE_OPTIONS=--max-old-space-size=160`,
  `PG_POOL_MAX=5`. Meanings and the optional ones (`FAUCET_*`, chain overrides) are in `deploy/.env.example`.
- `Postgres` is Railway's template (Postgres 18) shrunk with `ALTER SYSTEM`: `shared_buffers=32MB`,
  `max_connections=20`, `max_worker_processes=2`, no parallel workers. A TCP proxy exists only for the backup job.
- Backups: Hobby has no volume backups, so `.github/workflows/db-backup.yml` dumps nightly through the TCP proxy,
  encrypts with `gpg --symmetric` and keeps 7 days of artifacts (the repo is public; never upload a plain dump).
  Secrets: `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE` (also in the owner's password manager). Restore:
  `gpg -d thebingofi-<date>.dump.gpg | pg_restore --no-owner --clean --if-exists -d "$DATABASE_URL"`.
  GitHub pauses scheduled workflows after 60 days without repo activity; re-enable it under Actions if so.

## Manual items

- GitHub branch protection on `main`: require `CI / checks`, `CI / landing e2e`, `CI / server image`,
  `Contracts / forge`.
- Turborepo remote cache (optional): `TURBO_TOKEN` secret, `TURBO_TEAM` variable.
- Native-speaker review of `apps/web/src/i18n/ko.ts`, `apps/landing/src/i18n/ko.ts`,
  `packages/i18n/src/vocabulary/*.ts` before the Korean launch — not yet recorded.
