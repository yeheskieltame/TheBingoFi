# Phase 5 — Production Wiring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything the repository can carry for the production cutover is in the repository — declarative Vercel project settings, the complete cutover runbook with a verifiable checklist, and truthful "Live" documentation — so that the remaining dashboard actions (Vercel, Railway, GitHub, DNS) are a checklist the operator executes, per spec `engineering/specs/2026-08-31-monorepo-fe-split-design.md` §12 and §16 Phase 5.

**Architecture:** Two `vercel.json` files (one per Next app, read from each project's Root Directory) pin the framework and the `npx turbo-ignore` ignore command so a landing-only commit never rebuilds the game app and vice versa. `DEPLOYMENT.md` gains the ordered cutover runbook: merge order of the four stacked PRs, the Vercel Root-Directory switch, the landing project, DNS, Railway `ASSET_BASE_URL` repoint, branch protection, and a curl-based verification checklist that maps 1:1 to the §16 Phase 5 acceptance bullets. No runtime code changes: `apps/web` already whitelists both image hosts (`next.config.ts` `remotePatterns`), the server's CORS is `origin: "*"`, and `railway.json` already carries the spec's build/start commands.

**Tech Stack:** Vercel project configuration (`vercel.json`), Railway, GitHub branch protection, Markdown.

## Global Constraints

- Branch `phase-5/production-wiring`, stacked on `phase-4/english` (base `c723f3b`). Commit trailers: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P`.
- English only; `pnpm lang:check` must stay clean; `pnpm format:check` must stay clean (JSON is formatted by Prettier; Markdown is not).
- No behaviour change to any app; test totals unchanged (engine 104 · server 170 · web 53 · landing 14 (+23 e2e) · i18n 12 · chain 5 · scripts 6 · contracts 52).
- Facts must match the repository: env names (`NEXT_PUBLIC_SERVER_URL`, `NEXT_PUBLIC_LANDING_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL`, `ASSET_BASE_URL`), ports, Railway URL `https://server-production-623e.up.railway.app`, Vercel project names `thebingofi` (existing, id in `.vercel/project.json`) and `thebingofi-landing` (new), domains `thebingofi.xyz`, `www.thebingofi.xyz` → apex, `app.thebingofi.xyz`, alias `thebingofi.vercel.app` kept until `ASSET_BASE_URL` is repointed.
- Actions that only a human with dashboard access can perform are written as numbered checklist items with the exact setting names — never claimed as done.

---

### Task 1: Declarative Vercel settings, cutover runbook, truthful Live docs

**Files:**
- Create: `apps/web/vercel.json`, `apps/landing/vercel.json`
- Modify: `DEPLOYMENT.md` (new sections: "Production cutover (Phase 5)" with the ordered runbook and the verification checklist; env matrix rows gain production values), `README.md` ("Live" table: target domains with the current alias noted), `apps/landing/README.md` (one line: production project/domains), `CLAUDE.md` (programme status: Phase 5 runbook in `DEPLOYMENT.md`; user-only actions list)

**Interfaces:** none (configuration + documentation).

- [ ] **Step 1: `vercel.json` in both apps**

`apps/web/vercel.json` and `apps/landing/vercel.json` (identical content):

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "ignoreCommand": "npx turbo-ignore"
}
```

Vercel reads `vercel.json` from the project's Root Directory, so each file governs one project. `turbo-ignore` compares the workspace package (detected from the root directory's `package.json`) against the previous deployment's commit and exits 0 (skip) when nothing in its dependency graph changed. Verify locally that the JSON is Prettier-formatted (`pnpm prettier --check apps/web/vercel.json apps/landing/vercel.json`).

- [ ] **Step 2: `DEPLOYMENT.md` — "Production cutover (Phase 5)"**

Add after the "Vercel: switching the existing project to `apps/web`" section. Content (adapt wording, keep every item):

1. **Merge order** — the phase branches are stacked; open and merge the PRs in order, each targeting `main` after the previous one merged: `phase-1/restructure` → `phase-2/i18n-en-ko` → `phase-3/landing` → `phase-4/english` → `phase-5/production-wiring`. Compare URLs: `https://github.com/yeheskieltame/TheBingoFi/compare/main...<branch>?expand=1`. PR descriptions are prepared per phase (the operator pastes them). Immediately BEFORE merging Phase 1, perform the Root-Directory switch (existing section).
2. **Vercel — project `thebingofi` (game app)** — Root Directory `apps/web` (done in the switch), "Include source files outside of the Root Directory" ON, Ignored Build Step: leave the dashboard field at its default — `apps/web/vercel.json` carries `npx turbo-ignore`; Environment Variables (Production + Preview): `NEXT_PUBLIC_SERVER_URL=https://server-production-623e.up.railway.app`, `NEXT_PUBLIC_LANDING_URL=https://thebingofi.xyz`; Domains: add `app.thebingofi.xyz`; keep `thebingofi.vercel.app` until step 5 is done.
3. **Vercel — new project `thebingofi-landing`** — import the same repository; Root Directory `apps/landing`; "Include source files outside of the Root Directory" ON; Framework Next.js (auto); env `NEXT_PUBLIC_APP_URL=https://app.thebingofi.xyz`, `NEXT_PUBLIC_SITE_URL=https://thebingofi.xyz` (Production and Preview — the build fails without them, by design); Domains: `thebingofi.xyz` (primary) and `www.thebingofi.xyz` set to "Redirect to thebingofi.xyz" (308). First deploy from the `phase-3/landing` branch or later is the "landing preview deploy" acceptance item.
4. **DNS (registrar)** — apex `thebingofi.xyz`: `A 76.76.21.21` (Vercel) or the ALIAS/ANAME Vercel shows; `www` and `app`: `CNAME cname.vercel-dns.com`. Follow the exact records the Vercel Domains screen prints — they take precedence over this document.
5. **Railway — service `server`** — env `ASSET_BASE_URL=https://app.thebingofi.xyz/assets/skills` (metadata images move to the new host; `GET /metadata/:id.json` reads it — see `apps/server/API.md` §3); redeploy; then remove the `thebingofi.vercel.app` alias from the web project (or keep it as a redirect). Build/start commands are in `railway.json` and need no change.
6. **GitHub — branch protection on `main`** — require status checks `CI / checks`, `CI / landing e2e`, `Contracts / forge`; require branches to be up to date; (optional) require a PR review.
7. **Korean copy review** — record the native-speaker review of `apps/web/src/i18n/ko.ts`, `apps/landing/src/i18n/ko.ts`, `packages/i18n/src/vocabulary/*.ts` (reviewer, date, commit) here before announcing the Korean launch.

