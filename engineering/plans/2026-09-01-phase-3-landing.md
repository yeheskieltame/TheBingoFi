# Phase 3 — Landing App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `apps/landing` — the marketing site for `thebingofi.xyz` — with path-based `/en` and `/ko` routing, static pages, per-locale SEO metadata, redirects for the old app paths, a Playwright smoke suite, and CI wiring, per spec `engineering/specs/2026-08-31-monorepo-fe-split-design.md` §8.3, §9, §12–§16 (Phase 3).

**Architecture:** A second Next.js 16 App Router application in the monorepo that consumes only `@thebingofi/{ui,i18n,chain}`. Server Components throughout; the locale is a URL segment (`app/[locale]/…`, `generateStaticParams` → `en`/`ko`, `dynamicParams = false`); `src/proxy.ts` redirects unprefixed paths to the negotiated locale and persists the choice in a `NEXT_LOCALE` cookie; `next.config.ts` fails production builds when `NEXT_PUBLIC_APP_URL`/`NEXT_PUBLIC_SITE_URL` are unset and redirects the six old app paths to the game app with the query string preserved. Copy lives in `src/i18n/{en,ko}.ts` (`LandingDictionary = Translated<typeof en>`); shared nouns (brand, modes, skills) come from `@thebingofi/i18n` vocabulary; chain facts come from `@thebingofi/chain`.

**Tech Stack:** Next.js `16.2.12`, React `19.2.4`, Tailwind v4 (`@tailwindcss/postcss`), TypeScript 5.9 strict presets from `@thebingofi/config`, `node --test` for pure modules, `@playwright/test` (chromium) for the smoke suite, GitHub Actions.

## Global Constraints

- Branch `phase-3/landing`, stacked on `phase-2/i18n-en-ko` (base `8027cbf`). Every commit carries the trailers `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P`.
- Package name `@thebingofi/landing`; dev/start port `3002`; root directory `apps/landing`; Vercel project `thebingofi-landing` (spec §12.1, `DEPLOYMENT.md`).
- Apps import only `@thebingofi/*` packages (spec §4.2, enforced by `packages/config/eslint/base.js`). `apps/landing` may depend on `ui`, `i18n`, `chain` only — never `engine`, `protocol`, `web`, `server`.
- `src/i18n/*` and `src/lib/*` use relative imports only (no `@/` alias) so `node --test` runs them (spec §8.2 rule, applied to landing). Components may use `@/`.
- Server Components only. No `"use client"` anywhere in `apps/landing/src` (spec §8.3: "no client locale store"). The locale switcher is a plain `<Link>`; the Launch App CTA is a plain `<a href>`.
- Environment (spec §9.2): `NEXT_PUBLIC_APP_URL` (production `https://app.thebingofi.xyz`, local `http://localhost:3000`) and `NEXT_PUBLIC_SITE_URL` (production `https://thebingofi.xyz`, local `http://localhost:3002`). **Production build fails with a clear message if either is unset**; `next dev` falls back to the local values with a console warning.
- Redirects (spec §9.3): `/play`, `/daily`, `/quests`, `/market`, `/plaza`, `/profile/:path*` → `${NEXT_PUBLIC_APP_URL}<same path>`, `permanent: false` (307), query preserved.
- Locale routing (spec §8.3): `/` and any path without a valid locale prefix → `/${locale}${path}` where locale = `NEXT_LOCALE` cookie if valid else `negotiateLocale(Accept-Language)`; any request with a valid prefix sets `NEXT_LOCALE` to it. Matcher excludes `_next`, `api`, paths containing a dot, and the six redirect paths.
- Metadata per locale (spec §8.3): `title`, `description`, `openGraph`, `alternates.canonical`, `alternates.languages` (`en`, `ko`, `x-default` → `en`), absolute URLs from `NEXT_PUBLIC_SITE_URL` via `metadataBase`; per-locale `opengraph-image.tsx`; `sitemap.ts`; `robots.ts`.
- Content sections in order (spec §9.1): Hero, How to play, Modes, Skills, Social & live-ops, On-chain, Footer. Section `id`s: `how-to-play`, `modes`, `skills`, `social`, `onchain`.
- Language: all code, comments, docs, commit messages in English. UI copy in `en` and `ko` only. Korean policy (spec §8.4): Latin script for `TheBingoFi`, `GIWA`, `GASOK`, skill names, `B-I-N-G-O`; loanwords 데일리 챌린지, 퀘스트, 마켓플레이스, 로드아웃, 랭킹; polite formal register (`-습니다/-세요`); glossary — 드래프트 (draft), 숫자 부르기 (call), 불린 숫자 (called numbers), 마킹 (mark), 라인 (line), 보드 (board), 방 코드 (room code), 방장 (host), 로드아웃, 차지 (charge), 차례 (turn), 상대 (opponent), 지갑 (wallet), 소유권 (ownership). Copy must not claim features that do not exist (no friends/referral, clubs, spectator, events, season pass, ranked queue).
- Gate for every task before commit: `pnpm turbo run lint typecheck test build --continue` (all tasks green, count grows as landing joins) and `pnpm format:check` — implementer reports must show both exit codes. Baselines entering Phase 3: turbo 23 tasks; engine 104, server 170 (168 pass + 2 skip), web 53, i18n 12, chain 5, contracts 52.
- Do not modify `apps/web` UI beyond Task 7's header link; do not touch `packages/engine`, `packages/protocol`, `apps/server`.
- macOS/BSD tooling for local checks (`sed -i ''`); never rely on `grep -E` leading-alternation patterns.

---

### Task 1: Scaffold `apps/landing` and wire the workspace

**Files:**
- Create: `apps/landing/package.json`, `apps/landing/next.config.ts`, `apps/landing/tsconfig.json`, `apps/landing/eslint.config.mjs`, `apps/landing/postcss.config.mjs`, `apps/landing/.env.example`, `apps/landing/src/app/globals.css`, `apps/landing/src/lib/env.ts`, `apps/landing/src/lib/links.ts`, `apps/landing/src/lib/links.test.ts`, `apps/landing/README.md` (stub, English; Task 7 completes it)
- Create: `packages/i18n/src/translated.ts` (moved from `apps/web`), export `./locale` subpath
- Modify: `packages/i18n/package.json` (exports), `packages/i18n/src/index.ts` (re-export `Translated`), `apps/web/src/i18n/index.ts` (import `Translated` from `@thebingofi/i18n`), `turbo.json`, root `package.json` (`dev` filter), `.github/workflows/ci.yml` (landing env), `.gitignore` (if `.env*.local` is not already covered)
- Test: `apps/landing/src/lib/links.test.ts`, existing `packages/i18n` + `apps/web` suites (unchanged counts)

**Interfaces:**
- Produces: `@thebingofi/i18n/locale` subpath → `LOCALES`, `Locale`, `DEFAULT_LOCALE`, `isLocale`, `negotiateLocale` (DOM-free); `Translated<T>` from `@thebingofi/i18n`; `apps/landing/src/lib/env.ts` → `APP_URL: string`, `SITE_URL: string`; `apps/landing/src/lib/links.ts` → `appPath(path: string): string`, `localePath(locale, path?)`, `explorerAddressUrl(address: string): string`, `WHITEPAPER_URL`, `GITHUB_URL`.

