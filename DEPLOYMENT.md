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
| `NEXT_PUBLIC_SERVER_URL` | web | Railway server URL. Required in production. Production value: `https://server-production-623e.up.railway.app`. |
| `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_*_ADDRESS` | web | Optional overrides; defaults come from `@thebingofi/chain`. |
| `NEXT_PUBLIC_LANDING_URL` | web | Optional; header logo target, read by `apps/web/src/components/Header.tsx`. Unset → the logo stays an internal `/` link. Production value: `https://thebingofi.xyz`. |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` | landing | Required (Phase 3). Production values: `https://app.thebingofi.xyz`, `https://thebingofi.xyz`. |
| `PORT`, `RPC_URL`, `REGISTRY_ADDRESS`, `COLLECTION_ADDRESS`, `MARKETPLACE_ADDRESS`, `DATABASE_URL`, `ASSET_BASE_URL` | server | All optional; see `apps/server/README.md`. Production value for `ASSET_BASE_URL` (Phase 5): `https://app.thebingofi.xyz/assets/skills`. |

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

## Production cutover (Phase 5)

Phase 5 turns the target domains in the tables above into live domains. Steps 2–4 and 6 are human-only —
CI cannot perform them; the Vercel/Railway/GitHub dashboards are the source of truth if this document and
a screen disagree.

1. **Merge order.** The phase branches are stacked; open and merge the PRs in order, each targeting `main`
   only after the previous one has merged:

   `phase-1/restructure` → `phase-2/i18n-en-ko` → `phase-3/landing` → `phase-4/english` → `phase-5/production-wiring`

   Compare URL pattern: `https://github.com/yeheskieltame/TheBingoFi/compare/main...<branch>?expand=1`. PR
   descriptions are prepared per phase; the operator pastes them when opening each PR. Immediately BEFORE
   merging Phase 1, perform the Root-Directory switch described above ("Vercel: switching the existing
   project to `apps/web`").

2. **Vercel — project `thebingofi` (game app).**
   - Root Directory: `apps/web` (already set by the switch above).
   - "Include source files outside of the Root Directory in the Build Step": ON.
   - Ignored Build Step: leave the dashboard field at its default — `apps/web/vercel.json` already carries
     `ignoreCommand: "npx turbo-ignore"`.
   - Environment Variables (Production **and** Preview): `NEXT_PUBLIC_SERVER_URL=https://server-production-623e.up.railway.app`,
     `NEXT_PUBLIC_LANDING_URL=https://thebingofi.xyz`.
   - Domains: add `app.thebingofi.xyz`; keep `thebingofi.vercel.app` until step 5 below is done.

3. **Vercel — new project `thebingofi-landing`.**
   - Import the same GitHub repository as a new Vercel project.
   - Root Directory: `apps/landing`; "Include source files outside of the Root Directory in the Build
     Step": ON; Framework: Next.js (auto-detected).
   - Environment Variables (Production **and** Preview): `NEXT_PUBLIC_APP_URL=https://app.thebingofi.xyz`,
     `NEXT_PUBLIC_SITE_URL=https://thebingofi.xyz` — the build fails without them, by design (see
     `apps/landing/README.md` Environment).
   - Domains: `thebingofi.xyz` (primary) and `www.thebingofi.xyz` set to "Redirect to thebingofi.xyz" (308).
   - The first deploy from `phase-3/landing` or later is the "landing preview deploy" acceptance item.

4. **DNS (registrar).**
   - Apex `thebingofi.xyz`: `A 76.76.21.21` (Vercel), or the ALIAS/ANAME record the Vercel Domains screen
     shows for this account.
   - `www` and `app`: `CNAME cname.vercel-dns.com`.
   - Follow the exact records the Vercel Domains screen prints for each domain — they take precedence over
     this document.

5. **Railway — service `server`.**
   - Set env `ASSET_BASE_URL=https://app.thebingofi.xyz/assets/skills` — metadata images move to the new
     host; `GET /metadata/:id.json` reads it (`apps/server/API.md` §3).
   - Redeploy.
   - Remove the `thebingofi.vercel.app` alias from the web project (or keep it as a plain redirect).
   - Build/start commands are already in `railway.json` and need no change.

6. **GitHub — branch protection on `main`.**
   - Require status checks: `CI / checks`, `CI / landing e2e`, `Contracts / forge`.
   - Require branches to be up to date before merging.
   - (Optional) require a PR review.

7. **Korean copy review.** Record the native-speaker review of `apps/web/src/i18n/ko.ts`,
   `apps/landing/src/i18n/ko.ts`, and `packages/i18n/src/vocabulary/*.ts` here (reviewer, date, commit)
   before announcing the Korean launch. Not yet recorded.

### Verification checklist

Each line corresponds to a §16 Phase 5 acceptance bullet; run from any shell once steps 1–6 above are
complete:

```bash
curl -sI https://thebingofi.xyz/ | grep -iE '^(HTTP|location)'                       # 307 → /en or /ko (landing)
curl -sI https://www.thebingofi.xyz/ | grep -iE '^(HTTP|location)'                   # 308 → https://thebingofi.xyz/
curl -s https://thebingofi.xyz/ko | grep -o '<html lang="ko"'                        # Korean page served
curl -s https://thebingofi.xyz/robots.txt; curl -s https://thebingofi.xyz/sitemap.xml | grep -o 'thebingofi.xyz/ko'
curl -sI 'https://thebingofi.xyz/plaza?thread=1' | grep -i '^location'               # https://app.thebingofi.xyz/plaza?thread=1
curl -sI https://app.thebingofi.xyz/ | grep -i '^HTTP'                               # 200 (game app)
curl -s https://server-production-623e.up.railway.app/metadata/1.json | grep -o 'https://app.thebingofi.xyz/assets/skills/[^"]*'  # images on the new host
curl -sI "$(curl -s https://server-production-623e.up.railway.app/metadata/1.json | grep -o 'https://app.thebingofi.xyz/assets/skills/[^"]*' | head -1)" | grep -i '^HTTP'  # 200
curl -s https://server-production-623e.up.railway.app/health                          # server health after redeploy
```

`turbo-ignore` skip: push a docs-only commit (e.g. a one-line edit to `README.md`) and confirm both Vercel
projects report "Build skipped" (Ignored Build Step exit 0) in their deployment list.

**Rollback**: Vercel → Deployments → Instant Rollback; Railway → redeploy the previous deployment; DNS
changes propagate slowly — keep the `thebingofi.vercel.app` alias until the new domains are verified.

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

- GitHub branch protection on `main`: require `CI / checks`, `CI / landing e2e`, and `Contracts / forge` to pass; require the branch to be up to date. See "Production cutover (Phase 5)" step 6.
- Turborepo remote cache: `TURBO_TOKEN` secret and `TURBO_TEAM` variable in the repository settings (optional).
