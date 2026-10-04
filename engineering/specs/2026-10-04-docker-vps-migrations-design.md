# Phase 18 — Docker, VPS, versioned migrations

Sub-project 1 of the 2026-10-04 overhaul (1 infra → 2 back office → 3 visual overhaul → 4 game feel). This
one moves `apps/server` + its Postgres off Railway onto the VPS that already runs NYXERON, and replaces the
boot-time `schema.sql` with versioned migrations so the back office (sub-project 2) can change the schema.

Reference: `../NYXERON/deploy/` — same VPS, same shared Caddy, same hardening. Copy its shape; adapt only what
Node + Postgres force.

## Goals

- `apps/server` runs as a Docker container on the shared VPS, reachable at `https://api.thebingofi.xyz`
  (HTTP JSON API and Socket.IO on the same host).
- Postgres runs beside it in Compose, on a named volume, with daily dumps kept 7 days.
- Schema changes are numbered SQL files applied once each, tracked in a table.
- Production data moves from Railway Postgres to the VPS with no loss.
- Railway is fully removed from the repo and the docs.

Non-goals: moving `apps/web` / `apps/landing` off Vercel; tightening Socket.IO `cors: "*"`; a staging
environment; CI auto-deploy to the VPS. Each can come later.

## Shape

```
deploy/
  compose.yml          server + postgres + backup; joins the shared Caddy network
  Caddyfile.snippet    the api.thebingofi.xyz block to paste into the shared Caddy
  .env.example         POSTGRES_PASSWORD, chain overrides, ASSET_BASE_URL
  deploy.sh            git archive → ssh → swap dir → compose up --build (NYXERON's pattern)
  README.md            run, update, check, backup/restore, Railway cutover runbook
apps/server/
  Dockerfile           multi-stage, context = repo root
  src/db/migrations/   001_baseline.sql, 002_…
  src/db/migrate.ts    the runner (rewritten)
```

## Container

`apps/server/Dockerfile`, built from the repo root (workspace packages are inlined by tsup):

1. `build` stage — `node:24-alpine`, `corepack enable`, `pnpm install --frozen-lockfile --filter
   @thebingofi/server...`, `pnpm --filter @thebingofi/server build`, then `pnpm deploy --filter
   @thebingofi/server --prod /out` for production `node_modules` only (`pg`, `socket.io`, `viem`).
2. `runtime` stage — `node:24-alpine`, copy `/out/node_modules` + `dist/` (bundle + `migrations/`),
   `USER node`, `CMD ["node", "--enable-source-maps", "dist/index.js"]`, `HEALTHCHECK` via
   `wget -qO- http://127.0.0.1:3001/health`.

`.dockerignore` at the repo root excludes `node_modules`, `.next`, `dist`, `contracts/out`, `.env*`, media.

## Compose (`deploy/compose.yml`)

Project name `thebingofi`. NYXERON's `x-hardened` anchor (restart unless-stopped, `read_only`, `cap_drop:
[ALL]`, `no-new-privileges`, json-file logs 5m×2) on every service.

| Service | Image | Network | Memory cap | Notes |
| --- | --- | --- | --- | --- |
| `server` | built from `apps/server/Dockerfile` | `default` + external `gateway` (alias `thebingofi-server`) | 384m | `expose: 3001`, `NODE_OPTIONS=--max-old-space-size=256`, `DATABASE_URL=postgres://bingo:…@postgres:5432/thebingofi`, `depends_on: postgres (healthy)` |
| `postgres` | `postgres:17-alpine` | `default` only — never on the gateway | 256m | volume `pg_data`, `pg_isready` healthcheck, tmpfs `/var/run/postgresql`, `/tmp` |
| `backup` | `postgres:17-alpine` | `default` | 64m | shell loop: `pg_dump -Fc` daily into volume `pg_backups`, delete files older than 7 days |

No published ports. The `gateway` network is NYXERON's `deploy_default` (overridable via `GATEWAY_NETWORK`).

Shared Caddy block (`deploy/Caddyfile.snippet`):

```
api.thebingofi.xyz {
	reverse_proxy thebingofi-server:3001
}
```

