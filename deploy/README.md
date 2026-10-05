# Deploy — backend on the VPS

The server and its Postgres run on the VPS that already runs NYXERON, behind NYXERON's shared Caddy. Frontends
stay on Vercel ([../DEPLOYMENT.md](../DEPLOYMENT.md)).

| Service | What | Memory cap |
| --- | --- | --- |
| `server` | `apps/server` image, on the Caddy network as `thebingofi-server:3001` | 384 MB |
| `postgres` | Postgres 17, volume `pg_data`, internal only | 256 MB |
| `backup` | daily `pg_dump -Fc` into volume `pg_backups`, 7 days kept | 64 MB |

Every container: read-only filesystem, all capabilities dropped, no published ports. Migrations
(`apps/server/src/db/migrations/`) run when the server starts; a failed one stops the boot.

## Deploy / update

```sh
# once, on the VPS: mkdir -p /opt/thebingofi/deploy && put deploy/.env there (from .env.example)
deploy/deploy.sh root@<vps>      # git archive HEAD → /opt/thebingofi, compose up --build
```

Once, in the shared Caddy: paste `Caddyfile.snippet`, then reload Caddy. On the VPS (`root@201.18.211.8`) that Caddy
is `deploy-caddy-1`, owned by the Portir project: its file is `/opt/portir/apps/portiragent/deploy/Caddyfile`
(bind-mounted, so append in place; keep the `Caddyfile.bak-<timestamp>` habit). Validate and reload with
`docker exec deploy-caddy-1 caddy validate --config /etc/caddy/Caddyfile` and `... caddy reload ...`.

## Check

```sh
cd /opt/thebingofi
docker compose -f deploy/compose.yml ps                  # all Up, server and postgres healthy
docker compose -f deploy/compose.yml logs -f server
docker stats --no-stream | grep thebingofi
curl -s https://api.thebingofi.xyz/health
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
5. ◆ NFT metadata: `SkillCollection.uri()` still points at the dead Railway host. From an account with
   `DEFAULT_ADMIN_ROLE`:
   ```sh
   cast send 0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077 "setURI(string)" \
     "https://api.thebingofi.xyz/metadata/{id}.json" --rpc-url https://sepolia-rpc.giwa.io/ --private-key "$PRIVATE_KEY"
   ```
   Skip this if the contracts are redeployed first — the new deploy sets the URI.
6. ◆ Delete the Railway project.
