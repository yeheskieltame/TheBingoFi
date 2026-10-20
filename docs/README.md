# TheBingoFi docs

Player guide for TheBingoFi, built with [Mintlify](https://mintlify.com). Content lives in the `.mdx` files in this folder; site config is `docs.json`.

This folder is self-contained: it does not import or depend on `contracts/`, `apps/server/`, or `apps/web/`. Facts (rules, timers, contract addresses) are written directly into the `.mdx` pages; check them against the app (`apps/web/src/i18n/en.ts`, the Learn page) when the game changes.

## Preview locally

Mintlify's CLI requires an LTS Node version (it refuses Node 25), so use Node 24 or 22, e.g. via `nvm use 24`.

```bash
cd docs
npx mint@latest dev
```

This starts a local preview (default `http://localhost:3000`, pass `--port <n>` if that port is taken). It watches the `.mdx` files and `docs.json` for changes.

Useful checks before publishing changes:

```bash
npx mint@latest broken-links   # find broken internal/external links
npx mint@latest validate       # strict schema/build validation
```

## Deploy

The simplest path is connecting this repo to Mintlify's hosting:

1. In the [Mintlify dashboard](https://dashboard.mintlify.com), create/select the project and point it at this repository with **`docs/` as the root directory** (this repo is a monorepo, `apps/`, `packages/`, and `contracts/` live alongside `docs/`, so the docs root must be set explicitly).
2. Every push to the connected branch redeploys automatically.

Alternatively, deploy directly from the CLI (if available for the account/plan in use):

```bash
cd docs
npx mint@latest deploy
```

## Structure

The site is a player guide for the public: simple English, no roadmap, nothing about tokens.

```
docs/
  docs.json          # site config: theme, colors, fonts, nav, navbar, redirects for the old whitepaper pages
  introduction.mdx   # what TheBingoFi is, what bingo is, what's different
  how-to-play.mdx    # the rules, with Learn page screenshots
  game-modes.mdx     # VS Bot, Quick Match, rooms, Casual/Standard, Daily Challenge
  skills.mdx         # the five skills, linked to their app pages
  community.mdx      # Clubhouse, profiles, invites
  progress.mdx       # XP, quests, Bingo Points, leaderboards
  web3.mdx           # where web3 fits, wallet setup, faucet, contracts
  faq.mdx
  images/v2/         # app screenshots, taken on staging with the STAGING tag hidden
  images/skills/     # skill card art
  images/modes/      # mode card art
  logo/              # gold wordmark (logo-dark.png, logo-light.png)
  favicon.ico
```
