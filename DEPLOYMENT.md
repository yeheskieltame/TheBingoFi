# Deployment

Three deployables, one repository. Vercel projects use the Git integration with a Root Directory; Railway deploys from the repository root.

| Deployable | Platform | Root / build | Domain (target) |
| --- | --- | --- | --- |
| `apps/web` | Vercel project `thebingofi` | Root Directory `apps/web`; framework Next.js; Ignored Build Step `npx turbo-ignore` | `app.thebingofi.xyz` (alias `thebingofi.vercel.app` kept while metadata images point at it) |
| `apps/landing` | Vercel project `thebingofi-landing` (Phase 3) | Root Directory `apps/landing`; enable "Include source files outside of the Root Directory"; Ignored Build Step `npx turbo-ignore` | `thebingofi.xyz`, `www` → apex |
| `apps/server` | Railway service `server` | repository root; build `pnpm install --prod=false --frozen-lockfile && pnpm --filter @thebingofi/server build`; start `pnpm --filter @thebingofi/server start` (`railway.json`) | `server-production-623e.up.railway.app` |

## Environment

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SERVER_URL` | web | Railway server URL. Required in production. |
| `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_*_ADDRESS` | web | Optional overrides; defaults come from `@thebingofi/chain`. |
| `NEXT_PUBLIC_LANDING_URL` | web | Optional; header logo target, read by `apps/web/src/components/Header.tsx`. Unset → the logo stays an internal `/` link. |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` | landing | Required (Phase 3). |
| `PORT`, `RPC_URL`, `REGISTRY_ADDRESS`, `COLLECTION_ADDRESS`, `MARKETPLACE_ADDRESS`, `DATABASE_URL`, `ASSET_BASE_URL` | server | All optional; see `apps/server/README.md`. |

`REGISTRY_ADDRESS` and `COLLECTION_ADDRESS` are an all-or-nothing pair: the env override applies only when **both** are set. Setting one alone leaves both ignored and the server falls back to the deployment committed in `@thebingofi/chain`.

Local dev ports: web `3000`, server `3001`, landing `3002` (from Phase 3).

## Landing: local dev and e2e

```bash
pnpm --filter @thebingofi/landing dev                          # :3002, falls back to local env defaults
NEXT_PUBLIC_APP_URL=http://localhost:3000 \
NEXT_PUBLIC_SITE_URL=http://localhost:3002 \
  pnpm --filter @thebingofi/landing build                      # production build; both vars required
pnpm --filter @thebingofi/landing test:e2e                     # Playwright smoke suite, runs against that build
```

## Vercel: switching the existing project to `apps/web`

1. Create a temporary Vercel project pointed at this branch with Root Directory `apps/web`; confirm the preview builds and plays a VS Bot match.
2. In project `thebingofi` → Settings → General: set Root Directory to `apps/web`, enable "Include source files outside of the Root Directory in the Build Step", set Ignored Build Step to `npx turbo-ignore`.
3. Merge the restructure PR immediately after; the first production build uses the new root.
4. Delete the temporary project.

Rollback: Vercel → Deployments → "Instant Rollback" to the last good deployment.

## Railway

- `railway.json` carries build/start. Redeploy: `railway up --service server --detach` from the repository root (needs `railway login` + project link).
- Before the first deploy from the new layout, verify the frozen lockfile tolerates the ignored workspaces:
  ```bash
  rm -rf /tmp/bingofi-railway && git archive HEAD | tar -x -C "$(mkdir -p /tmp/bingofi-railway && echo /tmp/bingofi-railway)"
  (cd /tmp/bingofi-railway && while read -r p; do case "$p" in \#*|"") ;; *) rm -rf "$p";; esac; done < .railwayignore && pnpm install --frozen-lockfile && pnpm --filter @thebingofi/server build && ls apps/server/dist)
  ```
  Expected: install succeeds and `dist/index.js` exists. If pnpm rejects the lockfile, change the Railway build command to `pnpm install --prod=false --frozen-lockfile --filter @thebingofi/server... && pnpm --filter @thebingofi/server build`.

  Verified green at `80b9e95` on 2026-08-31: `pnpm install --frozen-lockfile` and the server build succeed with the ignored workspaces removed; the fallback build command was not needed.

  The Railway build command runs `pnpm install --prod=false --frozen-lockfile` before the build. The explicit `--prod=false` install guards against any install mode that skips devDependencies (pnpm's `--prod` flag or a `production` .npmrc setting; the scratch check showed plain `NODE_ENV=production` does not strip them on pnpm, but an explicit `--prod` does and breaks the build).
- Rollback: Railway → Deployments → redeploy the previous successful deployment.

## Manual settings CI cannot enforce

- GitHub branch protection on `main`: require `CI / checks` and `Contracts / forge` to pass; require the branch to be up to date.
- Turborepo remote cache: `TURBO_TOKEN` secret and `TURBO_TEAM` variable in the repository settings (optional).