- [ ] **Step 1: Move `Translated<T>` into `@thebingofi/i18n`**

Read `apps/web/src/i18n/index.ts`; copy its `Translated` mapped type verbatim into `packages/i18n/src/translated.ts` with a doc comment ("Same key structure as `T`, every string leaf re-typed as `string` — a dictionary in another locale must carry every key of the base locale"). Export it from `packages/i18n/src/index.ts`. Replace the local definition in `apps/web/src/i18n/index.ts` with `import type { Translated } from "@thebingofi/i18n";`. Run `pnpm --filter @thebingofi/web typecheck` and `pnpm --filter @thebingofi/web test` — unchanged (53).

- [ ] **Step 2: Add the DOM-free `./locale` subpath**

`packages/i18n/package.json` `exports`:

```json
"exports": {
  ".": "./src/index.ts",
  "./react": "./src/react.ts",
  "./text": "./src/text.ts",
  "./locale": "./src/locale.ts"
}
```

Update the package description/README line that documents subpaths to mention `./locale` ("locale primitives without the browser store — for proxies and server code").

- [ ] **Step 3: Write the failing test for `links.ts`**

`apps/landing/src/lib/links.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { appPath, explorerAddressUrl, localePath } from "./links.ts";

test("appPath joins the app origin with a path and keeps the query", () => {
  assert.equal(appPath("/play?code=ABCD"), "http://localhost:3000/play?code=ABCD");
  assert.equal(appPath("/"), "http://localhost:3000/");
});

test("localePath prefixes the locale and normalises the root", () => {
  assert.equal(localePath("en"), "/en");
  assert.equal(localePath("ko", "/"), "/ko");
  assert.equal(localePath("ko", "/anything"), "/ko/anything");
});

test("explorerAddressUrl targets the GIWA Sepolia explorer", () => {
  assert.equal(
    explorerAddressUrl("0xb3f468350c16906AA4E201CE4f7D464e0fb46D48"),
    "https://sepolia-explorer.giwa.io/address/0xb3f468350c16906AA4E201CE4f7D464e0fb46D48",
  );
});
```

- [ ] **Step 4: Create the app files**

`apps/landing/package.json`:

```json
{
  "name": "@thebingofi/landing",
  "version": "0.1.0",
  "private": true,
  "engines": { "node": ">=24" },
  "scripts": {
    "dev": "next dev --port 3002",
    "build": "next build",
    "start": "next start --port 3002",
    "test": "node --test \"src/**/*.test.ts\"",
    "lint": "eslint .",
    "typecheck": "next typegen && tsc --noEmit"
  },
  "dependencies": {
    "@thebingofi/chain": "workspace:*",
    "@thebingofi/i18n": "workspace:*",
    "@thebingofi/ui": "workspace:*",
    "next": "16.2.12",
    "react": "19.2.4",
    "react-dom": "19.2.4",
    "viem": "^2.55.10"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "^4",
    "@thebingofi/config": "workspace:*",
    "@types/node": "^24.13.3",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "eslint": "^9.39.5",
    "tailwindcss": "^4",
    "typescript": "^5.9.3"
  }
}
```

`apps/landing/next.config.ts`:

```ts
import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const DEV_APP_URL = "http://localhost:3000";
const DEV_SITE_URL = "http://localhost:3002";

/** Paths that used to be the game app on the apex domain (spec §9.3). */
const APP_PATHS = ["/play", "/daily", "/quests", "/market", "/plaza", "/profile/:path*"] as const;

/**
 * Production builds must know both origins; development falls back to the
 * local ports so `next dev` works without a .env file.
 */
function requireEnv(name: string, phase: string, devFallback: string): string {
  const value = process.env[name];
  if (value) return value;
  if (phase === PHASE_PRODUCTION_BUILD) {
    throw new Error(
      `${name} is required to build @thebingofi/landing (e.g. ${devFallback} locally). See DEPLOYMENT.md for production values.`,
    );
  }
  console.warn(`[landing] ${name} is not set; using ${devFallback} for development.`);
  process.env[name] = devFallback;
  return devFallback;
}

export default function config(phase: string): NextConfig {
  const appUrl = requireEnv("NEXT_PUBLIC_APP_URL", phase, DEV_APP_URL);
  requireEnv("NEXT_PUBLIC_SITE_URL", phase, DEV_SITE_URL);

  return {
    // Workspace packages ship TypeScript source; Next compiles them.
    transpilePackages: ["@thebingofi/chain", "@thebingofi/i18n", "@thebingofi/ui"],
    turbopack: {
      // Monorepo root, so module resolution covers packages/* (spec §6).
      root: path.join(__dirname, "../.."),
    },
    async redirects() {
      return APP_PATHS.map((source) => ({
        source,
        destination: `${appUrl}${source}`,
        permanent: false,
      }));
    },
  };
}
```

`apps/landing/tsconfig.json`:

```json
{
  "extends": "@thebingofi/config/tsconfig/nextjs.json",
  "compilerOptions": {
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts", ".next/dev/types/**/*.ts", "**/*.mts"],
  "exclude": ["node_modules", "dist"]
}
```

`apps/landing/eslint.config.mjs`:

```js
import { nextConfig } from "@thebingofi/config/eslint/next.js";

export default nextConfig;
```

`apps/landing/postcss.config.mjs`:

```js
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
```

`apps/landing/.env.example`:

```
# Game app origin — Launch App target and redirect destination (spec §9.2).
NEXT_PUBLIC_APP_URL=http://localhost:3000
# This site's absolute origin — canonical/hreflang/sitemap/OG URLs.
NEXT_PUBLIC_SITE_URL=http://localhost:3002
```

`apps/landing/src/app/globals.css`:

```css
@import "tailwindcss";
@import "@thebingofi/ui/styles/theme.css";
@source "../../../../packages/ui/src";
```

`apps/landing/src/lib/env.ts`:

```ts
/**
 * Public origins. `next.config.ts` guarantees both are set for production
 * builds; the fallbacks only serve `next dev` and `node --test`.
 */
export const APP_URL: string = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
export const SITE_URL: string = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002";
```

`apps/landing/src/lib/links.ts`:

```ts
import { giwaSepolia } from "@thebingofi/chain";
import type { Locale } from "@thebingofi/i18n/locale";

import { APP_URL } from "./env.ts";

export const WHITEPAPER_URL = "https://the-bingo-fi-a4951ed8.mintlify.site";
export const GITHUB_URL = "https://github.com/yeheskieltame/TheBingoFi";
export const EXPLORER_URL = giwaSepolia.blockExplorers.default.url;

/** Deep link into the game app; the query string travels with the path. */
export function appPath(path: string): string {
  return `${APP_URL}${path}`;
}

/** `/en`, `/ko/anything` — the root path collapses to the bare prefix. */
export function localePath(locale: Locale, path = "/"): string {
  return path === "/" ? `/${locale}` : `/${locale}${path}`;
}

export function explorerAddressUrl(address: string): string {
  return `${EXPLORER_URL}/address/${address}`;
}
```

`apps/landing/README.md` stub: title, one paragraph ("Marketing site for thebingofi.xyz — Next.js 16, path-based en/ko"), `pnpm --filter @thebingofi/landing dev` and the two env vars. Task 7 completes it.

