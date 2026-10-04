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

Once, in the shared Caddy: paste `Caddyfile.snippet`, then reload Caddy.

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

## Railway → VPS cutover (one time)

◆ = only the owner can do it.

1. ◆ VPS: `free -h` shows ~700 MB available.
2. ◆ DNS: `A api.thebingofi.xyz → <VPS IP>`.
3. `deploy/deploy.sh root@<vps>`; paste the Caddy snippet and reload Caddy.
   `curl https://api.thebingofi.xyz/health` → 200 (empty database).
4. ◆ Write freeze: Railway → service `server` → scale to 0.
5. Move the data (Railway → Postgres → Connect → the public `DATABASE_URL`):
   ```sh
   pg_dump -Fc "$RAILWAY_PUBLIC_DATABASE_URL" > railway.dump
   scp railway.dump root@<vps>:/opt/thebingofi/
   ssh root@<vps>
   cd /opt/thebingofi && c() { docker compose -f deploy/compose.yml "$@"; }
   c stop server
   c exec -T postgres pg_restore --clean --if-exists --no-owner -U bingo -d thebingofi < railway.dump
   c start server
   ```
   Compare `SELECT count(*)` for `players`, `progression`, `quest_progress`, `daily_scores`, `plaza_messages`
   on both sides.
6. ◆ Vercel project `thebingofi`: `NEXT_PUBLIC_SERVER_URL=https://api.thebingofi.xyz`, redeploy production.
   Play one VS Bot match and one daily on `app.thebingofi.xyz`.
7. ◆ NFT metadata: `SkillCollection.uri()` still points at Railway. From an account with `DEFAULT_ADMIN_ROLE`:
   ```sh
   cast send 0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077 "setURI(string)" \
     "https://api.thebingofi.xyz/metadata/{id}.json" --rpc-url https://sepolia-rpc.giwa.io/ --private-key "$PRIVATE_KEY"
   ```
8. Merge the branch that removed `railway.json` (after step 6, so Railway's last build stays the old code).
9. ◆ After a week with no rollback: delete the Railway project; keep `railway.dump` off the repo.

Rollback before step 9: Vercel env back to `https://server-production-623e.up.railway.app`, scale Railway to 1
(and `setURI` back if step 7 ran). Writes made on the VPS in between are lost — keep the window short.