**Verification checklist** (each line is a §16 Phase 5 acceptance bullet; run from any shell):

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

`turbo-ignore` skip: push a docs-only commit (e.g. a line in `README.md`) and confirm both Vercel projects report "Build skipped" (Ignored Build Step exit 0) in the deployment list.

Rollback: Vercel → Deployments → Instant Rollback; Railway → redeploy the previous deployment; DNS changes propagate slowly — keep the `thebingofi.vercel.app` alias until the new domains are verified.

- [ ] **Step 3: `README.md` Live table, `apps/landing/README.md`, `CLAUDE.md` status**

`README.md` "Live" table → rows: Landing `https://thebingofi.xyz` (Vercel project `thebingofi-landing`; live after the Phase 5 cutover), Game app `https://app.thebingofi.xyz` (Vercel project `thebingofi`; currently also `https://thebingofi.vercel.app`), Docs (unchanged), Server (unchanged). Drop the stale sentence that says `vercel --prod` from the repo root is the deploy path if present — deploys are Git-integrated; keep the Root Directory note. `apps/landing/README.md`: one "Production" line (project, domains, env). `CLAUDE.md` programme status: Phases 1–4 on stacked branches awaiting PRs (merge order), Phase 5 = this runbook; the user-only actions list mentions `DEPLOYMENT.md` "Production cutover".

- [ ] **Step 4: Gate and commit**

`pnpm format:check` (vercel.json files), `pnpm lang:check`, `pnpm turbo run lint typecheck test --continue` (unchanged; no build needed — no code changed, but run `pnpm turbo run build --filter=@thebingofi/landing --filter=@thebingofi/web` once to prove `vercel.json` does not affect `next build`).

```bash
git add apps/web/vercel.json apps/landing/vercel.json DEPLOYMENT.md README.md apps/landing/README.md CLAUDE.md
git commit -m "chore(deploy): declarative Vercel settings and the Phase 5 cutover runbook"
```

---

## Self-review against the spec

- §12.1 two Git-integrated projects, Root Directory, "Include source files outside", `turbo-ignore` → Task 1 (vercel.json + runbook). §12.2 Railway build command (already in `railway.json`), `ASSET_BASE_URL` repoint → runbook step 5. §12.3 runbook contents (env matrix, domain map, switch sequence, rollback, verification, manual settings) → `DEPLOYMENT.md`. §16 Phase 5 acceptance bullets → the verification checklist, one command per bullet; the Korean review is a recorded item.
- Deviation to state in the PR: the spec names the Railway variable `METADATA_ASSET_BASE_URL`; the code's variable is `ASSET_BASE_URL` (Phase 4 fixed the spec); `www` redirect is a Vercel domain setting, not code.