- [ ] **Step 5: Wire the workspace**

`turbo.json` — add next to the web pin:

```json
"@thebingofi/landing#build": {
  "dependsOn": ["^build", "typecheck"],
  "outputs": [".next/**", "!.next/cache/**"],
  "env": ["NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SITE_URL"]
}
```

Root `package.json` `dev`: `"turbo run dev --filter=@thebingofi/web --filter=@thebingofi/server --filter=@thebingofi/landing"`.

`.github/workflows/ci.yml` job `env` — add:

```yaml
NEXT_PUBLIC_APP_URL: https://app.thebingofi.xyz
NEXT_PUBLIC_SITE_URL: https://thebingofi.xyz
```

Check `.gitignore` covers `.env*.local` and `apps/*/.next` (it does for web via the existing patterns — verify with `git check-ignore -v apps/landing/.env.local apps/landing/.next`); add patterns only if missing.

- [ ] **Step 6: Install and run the test to verify it passes**

Run: `pnpm install` (lockfile gains the new workspace; commit `pnpm-lock.yaml`), then `pnpm --filter @thebingofi/landing test`.
Expected: 3 passing.

- [ ] **Step 7: Prove the build guard**

Run: `NEXT_PUBLIC_APP_URL= NEXT_PUBLIC_SITE_URL= pnpm --filter @thebingofi/landing build`
Expected: FAIL with `NEXT_PUBLIC_APP_URL is required to build @thebingofi/landing …`. (The app has no pages yet; a placeholder `src/app/[locale]/page.tsx` is NOT created here — Task 3 owns routing. If `next build` refuses to run with zero routes, create `src/app/page.tsx` returning `null` as a temporary placeholder and note that Task 3 deletes it.)

- [ ] **Step 8: Gate and commit**

`pnpm turbo run lint typecheck test build --continue` (expect 27 tasks: the previous 23 + landing lint/typecheck/test/build) and `pnpm format:check` (run `pnpm format` first on new files).

```bash
git add -A
git commit -m "feat(landing): scaffold apps/landing and wire turbo, CI, i18n subpaths"
```

---

### Task 2: Landing dictionaries (`en`, `ko`) with parity and leftover guards

**Files:**
- Create: `apps/landing/src/i18n/en.ts`, `apps/landing/src/i18n/ko.ts`, `apps/landing/src/i18n/index.ts`, `apps/landing/src/i18n/dictionary.test.ts`
- Test: `apps/landing/src/i18n/dictionary.test.ts`

**Interfaces:**
- Consumes: `Translated<T>`, `assertKeyParity`, `brandVocabulary` from `@thebingofi/i18n`; `Locale` from `@thebingofi/i18n/locale`.
- Produces: `getDictionary(locale: Locale): LandingDictionary`; `LandingDictionary = Translated<typeof en>`; `KO_INTENTIONALLY_LATIN: readonly string[]` (dot paths whose `ko` value legitimately equals `en`).

- [ ] **Step 1: Write the failing tests**

`apps/landing/src/i18n/dictionary.test.ts` (mirror `apps/web/src/i18n/dictionary.test.ts` — read it first and reuse its path-walking helper shape):

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertKeyParity } from "@thebingofi/i18n";

import { en } from "./en.ts";
import { KO_INTENTIONALLY_LATIN, ko } from "./ko.ts";
import { getDictionary } from "./index.ts";