Caddy proxies WebSocket upgrades as-is, so Socket.IO needs nothing extra.

## Migrations

`src/db/migrations/NNN_name.sql`, applied in filename order. The runner in `migrate.ts`:

1. `pg_advisory_lock(<constant>)` — two booting containers never migrate concurrently.
2. `CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL
   DEFAULT now())`.
3. For each file whose version is not recorded: `BEGIN`, run the file, insert the version, `COMMIT`. A failure
   rolls back that file and the process exits non-zero; the server never listens on a half-migrated schema.
4. Unlock.

Hand-rolled (~40 lines), no migration library: same reasoning `pool.ts` already gives for no ORM.

`001_baseline.sql` is today's `schema.sql` verbatim. Every statement in it is `IF NOT EXISTS`, so it applies
as a no-op to the restored production database and to a fresh one alike, and gets recorded as version `001`.
From `002` on, files are plain DDL (no `IF NOT EXISTS` needed) and are never edited once merged.

`tsup.config.ts`'s `onSuccess` copies `src/db/migrations/` to `dist/migrations/` (replacing the
`schema.sql` copy). `schema.sql` is deleted.

`pool.ts` SSL rule: no TLS for `localhost`, `127.0.0.1`, or a dotless hostname (a Compose service name such as
`postgres`); TLS (`rejectUnauthorized: false`) otherwise. The `.railway.internal` branch is removed.

## Railway → VPS cutover (runbook in `deploy/README.md`)

Human-only steps are marked ◆.

1. ◆ On the VPS: `free -h` — confirm ~700 MB free for the three caps above.
2. ◆ DNS: `A api.thebingofi.xyz → <VPS IP>`.
3. `deploy/deploy.sh <host>` with `deploy/.env` in place; paste the Caddy snippet, reload Caddy.
   `curl https://api.thebingofi.xyz/health` → 200 against the empty database.
4. Write freeze ◆: Railway → service `server` → scale to 0 (match/plaza writes stop).
5. `pg_dump -Fc "$RAILWAY_PUBLIC_DATABASE_URL" > railway.dump`, then
   `docker compose exec -T postgres pg_restore --clean --if-exists --no-owner -d thebingofi < railway.dump`.
6. `docker compose restart server` — the runner records `001` as a no-op over the restored data. Compare row
   counts of `players`, `progression`, `quest_progress`, `daily_scores`, `plaza_messages` against Railway.
7. ◆ Vercel project `thebingofi`: `NEXT_PUBLIC_SERVER_URL=https://api.thebingofi.xyz`, redeploy production.
   Play one VS Bot match and one daily on `app.thebingofi.xyz`.
8. ◆ After a week with no rollback: delete the Railway project (keep `railway.dump` off-repo).

Rollback before step 8: Vercel env back to the Railway URL, scale Railway back to 1. Writes made on the VPS in
between are lost, so keep the window short.

Merging this phase removes `railway.json`; merge it only after step 7, so Railway's last deploy stays the old
code.

## Repo changes beyond the above

- `.github/workflows/ci.yml`: `NEXT_PUBLIC_SERVER_URL=https://api.thebingofi.xyz`; one job runs
  `docker build -f apps/server/Dockerfile .` so the image cannot rot.
- `DEPLOYMENT.md`, `apps/server/README.md`, `CLAUDE.md` (Architecture: `→ Railway` → `→ VPS (Docker)`, History
  line for Phase 18, the user-only actions list) updated; every Railway mention removed.

## Testing

- Unit (`node --test`, no Postgres): the runner's pending-file selection — sorted by filename, skips recorded
  versions, rejects a filename that isn't `NNN_name.sql`.
- Opt-in real Postgres (`db.test.ts`, `RUN_DB_TESTS=1`): fresh DB → all applied and recorded; second run applies
  nothing; a DB created by the old `schema.sql` → `001` recorded without error; a failing migration leaves no
  version row and no partial table.
- Local smoke: `docker compose -f deploy/compose.yml up --build` (with a throwaway external network) →
  `/health` 200, a `players` row appears after a guest `identity:hello`, `backup` writes a dump.
- Existing totals stay green: server 224 (222 + 2 skipped).
