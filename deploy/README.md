# Deploy — backend on the VPS

> History only: the VPS died in December 2026 and the backend moved to Railway (BIN-85). See
> [../DEPLOYMENT.md](../DEPLOYMENT.md#server-on-railway).

The server and its Postgres run on the VPS that already runs NYXERON, behind NYXERON's shared Caddy. Frontends
stay on Vercel ([../DEPLOYMENT.md](../DEPLOYMENT.md)). Two stacks from the same `compose.yml`, never sharing a database:

| Environment | Directory | Compose project | Caddy upstream | Domain |
| --- | --- | --- | --- | --- |
| production | `/opt/thebingofi` | `thebingofi` | `thebingofi-server:3001` | `api.thebingofi.xyz` |
| staging | `/opt/thebingofi-staging` | `thebingofi-staging` | `thebingofi-staging-server:3001` | `api-staging.thebingofi.xyz` |

| Service | What | Memory cap |
| --- | --- | --- |
| `server` | `apps/server` image, on the Caddy network as `thebingofi-server:3001` | 384 MB |
| `postgres` | Postgres 17, volume `pg_data`, internal only | 256 MB |
| `backup` | daily `pg_dump -Fc` into volume `pg_backups`, 7 days kept | 64 MB |
| `offsite` | hourly `rclone copy` of those dumps to an S3-API bucket, 30 days kept there (idle until `OFFSITE_BUCKET`) | 64 MB |

Every container: read-only filesystem, all capabilities dropped, no published ports. Migrations
(`apps/server/src/db/migrations/`) run when the server starts; a failed one stops the boot.

## Deploy / update

```sh
# once per environment, on the VPS: mkdir -p <dir>/deploy && put deploy/.env there (from .env.example)
deploy/deploy.sh staging root@<vps>      # origin/main → /opt/thebingofi-staging
deploy/deploy.sh production root@<vps>   # origin/production → /opt/thebingofi
```

The script deploys the pushed branch, never your working tree, and dumps the running database first
(`/backups/predeploy-<utc time>.dump`), so a bad migration can be rolled back.

Once, in the shared Caddy: paste `Caddyfile.snippet`, then reload Caddy. On the VPS (`root@201.18.211.8`) that Caddy
is `deploy-caddy-1`, owned by the Portir project: its file is `/opt/portir/apps/portiragent/deploy/Caddyfile`
(bind-mounted, so append in place; keep the `Caddyfile.bak-<timestamp>` habit). Validate and reload with
`docker exec deploy-caddy-1 caddy validate --config /etc/caddy/Caddyfile` and `... caddy reload ...`.

## Check

```sh
cd /opt/thebingofi                                       # or /opt/thebingofi-staging (its .env names its project)
docker compose -f deploy/compose.yml ps                  # all Up, server and postgres healthy
docker compose -f deploy/compose.yml logs -f server
docker stats --no-stream | grep thebingofi
curl -s https://api.thebingofi.xyz/health                # api-staging for staging
```

## Backup / restore

```sh
c() { docker compose -f deploy/compose.yml "$@"; }
c exec backup ls -l /backups                                             # daily dumps
c exec -T backup cat /backups/thebingofi-YYYYMMDD.dump > local.dump      # copy one off the VPS
c stop server
c exec -T postgres pg_restore --clean --if-exists --no-owner -U bingo -d thebingofi < local.dump
c start server
```

Prove a dump restores (run it after any backup change, and monthly): `deploy/restore-test.sh production root@<vps>`
loads the newest dump into a throwaway Postgres and prints every table's row count. Off-site copies live under
`<OFFSITE_BUCKET>/thebingofi/`; fetch one with any S3 client, then restore it as above.

## Staging setup (one time)

1. DNS: `A api-staging.thebingofi.xyz → <VPS IP>`; append the `api-staging` block of `Caddyfile.snippet` and reload.
2. Contracts: `forge script script/Deploy.s.sol` + `SeedSkills.s.sol` with
   `COLLECTION_URI=https://api-staging.thebingofi.xyz/metadata/{id}.json`, then `git checkout contracts/deployments`
   (the script overwrites production's JSON). Put the four addresses and the treasury in staging's `deploy/.env`.
3. `/opt/thebingofi-staging/deploy/.env`: fresh `POSTGRES_PASSWORD` and `DAILY_SALT`, `COMPOSE_PROJECT_NAME` and
   `SERVER_ALIAS` set, `ALLOWED_ORIGINS=https://app-staging.thebingofi.xyz,https://admin-staging.thebingofi.xyz`,
   `ASSET_BASE_URL=https://app-staging.thebingofi.xyz/assets/skills`. Then `deploy/deploy.sh staging root@<vps>`.

## Adding a migration

New file `apps/server/src/db/migrations/NNN_name.sql` (next number, lowercase name). Plain DDL; it runs in a
transaction. Never edit a merged migration.

## First go-live (one time)

Railway is gone and its data was discarded (2026-10-04): the VPS starts with an empty database.

◆ = only the owner can do it.

1. ◆ VPS: `free -h` shows ~700 MB available.
2. ◆ DNS: `A api.thebingofi.xyz → <VPS IP>` (today it still points at Vercel).
3. `deploy/deploy.sh root@<vps>`; paste the Caddy snippet and reload Caddy.
   `curl https://api.thebingofi.xyz/health` → 200.
4. ◆ Vercel project `thebingofi`: `NEXT_PUBLIC_SERVER_URL=https://api.thebingofi.xyz`, redeploy production.
   Play one VS Bot match and one daily on `app.thebingofi.xyz`.
5. NFT metadata: contracts v2 were deployed with `COLLECTION_URI=https://api.thebingofi.xyz/metadata/{id}.json`; no `setURI` needed.
6. ◆ Delete the Railway project.