function leaves(value: unknown, path: string[] = [], out: Array<[string, string]> = []): Array<[string, string]> {
  if (typeof value === "string") out.push([path.join("."), value]);
  else if (Array.isArray(value)) value.forEach((v, i) => leaves(v, [...path, String(i)], out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) leaves(v, [...path, k], out);
  return out;
}

test("en and ko carry the same keys", () => {
  assertKeyParity(en, ko);
  assertKeyParity(ko, en);
});

test("every ko leaf differs from en unless allowlisted", () => {
  const allow = new Set(KO_INTENTIONALLY_LATIN);
  const enLeaves = new Map(leaves(en));
  const identical = leaves(ko).filter(([path, value]) => enLeaves.get(path) === value && !allow.has(path));
  assert.deepEqual(identical, [], "untranslated ko strings");
});

test("KO_INTENTIONALLY_LATIN has no stale entries", () => {
  const enLeaves = new Map(leaves(en));
  const koLeaves = new Map(leaves(ko));
  const stale = KO_INTENTIONALLY_LATIN.filter((path) => enLeaves.get(path) !== koLeaves.get(path));
  assert.deepEqual(stale, []);
});

test("no leaf is empty or has stray whitespace", () => {
  for (const dict of [en, ko]) {
    for (const [path, value] of leaves(dict)) {
      assert.ok(value.trim().length > 0, `${path} is empty`);
      assert.equal(value, value.trim(), `${path} has stray whitespace`);
    }
  }
});

test("getDictionary returns the requested locale", () => {
  assert.equal(getDictionary("en").hero.headline, en.hero.headline);
  assert.equal(getDictionary("ko").hero.headline, ko.hero.headline);
});
```

Run: `pnpm --filter @thebingofi/landing test` → FAIL (modules missing).

- [ ] **Step 2: Write `en.ts`** (values are final — the implementer keeps them verbatim)

```ts
import { brandVocabulary } from "@thebingofi/i18n";

const brand = brandVocabulary.en;

export const en = {
  meta: {
    title: "TheBingoFi — Strategic multiplayer bingo",
    description:
      "Free-to-play, non-gambling bingo where you draft your own board and call numbers in turns. Web2 gameplay, web3 ownership of Skill NFTs on GIWA.",
    ogAlt: "TheBingoFi — strategic bingo on GIWA",
  },
  nav: {
    howToPlay: "How to play",
    modes: "Modes",
    skills: "Skills",
    social: "Community",
    onchain: "On-chain",
    whitepaper: "Whitepaper",
    languageLabel: "Language",
    languageNames: { en: "English", ko: "한국어" },
    skipToContent: "Skip to content",
  },
  hero: {
    eyebrow: "Free-to-play · Non-gambling · GIWA L2",
    headline: "Draft your board. Call the numbers. Claim the BINGO.",
    subheadline:
      "Turn-based bingo where strategy beats luck. Build your own 5×5 board, out-call your opponents, and be the first to five lines.",
    ctaPrimary: brand.launchApp,
    ctaSecondary: "Read the whitepaper",
    facts: {
      players: "2–5 players per room",
      skills: "5 Skill NFTs",
      zeroTx: "Zero transactions while playing",
      chain: "Live on GIWA Sepolia",
    },
  },
  howToPlay: {
    title: "How to play",
    steps: [
      {
        title: "Draft your board",
        body: "Arrange the numbers 1–25 on your 5×5 board. Your layout stays hidden from opponents.",
      },
      {
        title: "Call numbers in turns",
        body: "Players take turns calling a number. Every call marks that number on every board.",
      },
      {
        title: "First to five lines wins",
        body: "Rows, columns, or diagonals — each completed line lights a B-I-N-G-O letter. Five letters and the match is yours.",
      },
    ],
  },
  modes: {
    title: "Four ways to play",
    subtitle: "Jump in as a guest — no wallet needed to play.",
    playCta: "Play now",
  },
  skills: {
    title: "Skill NFTs",
    subtitle: "Active cards you play mid-match. Own them on-chain, use them in Standard rooms.",
    counterLabel: "Counter",
    chargeNote: "1 charge per match",
    loadoutNote:
      "Up to 2 skills per loadout. Every effect resolves on the game server — nothing is executed on-chain during a match.",
  },
  social: {
    title: "Play every day",
    subtitle: "Daily puzzles, quests, and a public plaza keep the game moving between matches.",
    tiles: {
      daily: {
        title: "Daily Challenge",
        body: "One seeded puzzle a day, the same for everyone. Beat it fast, share your grid, climb the daily leaderboard.",
      },
      quests: { title: "Quests", body: "Daily and weekly goals that pay out XP and season points." },
      plaza: { title: "Plaza", body: "A global chat where you can show off your skill cards and match results." },
      market: {
        title: "Marketplace",
        body: "Primary sales of Skill and Skin NFTs with dynamic pricing and a 5% creator royalty.",
      },
      profiles: { title: "Public profiles", body: "Every wallet has a shareable profile that showcases its collection." },
    },
    openInApp: "Open in app",
  },
  onchain: {
    title: "Web2 gameplay, web3 ownership",
    body: "Matches run entirely on the game server — no gas, no wallet pop-ups, no waiting for blocks. The chain records only what you own: one ERC-1155 collection for every skill and skin, a registry that describes them, and a marketplace that mints on purchase.",
    facts: {
      networkLabel: "Network",
      networkValue: "GIWA Sepolia (OP Stack L2)",
      chainIdLabel: "Chain ID",
      blockTimeLabel: "Block time",
      blockTimeValue: "1 second",
    },
    contractsTitle: "Deployed contracts",
    contractName: "Contract",
    contractAddress: "Address",
    viewOnExplorer: "View on explorer",
    mainnetNote: "GIWA mainnet is not live yet — everything runs on the GIWA Sepolia testnet.",
  },
  footer: {
    whitepaper: "Whitepaper",
    github: "GitHub",
    explorer: "Block explorer",
    copyright: "© {year} TheBingoFi",
    disclaimer:
      "TheBingoFi is a free-to-play game. No wagering, no payouts — rewards are XP, season points, and cosmetics.",
  },
} as const;
```

- [ ] **Step 3: Write `ko.ts`**

`export const ko: LandingDictionary = { … }` with every key translated under the Korean policy (Global Constraints). Guidance for the copywriter:
- `meta.title`: "TheBingoFi — 전략 멀티플레이어 빙고". `hero.headline` must keep `BINGO` Latin: e.g. "보드를 드래프트하고, 숫자를 부르고, BINGO를 완성하세요." `hero.eyebrow`: "무료 플레이 · 비도박 · GIWA L2".
- `hero.ctaPrimary` = `brandVocabulary.ko.launchApp` (앱 실행하기).
- `nav.languageNames` stays `{ en: "English", ko: "한국어" }` in both locales → allowlist `nav.languageNames.en`, `nav.languageNames.ko`.
- `footer.copyright` "© {year} TheBingoFi" is identical → allowlist `footer.copyright`. `onchain.facts.networkValue` "GIWA Sepolia (OP Stack L2)" is identical → allowlist. `skills.chargeNote` → "매치당 차지 1회".
- Counter words attach directly to numerals (2–5명, 5개, 1초, 25까지); no space before 명/개/회.
- `KO_INTENTIONALLY_LATIN` is exported from `ko.ts` as `readonly string[]` of dot paths; keep it minimal and exact.

- [ ] **Step 4: Write `index.ts`**

```ts
import type { Translated } from "@thebingofi/i18n";
import type { Locale } from "@thebingofi/i18n/locale";

import { en } from "./en.ts";
import { ko } from "./ko.ts";

export type LandingDictionary = Translated<typeof en>;

const dictionaries: Readonly<Record<Locale, LandingDictionary>> = { en, ko };

export function getDictionary(locale: Locale): LandingDictionary {
  return dictionaries[locale];
}
```

(`ko.ts` imports `type { LandingDictionary } from "./index.ts"` — a type-only cycle is fine under `verbatimModuleSyntax`; if the linter objects, move `LandingDictionary` to `types.ts` and re-export it from `index.ts`.)

- [ ] **Step 5: Run the tests**

`pnpm --filter @thebingofi/landing test` → 8 passing (3 links + 5 dictionary).

- [ ] **Step 6: Gate and commit**

```bash
git add apps/landing/src/i18n
git commit -m "feat(landing): en and ko dictionaries with parity and leftover guards"
```

---

### Task 3: Locale routing, root layout, metadata, sitemap, robots, OG image

**Files:**
- Create: `apps/landing/src/lib/routeTypes.ts` (`export type LocaleParams = { params: Promise<{ locale: string }> }` — kept outside `app/` because the Next TS plugin rejects extra exports from layout/page files)
- Create: `apps/landing/src/lib/localeRouting.ts`, `apps/landing/src/lib/localeRouting.test.ts`, `apps/landing/src/proxy.ts`, `apps/landing/src/app/[locale]/layout.tsx`, `apps/landing/src/app/[locale]/page.tsx` (section placeholders; Tasks 4–5 fill them), `apps/landing/src/app/[locale]/not-found.tsx`, `apps/landing/src/app/[locale]/[...rest]/page.tsx`, `apps/landing/src/app/[locale]/opengraph-image.tsx`, `apps/landing/src/app/sitemap.ts`, `apps/landing/src/app/robots.ts`, `apps/landing/src/lib/seo.ts`
- Delete: the Task 1 placeholder `src/app/page.tsx` if it exists
- Test: `apps/landing/src/lib/localeRouting.test.ts`

**Interfaces:**
- Consumes: `isLocale`, `negotiateLocale`, `LOCALES`, `Locale` from `@thebingofi/i18n/locale`; `getDictionary`; `SITE_URL`; `localePath`.
- Produces: `resolveLocaleRoute(pathname, cookieLocale, acceptLanguage): LocaleRoute`; `LOCALE_COOKIE = "NEXT_LOCALE"`; `localeAlternates(): Record<"en"|"ko"|"x-default", string>`; `ogLocale(locale): "en_US" | "ko_KR"`; page props type `LocalePageProps = { params: Promise<{ locale: string }> }`.

- [ ] **Step 1: Write the failing routing tests**

`apps/landing/src/lib/localeRouting.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveLocaleRoute } from "./localeRouting.ts";

test("valid prefix passes through with its locale", () => {
  assert.deepEqual(resolveLocaleRoute("/en", undefined, null), { kind: "pass", locale: "en" });
  assert.deepEqual(resolveLocaleRoute("/ko/anything", undefined, "en"), { kind: "pass", locale: "ko" });
});

test("root negotiates from Accept-Language when there is no cookie", () => {
  assert.deepEqual(resolveLocaleRoute("/", undefined, "ko-KR,ko;q=0.9,en;q=0.8"), { kind: "redirect", to: "/ko" });
  assert.deepEqual(resolveLocaleRoute("/", undefined, "en-US"), { kind: "redirect", to: "/en" });
  assert.deepEqual(resolveLocaleRoute("/", undefined, null), { kind: "redirect", to: "/en" });
});

test("a valid cookie wins over Accept-Language; an invalid cookie is ignored", () => {
  assert.deepEqual(resolveLocaleRoute("/", "en", "ko"), { kind: "redirect", to: "/en" });
  assert.deepEqual(resolveLocaleRoute("/", "id", "ko"), { kind: "redirect", to: "/ko" });
});

test("unprefixed and unknown-prefixed paths are re-prefixed, path kept", () => {
  assert.deepEqual(resolveLocaleRoute("/whatever", undefined, null), { kind: "redirect", to: "/en/whatever" });
  assert.deepEqual(resolveLocaleRoute("/xx/foo", undefined, "ko"), { kind: "redirect", to: "/ko/xx/foo" });
});
```

- [ ] **Step 2: Implement `localeRouting.ts`**

```ts
import { isLocale, negotiateLocale, type Locale } from "@thebingofi/i18n/locale";

import { localePath } from "./links.ts";

export const LOCALE_COOKIE = "NEXT_LOCALE";

export type LocaleRoute =
  | { readonly kind: "pass"; readonly locale: Locale }
  | { readonly kind: "redirect"; readonly to: string };

/** Pure routing decision behind `proxy.ts` (spec §8.3). */
export function resolveLocaleRoute(
  pathname: string,
  cookieLocale: string | undefined,
  acceptLanguage: string | null,
): LocaleRoute {
  const first = pathname.split("/")[1];
  if (isLocale(first)) return { kind: "pass", locale: first };
  const locale = isLocale(cookieLocale) ? cookieLocale : negotiateLocale(acceptLanguage);
  return { kind: "redirect", to: localePath(locale, pathname) };
}
```

Run the tests → 5 passing (13 total in the app).

- [ ] **Step 3: `proxy.ts`**

Confirm the export form against the bundled doc: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` (named `proxy` export + `config.matcher`).

```ts
import { NextResponse, type NextRequest } from "next/server";

import { LOCALE_COOKIE, resolveLocaleRoute } from "./lib/localeRouting.ts";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function proxy(request: NextRequest): NextResponse {
  const route = resolveLocaleRoute(
    request.nextUrl.pathname,
    request.cookies.get(LOCALE_COOKIE)?.value,
    request.headers.get("accept-language"),
  );
  if (route.kind === "redirect") {
    const url = request.nextUrl.clone();
    url.pathname = route.to; // search params survive the clone
    return NextResponse.redirect(url);
  }
  const response = NextResponse.next();
  response.cookies.set(LOCALE_COOKIE, route.locale, { path: "/", maxAge: ONE_YEAR_SECONDS, sameSite: "lax" });
  return response;
}

export const config = {
  // Skip Next internals, API routes, files with an extension, and the old app
  // paths (handled by next.config.ts redirects before the proxy runs).
  matcher: ["/((?!_next|api|play|daily|quests|market|plaza|profile|.*\\..*).*)"],
};
```

If the relative `./lib/localeRouting.ts` import fails to resolve from `src/proxy.ts` under the Next bundler, use `@/lib/localeRouting`.

- [ ] **Step 4: `seo.ts`, layout, page, not-found, catch-all**

`src/lib/seo.ts`:

```ts
import type { Locale } from "@thebingofi/i18n/locale";

import { localePath } from "./links.ts";

export function localeAlternates(): Record<"en" | "ko" | "x-default", string> {
  return { en: localePath("en"), ko: localePath("ko"), "x-default": localePath("en") };
}

export function ogLocale(locale: Locale): "en_US" | "ko_KR" {
  return locale === "ko" ? "ko_KR" : "en_US";
}
```

`src/app/[locale]/layout.tsx` (this IS the root layout — there is no `src/app/layout.tsx`):

```tsx
import type { Metadata } from "next";
import Image from "next/image";
import { Baloo_2, Geist_Mono, Nunito } from "next/font/google";
import { notFound } from "next/navigation";
import { isLocale, LOCALES } from "@thebingofi/i18n/locale";
import bg from "@thebingofi/ui/assets/bg.webp";

import "../globals.css";
import { getDictionary } from "@/i18n";
import { SITE_URL } from "@/lib/env";
import { localePath } from "@/lib/links";
import { localeAlternates, ogLocale } from "@/lib/seo";
import type { LocaleParams } from "@/lib/routeTypes";

export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

const baloo = Baloo_2({ variable: "--font-baloo", subsets: ["latin"], weight: ["500", "600", "700", "800"] });
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return {
    metadataBase: new URL(SITE_URL),
    title: t.meta.title,
    description: t.meta.description,
    alternates: { canonical: localePath(locale), languages: localeAlternates() },
    openGraph: {
      type: "website",
      siteName: "TheBingoFi",
      url: localePath(locale),
      title: t.meta.title,
      description: t.meta.description,
      locale: ogLocale(locale),
      alternateLocale: LOCALES.filter((l) => l !== locale).map(ogLocale),
    },
    twitter: { card: "summary_large_image", title: t.meta.title, description: t.meta.description },
  };
}

export default async function LocaleLayout({ children, params }: LocaleParams & { children: React.ReactNode }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} className={`${nunito.variable} ${geistMono.variable} ${baloo.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col overflow-x-clip bg-night font-sans text-slate-100">
        <div aria-hidden className="fixed inset-0 -z-10">
          <Image src={bg} alt="" fill priority sizes="100vw" className="object-cover object-top" />
          <div className="absolute inset-0 bg-gradient-to-b from-night/45 via-night/80 to-night" />
        </div>
        {children}
      </body>
    </html>
  );
}
```

`src/app/[locale]/page.tsx` — for this task, a `<main id="content">` containing seven `<section id="…">` placeholders whose headings come from the dictionary (`t.hero.headline` as the `<h1>`, then `t.howToPlay.title`, `t.modes.title`, `t.skills.title`, `t.social.title`, `t.onchain.title`, and a `<footer>`). Tasks 4–5 replace the placeholders with real components; the `id`s and the `<h1>` are the contract the Playwright suite relies on.

`src/app/[locale]/not-found.tsx` — bilingual static (a `not-found` boundary cannot read params): `<main>` with `<h1>Page not found</h1>`, `<p lang="ko">페이지를 찾을 수 없습니다.</p>`, a link to `/` (the proxy negotiates the locale).

`src/app/[locale]/[...rest]/page.tsx`:

```tsx
import { notFound } from "next/navigation";

/** Anything below a valid locale that is not a real route is a 404 in that locale. */
export default function CatchAll(): never {
  notFound();
}
```

- [ ] **Step 5: `opengraph-image.tsx`, `sitemap.ts`, `robots.ts`**

`src/app/[locale]/opengraph-image.tsx` — `ImageResponse` from `next/og`, `size = { width: 1200, height: 630 }`, `contentType = "image/png"`, `alt` = `t.meta.ogAlt`; renders the product name, the locale's `hero.headline`, and `brandVocabulary[locale].tagline` on the `#070c14` background with `#3a7cb8` accents; system font (no custom font loading). Export `generateStaticParams` identical to the layout so both images are pre-rendered.

`src/app/sitemap.ts`:

```ts
import type { MetadataRoute } from "next";
import { LOCALES } from "@thebingofi/i18n/locale";

import { SITE_URL } from "@/lib/env";
import { localePath } from "@/lib/links";

export default function sitemap(): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(LOCALES.map((locale) => [locale, `${SITE_URL}${localePath(locale)}`]));
  return LOCALES.map((locale) => ({
    url: `${SITE_URL}${localePath(locale)}`,
    changeFrequency: "weekly",
    priority: locale === "en" ? 1 : 0.9,
    alternates: { languages },
  }));
}
```

`src/app/robots.ts`:

```ts
import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE_URL}/sitemap.xml` };
}
```

- [ ] **Step 6: Verify with a real build and curl**

`NEXT_PUBLIC_APP_URL=http://localhost:3000 NEXT_PUBLIC_SITE_URL=http://localhost:3002 pnpm --filter @thebingofi/landing build` → route table shows `/[locale]` static with `/en`, `/ko` (● SSG) and `/sitemap.xml`, `/robots.txt`, `/[locale]/opengraph-image`. Then `pnpm --filter @thebingofi/landing start` in the background and:

```bash
curl -sI -H 'Accept-Language: ko-KR,ko;q=0.9' http://localhost:3002/ | grep -i '^location'      # /ko
curl -sI --cookie 'NEXT_LOCALE=en' -H 'Accept-Language: ko' http://localhost:3002/ | grep -i '^location'  # /en
curl -sI http://localhost:3002/ko | grep -i 'set-cookie'                                        # NEXT_LOCALE=ko
curl -sI 'http://localhost:3002/play?code=ABCD' | grep -i '^location'                          # http://localhost:3000/play?code=ABCD
curl -s http://localhost:3002/en | grep -o '<link rel="alternate"[^>]*>' ; curl -s http://localhost:3002/en | grep -o '<link rel="canonical"[^>]*>'
curl -s http://localhost:3002/sitemap.xml | head -20 ; curl -s http://localhost:3002/robots.txt
curl -sI http://localhost:3002/en/opengraph-image | head -3                                    # 200 image/png
curl -sI http://localhost:3002/en/nope | head -1                                               # 404
```

Record each output in the report. Kill the server.

- [ ] **Step 7: Gate and commit**

```bash
git add apps/landing
git commit -m "feat(landing): locale routing, per-locale metadata, sitemap, robots, OG image"
```

---

### Task 4: Header, Hero, How to play, Modes, Footer, locale switcher

**Files:**
- Create: `apps/landing/src/components/SiteHeader.tsx`, `LocaleSwitcher.tsx`, `Hero.tsx`, `HowToPlay.tsx`, `Modes.tsx`, `SiteFooter.tsx`, `Section.tsx` (shared wrapper: `id`, `title`, optional `subtitle`, children)
- Modify: `apps/landing/src/app/[locale]/page.tsx` (replace placeholders for these sections), `apps/landing/src/app/[locale]/layout.tsx` (render `SiteHeader`/`SiteFooter` around `children` — they need the locale, which the layout has)

**Interfaces:**
- Consumes: `getDictionary`, `brandVocabulary`, `modesVocabulary`, `MODE_KEYS` from `@thebingofi/i18n`; `Logo` from `@thebingofi/ui`; card art `@thebingofi/ui/assets/cards/{vs-player,vs-bot,create-room,open-room}.webp`; `APP_URL`, `WHITEPAPER_URL`, `GITHUB_URL`, `EXPLORER_URL`, `localePath`, `appPath`.
- Produces: every component takes `{ locale: Locale }` (plus `t` where handy) and is a Server Component.

- [ ] **Step 1: `Section.tsx`** — `<section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 py-16 sm:py-24">` with `<h2 id={`${id}-title`} className="font-display …">`, optional `<p>` subtitle, then children inside a `mx-auto max-w-6xl px-4 sm:px-6` container.

- [ ] **Step 2: `SiteHeader.tsx` + `LocaleSwitcher.tsx`**

Header: `<a href="#content" className="sr-only focus:not-sr-only …">{t.nav.skipToContent}</a>`; `<header>` with `<nav aria-label="Primary">`: `<Link href={localePath(locale)}>` wrapping `<Logo size={28} />` + product name; anchor links `#how-to-play`, `#modes`, `#skills`, `#social`, `#onchain` labelled from `t.nav`; `<a href={WHITEPAPER_URL} target="_blank" rel="noopener noreferrer">{t.nav.whitepaper}</a>`; `<LocaleSwitcher locale={locale} />`; primary CTA `<a href={APP_URL} className="…">{brand.launchApp}</a>`. Sticky, translucent (`backdrop-blur`), mobile-friendly (nav links collapse to a horizontal scroll row; no JS menu).

LocaleSwitcher: `<nav aria-label={t.nav.languageLabel}>` with one `<Link href={localePath(target)} hrefLang={target} lang={target} aria-current={target === locale ? "page" : undefined}>` per `LOCALES`, labelled `t.nav.languageNames[target]`. The proxy persists the choice via the cookie on the next request.

- [ ] **Step 3: `Hero.tsx`**

`<div>` with eyebrow `<p>` (`t.hero.eyebrow`), `<h1 className="font-display …">{t.hero.headline}</h1>`, `<p>{t.hero.subheadline}</p>`, CTA row: `<a href={APP_URL} data-testid="launch-app">{t.hero.ctaPrimary}</a>` and `<a href={WHITEPAPER_URL} target="_blank" rel="noopener noreferrer">{t.hero.ctaSecondary}</a>`; fact chips `<ul>` of `Object.values(t.hero.facts)`. Hero sits above the sections inside `<main id="content">` and is NOT wrapped in `Section` (it owns the `<h1>`).

- [ ] **Step 4: `HowToPlay.tsx`** — `<Section id="how-to-play" title={t.howToPlay.title}>` with `<ol>` of three `<li>` (step number, `<h3>`, `<p>`) from `t.howToPlay.steps`.

- [ ] **Step 5: `Modes.tsx`**

```ts
const CARD_ART: Record<ModeKey, StaticImageData> = { quickMatch: vsPlayer, vsBot, createRoom, roomBrowser: openRoom };
```

`<Section id="modes" title={t.modes.title} subtitle={t.modes.subtitle}>` with a responsive grid of `MODE_KEYS.map(key => …)` cards: `<Image src={CARD_ART[key]} alt="" …>`, `<h3>{modes[key].title}</h3>`, `<p>{modes[key].desc}</p>`, `<a href={APP_URL}>{t.modes.playCta}</a>` — every card links to the app root (spec §9.1.3).

- [ ] **Step 6: `SiteFooter.tsx`** — `<footer>` with links: `t.footer.whitepaper` → `WHITEPAPER_URL`, `t.footer.github` → `GITHUB_URL`, `t.footer.explorer` → `EXPLORER_URL`, Launch App → `APP_URL`, `<LocaleSwitcher />`; `<p>{t.footer.disclaimer}</p>`; `<p>{t.footer.copyright.replace("{year}", String(new Date().getFullYear()))}</p>`.

- [ ] **Step 7: Wire into layout/page, build, eyeball**

Layout: `<SiteHeader locale={locale} />` → `{children}` → `<SiteFooter locale={locale} />`. Page: `<main id="content">` → `<Hero>` → `<HowToPlay>` → `<Modes>` → remaining placeholders (skills, social, onchain). Build with the env vars and run `next start`; fetch `/en` and `/ko` and confirm the header links, `data-testid="launch-app"` href, both switcher links with `hrefLang`, and the mode cards render (grep the HTML). Confirm `grep -rn '"use client"' apps/landing/src` is empty.

- [ ] **Step 8: Gate and commit**

```bash
git add apps/landing
git commit -m "feat(landing): header, hero, how-to-play, modes, footer, locale switcher"
```

---

### Task 5: Skills, Social & live-ops, On-chain sections

**Files:**
- Create: `apps/landing/src/components/Skills.tsx`, `Social.tsx`, `OnChain.tsx`, `apps/landing/src/lib/contracts.ts`, `apps/landing/src/lib/contracts.test.ts`
- Modify: `apps/landing/src/app/[locale]/page.tsx` (replace the last three placeholders)

**Interfaces:**
- Consumes: `SKILL_EFFECT_TYPES`, `skillsVocabulary` from `@thebingofi/i18n`; `SkillArt` from `@thebingofi/ui`; `giwaSepolia`, `DEFAULT_CHAIN_ID` and the deployment accessor exported by `@thebingofi/chain` (read `packages/chain/src/index.ts` — use `getDeployment(DEFAULT_CHAIN_ID)` if exported, else `deployment91342`); `appPath`, `explorerAddressUrl`.
- Produces: `contractRows(): ReadonlyArray<{ name: string; address: `0x${string}`; explorerUrl: string }>` in `lib/contracts.ts`, ordered `SkillRegistry`, `SkillFactory`, `SkillCollection`, `Marketplace`.

- [ ] **Step 1: Failing test for `contracts.ts`**

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { contractRows } from "./contracts.ts";

test("contract rows list the four GIWA Sepolia contracts in catalog order with explorer links", () => {
  const rows = contractRows();
  assert.deepEqual(
    rows.map((r) => r.name),
    ["SkillRegistry", "SkillFactory", "SkillCollection", "Marketplace"],
  );
  for (const row of rows) {
    assert.match(row.address, /^0x[0-9a-fA-F]{40}$/);
    assert.equal(row.explorerUrl, `https://sepolia-explorer.giwa.io/address/${row.address}`);
  }
});
```

- [ ] **Step 2: Implement `contracts.ts`**, run the test → passing (14 total).

- [ ] **Step 3: `Skills.tsx`** — `<Section id="skills" title subtitle>`: grid of `SKILL_EFFECT_TYPES.map(type => …)` cards: `<SkillArt effectType={type} … />` (check `SkillArtProps` for the prop name), `<h3>{skills[type].name}</h3>` (Latin in both locales), `<p>{skills[type].effect}</p>`, `<p><span>{t.skills.counterLabel}:</span> {skills[type].counter}</p>`, `<p>{t.skills.chargeNote}</p>`. Below the grid: `<p>{t.skills.loadoutNote}</p>`.

- [ ] **Step 4: `Social.tsx`** — `<Section id="social" …>`: five tiles from `t.social.tiles` with deep links: daily → `appPath("/daily")`, quests → `appPath("/quests")`, plaza → `appPath("/plaza")`, market → `appPath("/market")`, profiles → `appPath(`/profile/${deployment.treasury}`)` (the platform treasury's public profile as the showcase). Each tile: `<h3>`, `<p>`, `<a>{t.social.openInApp}</a>`.

- [ ] **Step 5: `OnChain.tsx`** — `<Section id="onchain" …>`: `<p>{t.onchain.body}</p>`; facts `<dl>`: network (`t.onchain.facts.networkValue`), chain id (`String(giwaSepolia.id)` → "91342"), block time; `<h3>{t.onchain.contractsTitle}</h3>` + `<table>` with `<caption class="sr-only">`, `<th scope="col">` name/address columns, rows from `contractRows()` — address in `font-mono`, link `<a href={row.explorerUrl} target="_blank" rel="noopener noreferrer">{t.onchain.viewOnExplorer}</a>`; `<p>{t.onchain.mainnetNote}</p>`. The table scrolls horizontally inside `overflow-x-auto` on narrow screens.

- [ ] **Step 6: Build, verify, commit**

Build + `next start`; `curl -s http://localhost:3002/en | grep -c 'sepolia-explorer.giwa.io/address/'` → 4; ko page shows Latin skill names; no `"use client"`.

```bash
git add apps/landing
git commit -m "feat(landing): skills, community, and on-chain sections"
```

---

### Task 6: Playwright smoke suite and CI job

**Files:**
- Create: `apps/landing/playwright.config.ts`, `apps/landing/e2e/landing.spec.ts`
- Modify: `apps/landing/package.json` (`@playwright/test` devDependency, `test:e2e` script), `.github/workflows/ci.yml` (new `landing-e2e` job), `.gitignore` (`apps/landing/test-results/`, `apps/landing/playwright-report/`), `apps/landing/README.md` (how to run e2e)

**Interfaces:**
- Consumes: the built app (`next start --port 3002`), `NEXT_PUBLIC_APP_URL`/`NEXT_PUBLIC_SITE_URL` as used at build time.

- [ ] **Step 1: Install**

`pnpm --filter @thebingofi/landing add -D @playwright/test` (record the resolved version in the report; pin it exactly in `package.json`). `pnpm --filter @thebingofi/landing exec playwright install chromium`.

- [ ] **Step 2: `playwright.config.ts`**

```ts
import { defineConfig, devices } from "@playwright/test";

const PORT = 3002;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: BASE_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The suite runs against the production build (proxy + redirects need a server).
    command: "pnpm start",
    url: `${BASE_URL}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
```

`package.json`: `"test:e2e": "playwright test"`. The `test:e2e` script is intentionally NOT part of the turbo `test` task (needs a build and a browser).

- [ ] **Step 3: `e2e/landing.spec.ts`** — write every case below; assertions use the same env fallbacks as the app (`const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"`, `SITE_URL` likewise):

1. `/en` renders: status 200, `html[lang="en"]`, `h1` text equals the English `hero.headline`, sections `#how-to-play #modes #skills #social #onchain` visible, `[data-testid="launch-app"]` href `=== APP_URL`.
2. `/ko` renders: `html[lang="ko"]`, `h1` equals the Korean headline, same sections, skill card names still Latin (`Wild Daub` visible).
3. Locale negotiation on `/` (use `request.get("/", { headers: { "accept-language": "ko-KR,ko;q=0.9" }, maxRedirects: 0 })`): status 307, `location` ends with `/ko`; `en-US` → `/en`; no header → `/en`.
4. Cookie wins: `request.get("/", { headers: { cookie: "NEXT_LOCALE=ko", "accept-language": "en-US" }, maxRedirects: 0 })` → `/ko`.
5. Visiting `/ko` sets `NEXT_LOCALE=ko` (`context.cookies()` after `page.goto("/ko")`).
6. Old app paths redirect with the query: `/play?code=ABCD` → `${APP_URL}/play?code=ABCD` (307); `/profile/0xabc?tab=skills` → `${APP_URL}/profile/0xabc?tab=skills`; `/market`, `/daily`, `/quests`, `/plaza` each → `${APP_URL}<path>`.
7. SEO on `/en`: `link[rel="canonical"]` href `=== ${SITE_URL}/en`; `link[rel="alternate"][hreflang="ko"]` `=== ${SITE_URL}/ko`; `hreflang="x-default"` `=== ${SITE_URL}/en`; `meta[property="og:image"]` content starts with `SITE_URL`; `meta[property="og:locale"]` `en_US`; on `/ko` canonical is `${SITE_URL}/ko` and `og:locale` `ko_KR`.
8. `/sitemap.xml` contains both `${SITE_URL}/en` and `${SITE_URL}/ko`; `/robots.txt` contains `Sitemap: ${SITE_URL}/sitemap.xml`.
9. `/en/opengraph-image` → 200 with `content-type` starting `image/png`.
10. `/en/does-not-exist` → 404 and the page contains "Page not found".
11. Locale switcher: on `/en`, the link with `hreflang="ko"` points to `/ko`; clicking it lands on `/ko` with `html[lang="ko"]`.
12. Contract table: four explorer links matching `https://sepolia-explorer.giwa.io/address/0x`.

- [ ] **Step 4: Run locally**

`NEXT_PUBLIC_APP_URL=http://localhost:3000 NEXT_PUBLIC_SITE_URL=http://localhost:3002 pnpm --filter @thebingofi/landing build && pnpm --filter @thebingofi/landing test:e2e` → all passing. Paste the summary line in the report.

- [ ] **Step 5: CI job**

Append to `.github/workflows/ci.yml`:

```yaml
  landing-e2e:
    name: landing e2e
    runs-on: ubuntu-latest
    timeout-minutes: 20
    env:
      CI: true
      NEXT_PUBLIC_APP_URL: https://app.thebingofi.xyz
      NEXT_PUBLIC_SITE_URL: https://thebingofi.xyz
      TURBO_TOKEN: ${{ secrets.TURBO_TOKEN }}
      TURBO_TEAM: ${{ vars.TURBO_TEAM }}
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .node-version
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm turbo run build --filter=@thebingofi/landing
      - run: pnpm --filter @thebingofi/landing exec playwright install --with-deps chromium
      - run: pnpm --filter @thebingofi/landing test:e2e
      - uses: actions/upload-artifact@v4
        if: failure()
        with:
          name: landing-playwright-report
          path: apps/landing/playwright-report
          retention-days: 7
```

Because the e2e assertions derive `APP_URL`/`SITE_URL` from the same env the build used, the production values above work in CI (redirect targets and canonical URLs are asserted against those constants, not fetched).

- [ ] **Step 6: Gate and commit**

`pnpm turbo run lint typecheck test build --continue` (27 tasks), `pnpm format:check`.

```bash
git add apps/landing .github/workflows/ci.yml .gitignore pnpm-lock.yaml
git commit -m "test(landing): Playwright smoke suite and CI job"
```

---

### Task 7: Game-app header link to the landing site; documentation

**Files:**
- Modify: `apps/web/src/components/Header.tsx` (logo `href` → `process.env.NEXT_PUBLIC_LANDING_URL ?? "/"`; an absolute URL renders as `<a href>`, the fallback stays a `<Link href="/">`), `apps/web/.env.example` (add `NEXT_PUBLIC_LANDING_URL=http://localhost:3002` with a comment), `DEPLOYMENT.md` (env matrix row now "read by the header"; landing local-dev + e2e commands; Vercel project checklist unchanged), `README.md` (repository layout: drop the `[Phase 3]` tag; Develop section lists port 3002; Verify section mentions `pnpm --filter @thebingofi/landing test:e2e`), `apps/landing/README.md` (complete: purpose, routes, env, dev/build/start, unit tests, e2e, structure tree, how copy is organised, Korean policy pointer to the spec)

**Interfaces:** none new.

- [ ] **Step 1: Header link** — read `Header.tsx`, implement, run `pnpm --filter @thebingofi/web typecheck lint`. Confirm `turbo.json` already lists `NEXT_PUBLIC_LANDING_URL` in `@thebingofi/web#build.env` (it does).
- [ ] **Step 2: Docs** — English only; keep `DEPLOYMENT.md`'s existing structure.
- [ ] **Step 3: Gate and commit**

```bash
git add apps/web/src/components/Header.tsx apps/web/.env.example DEPLOYMENT.md README.md apps/landing/README.md
git commit -m "feat(web): header logo links to the landing site; Phase 3 docs"
```

---

### Task 8: Phase 3 acceptance

**Steps:**
1. `pnpm install --frozen-lockfile` (no drift); `pnpm turbo run lint typecheck test build --continue` — record the task count (27) and per-package totals (landing unit tests expected 14; others unchanged); `pnpm format:check`; `pnpm test:contracts` (52).
2. Build guard: `NEXT_PUBLIC_APP_URL= NEXT_PUBLIC_SITE_URL= pnpm --filter @thebingofi/landing build` fails with the `NEXT_PUBLIC_APP_URL is required …` message (paste it).
3. e2e: build with local env values, `pnpm --filter @thebingofi/landing test:e2e` → all passing (paste the summary).
4. Lighthouse: with the built app served on 3002, run `npx --yes lighthouse http://localhost:3002/en --only-categories=seo,accessibility,best-practices --chrome-flags="--headless=new" --output=json --output-path=./lighthouse-en.json --quiet` (set `CHROME_PATH` to Playwright's chromium binary if no Chrome is installed: `node -e "console.log(require('@playwright/test').chromium.executablePath())"` from `apps/landing`), same for `/ko`. Record SEO and accessibility scores for both — target ≥ 95 each (spec §16 Phase 3). If a score is below target, fix-forward the specific audit items (alt text, contrast, link names, meta) in one small commit and re-run. Do not commit the JSON.
5. Language sweep: `grep -rn "\"use client\"" apps/landing/src` empty; `node -e` one-liner or grep for Indonesian function words (`yang|untuk|dengan|tidak|belum|sudah|pemain|papan`) across `apps/landing` — empty.
6. Spec §16 Phase 3 bullets, each with PASS + evidence: `/en`, `/ko` static (route table ● markers); Lighthouse SEO/accessibility ≥ 95 both locales; hreflang/canonical/OG verified (e2e cases 7–9); redirects verified with query preservation (e2e case 6); `NEXT_PUBLIC_APP_URL` unset fails the build with a clear message (step 2). "Landing preview deploy" is a Vercel action for the user (project `thebingofi-landing` does not exist yet) — report it as USER ACTION, not PASS.
7. No commit unless fixes were needed; report.

---

## Self-review against the spec

- §8.3 routes/proxy/metadata/dictionaries → Tasks 2–3. §9.1 seven sections → Tasks 4–5 (Hero/How/Modes/Footer; Skills/Social/On-chain). §9.2 env + build failure → Task 1 (`next.config.ts` phase guard) + Task 8 step 2. §9.3 redirects → Task 1, verified Task 3 step 6 and Task 6 case 6.
- §10 "Header logo links to the landing site" → Task 7. §12.1 Vercel project settings are user actions (documented in `DEPLOYMENT.md`, not automated). §13 CI landing Playwright job → Task 6. §15 landing test row (parity + smoke cases) → Tasks 2, 6.
- Deviations to state in the PR: `Translated<T>` and a `./locale` subpath move into `@thebingofi/i18n` (Task 1); the e2e suite asserts redirect/canonical targets from build-time env constants rather than following redirects cross-origin; `not-found` is bilingual static because a not-found boundary cannot read the locale param without a client component.
