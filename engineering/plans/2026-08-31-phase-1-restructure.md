# Phase 1 — Monorepo Restructure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the repository to `apps/*` + `packages/*` with Turborepo, extract `engine`, `protocol`, `chain`, `ui`, `i18n`, `config` packages, bundle the server for production, and add CI — with **zero behaviour change** (all 264 server-side tests still pass, both deployables still build).

**Architecture:** Packages export TypeScript source ("just-in-time"); Next consumes them via `transpilePackages`, Node consumes them via native type stripping in dev, and the server is bundled with `tsup` for production. Apps depend only on `@thebingofi/*` packages, never on each other or on relative paths outside their directory (enforced by ESLint). `contracts/export-artifacts.sh` generates the typed ABI + deployment modules in `packages/chain`.

**Tech Stack:** pnpm 10.33.2 workspaces, Turborepo 2.10.12, TypeScript 5.9.3, Node 24, Next.js 16.2.12, Tailwind 4.3.3, tsup 8.5.1, ESLint 9.39.5 + eslint-plugin-import-x 4.17.1, Prettier 3.9.6, Foundry.

**Spec:** `engineering/specs/2026-08-31-monorepo-fe-split-design.md` (§4–§6, §12–§13, §16 Phase 1).

## Global Constraints

- Node `>=24` (`.node-version` = `24`), pnpm pinned via `"packageManager": "pnpm@10.33.2"`.
- TypeScript `^5.9.3` everywhere (NOT 7.x). ESLint `^9.39.5` (NOT 10.x). `@types/node` `^24.13.3`.
- Every package/app `tsconfig.json` extends a preset from `packages/config/tsconfig/`. Presets set `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`.
- Package `exports` point at `src/*.ts`. Relative imports inside packages and the server use explicit `.ts` extensions.
- No import may reach outside its own package/app directory; no app imports another app. Package names `@thebingofi/web` and `@thebingofi/server` are unchanged.
- Zero behaviour change in this phase: no protocol edits, no string edits, `LOCALES` stays `["id", "en"]` until Phase 2.
- New code, comments, commit messages, and docs written in this phase are English. Existing Indonesian text is left for Phase 4 unless a line is being rewritten anyway.
- Commit after every task with the trailer lines:
  ```
  Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P
  ```
- Run all commands from the repository root unless a step says otherwise. Do not use `cd` in compound commands; use `pnpm --filter` or absolute paths.
- Never run `pnpm install` with `--no-frozen-lockfile` in CI; locally, `pnpm install` regenerates the lockfile and the lockfile IS committed.

## File structure after this phase

```
apps/server/            (was server/)   src/{api,chain,db,identity,plaza,realtime}, src/index.ts, tsup.config.ts, API.md
apps/web/               (was web/)      unchanged internally except imports, next.config.ts, tsconfig, eslint
packages/config/        tsconfig/{base,node,nextjs,react-library}.json, eslint/{base,node,next}.js, prettier.config.js
packages/engine/        src/engine/*, src/bot/*, src/daily/*, src/quest/*, src/index.ts  (moved from server/src)
packages/protocol/      src/{index,protocol,views,plaza,leaderboard,room}.ts             (types only)
packages/chain/         abi/*.ts + deployments/*.ts (generated), src/{index,chain,deployments,helpers}.ts, test
packages/ui/            styles/theme.css, assets/**, src/{index,Logo,SkillArt}.tsx
packages/i18n/          src/{index,locale,store,react}.ts, test
contracts/export-artifacts.sh  (renamed from export-abi.sh; now writes into packages/chain)
turbo.json, pnpm-workspace.yaml, package.json, .node-version, prettier.config.js, .prettierignore, .editorconfig
.github/workflows/{ci,contracts}.yml, .github/dependabot.yml
railway.json, .railwayignore, DEPLOYMENT.md
```

---

### Task 1: Workspace foundation (pnpm + Turborepo + Node pin) and baseline capture

**Files:**
- Modify: `package.json` (root)
- Modify: `pnpm-workspace.yaml`
- Create: `turbo.json`, `.node-version`, `.editorconfig`
- Modify: `.gitignore`

**Interfaces:**
- Produces: root scripts `pnpm build|lint|typecheck|test|dev` (turbo), workspace globs `apps/*`, `packages/*` (plus `server`, `web` until Tasks 8–9 remove them).

- [ ] **Step 1: Capture the baseline that later tasks must reproduce**

```bash
pnpm --filter @thebingofi/server test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)' > /tmp/bingofi-baseline-server-tests.txt
cat /tmp/bingofi-baseline-server-tests.txt
```
Expected: `tests 266`, `pass 264`, `fail 0`, `skipped 2`.

```bash
pnpm --filter @thebingofi/web build 2>&1 | grep -E '^\s*[├└┌│]|^\s*(ƒ|○|●) ' > /tmp/bingofi-baseline-web-routes.txt
cat /tmp/bingofi-baseline-web-routes.txt
```
Expected: a route table listing `/`, `/daily`, `/market`, `/play`, `/plaza`, `/profile/[address]`, `/quests` (plus `/_not-found`, icons). Keep this file; Task 9 diffs against it.

- [ ] **Step 2: Write the root `package.json`**

Replace the file with:

```json
{
  "name": "thebingofi",
  "private": true,
  "packageManager": "pnpm@10.33.2",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "build": "turbo run build",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck",
    "test": "turbo run test",
    "dev": "turbo run dev --filter=@thebingofi/web --filter=@thebingofi/server",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "test:contracts": "forge test --root contracts"
  },
  "devDependencies": {
    "prettier": "^3.9.6",
    "turbo": "^2.10.12"
  }
}
```

- [ ] **Step 3: Write `pnpm-workspace.yaml` (transitional: old dirs stay until Tasks 8–9)**

```yaml
packages:
  - apps/*
  - packages/*
  - server
  - web

ignoredBuiltDependencies:
  - sharp
  - unrs-resolver
```

- [ ] **Step 4: Write `turbo.json`**

```json
{
  "$schema": "https://turbo.build/schema.json",
  "ui": "tui",
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": [".next/**", "!.next/cache/**", "dist/**"]
    },
    "typecheck": {
      "dependsOn": ["^typecheck"]
    },
    "lint": {},
    "test": {},
    "dev": {
      "cache": false,
      "persistent": true
    },
    "@thebingofi/web#build": {
      "dependsOn": ["^build"],
      "outputs": [".next/**", "!.next/cache/**"],
      "env": [
        "NEXT_PUBLIC_SERVER_URL",
        "NEXT_PUBLIC_RPC_URL",
        "NEXT_PUBLIC_REGISTRY_ADDRESS",
        "NEXT_PUBLIC_FACTORY_ADDRESS",
        "NEXT_PUBLIC_COLLECTION_ADDRESS",
        "NEXT_PUBLIC_MARKETPLACE_ADDRESS",
        "NEXT_PUBLIC_LANDING_URL"
      ]
    },
    "@thebingofi/server#test": {
      "env": ["RUN_CHAIN_TESTS", "RUN_DB_TESTS", "DATABASE_URL"]
    }
  }
}
```

- [ ] **Step 5: Add `.node-version`, `.editorconfig`, update `.gitignore`**

`.node-version`:
```
24
```

`.editorconfig`:
```ini
root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
indent_style = space
indent_size = 2
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false

[*.sol]
indent_size = 4
```

In `.gitignore`, replace the `# next` block:
```
# next
web/.next/
web/out/
```
with:
```
# next / build output (any app or package)
.next/
out/
dist/
.turbo/
next-env.d.ts
*.tsbuildinfo
```

- [ ] **Step 6: Install and verify turbo runs the existing server tests**

```bash
pnpm install
pnpm turbo --version
pnpm turbo run test --filter=@thebingofi/server
```
Expected: `2.10.12`; the server suite prints `pass 264`, `fail 0`.

- [ ] **Step 7: Commit**

```bash
git add package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json .node-version .editorconfig .gitignore
git commit -m "chore: workspace foundation — Turborepo, pnpm pin, Node 24, editorconfig

Adds turbo.json with build/typecheck/lint/test/dev tasks and per-app env
declarations, pins pnpm via packageManager, and widens pnpm-workspace to
apps/* and packages/* (server/ and web/ stay listed until they move).

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 2: `@thebingofi/config` — shared tsconfig, ESLint, Prettier presets

**Files:**
- Create: `packages/config/package.json`, `packages/config/tsconfig/base.json`, `packages/config/tsconfig/node.json`, `packages/config/tsconfig/nextjs.json`, `packages/config/tsconfig/react-library.json`, `packages/config/eslint/base.js`, `packages/config/eslint/node.js`, `packages/config/eslint/next.js`, `packages/config/prettier.config.js`, `packages/config/README.md`
- Create: `prettier.config.js`, `.prettierignore` (root)

**Interfaces:**
- Produces: `"extends": "@thebingofi/config/tsconfig/<preset>.json"`; `import { baseConfig } from "@thebingofi/config/eslint/base.js"`, `nodeConfig` from `eslint/node.js`, `nextConfig` from `eslint/next.js`; each is an array of flat-config objects.

- [ ] **Step 1: Create the package manifest**

`packages/config/package.json`:
```json
{
  "name": "@thebingofi/config",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Shared TypeScript, ESLint, and Prettier presets for the TheBingoFi monorepo.",
  "files": ["tsconfig", "eslint", "prettier.config.js"],
  "dependencies": {
    "@eslint/js": "^9.39.5",
    "eslint-config-next": "16.2.12",
    "eslint-plugin-import-x": "^4.17.1",
    "globals": "^16.0.0",
    "typescript-eslint": "^8.68.0"
  },
  "peerDependencies": {
    "eslint": "^9.39.5",
    "prettier": "^3.9.6",
    "typescript": "^5.9.3"
  }
}
```
(No `exports` field on purpose: consumers reference files by path — `@thebingofi/config/tsconfig/base.json` — which Node resolution allows only when `exports` is absent.)

- [ ] **Step 2: Write the tsconfig presets**

`packages/config/tsconfig/base.json`:
```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "noEmit": true
  }
}
```

`packages/config/tsconfig/node.json`:
```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "extends": "./base.json",
  "compilerOptions": {
    "target": "es2022",
    "lib": ["es2023"],
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "allowImportingTsExtensions": true,
    "types": ["node"]
  }
}
```

`packages/config/tsconfig/nextjs.json`:
```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "extends": "./base.json",
  "compilerOptions": {
    "target": "ES2020",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "jsx": "react-jsx",
    "incremental": true,
    "plugins": [{ "name": "next" }]
  }
}
```

`packages/config/tsconfig/react-library.json`:
```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "extends": "./base.json",
  "compilerOptions": {
    "target": "ES2020",
    "lib": ["dom", "dom.iterable", "esnext"],
    "module": "esnext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "jsx": "react-jsx"
  }
}
```

- [ ] **Step 3: Write the ESLint presets**

`packages/config/eslint/base.js`:
```js
import js from "@eslint/js";
import { createNodeResolver, flatConfigs as importX } from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

/**
 * Dependency-boundary rules shared by every workspace (spec §4.2):
 *  - no relative import may cross into another package/app directory;
 *  - no workspace may import an app package.
 */
export const boundaryRules = {
  "import-x/no-relative-packages": "error",
  "no-restricted-imports": [
    "error",
    {
      paths: [
        { name: "@thebingofi/web", message: "Apps must not import other apps (spec §4.2)." },
        { name: "@thebingofi/landing", message: "Apps must not import other apps (spec §4.2)." },
        { name: "@thebingofi/server", message: "Apps must not import other apps (spec §4.2)." },
      ],
      patterns: [
        { group: ["@thebingofi/web/*", "@thebingofi/landing/*", "@thebingofi/server/*"], message: "Apps must not import other apps (spec §4.2)." },
      ],
    },
  ],
};

export const baseConfig = tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  importX.recommended,
  importX.typescript,
  {
    settings: {
      "import-x/resolver-next": [createNodeResolver({ extensions: [".ts", ".tsx", ".mts", ".js", ".mjs", ".json"] })],
    },
    rules: {
      ...boundaryRules,
      // TypeScript already checks these; the plugin's versions are slow and duplicate tsc errors.
      "import-x/no-unresolved": "off",
      "import-x/named": "off",
      "import-x/namespace": "off",
      "import-x/default": "off",
      "import-x/no-named-as-default-member": "off",
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports", fixStyle: "inline-type-imports" }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/.next/**", "**/.turbo/**", "**/coverage/**"],
  },
);
```

`packages/config/eslint/node.js`:
```js
import globals from "globals";
import { baseConfig } from "./base.js";

export const nodeConfig = [
  ...baseConfig,
  {
    languageOptions: {
      globals: { ...globals.node },
      ecmaVersion: 2023,
      sourceType: "module",
    },
  },
];
```

`packages/config/eslint/next.js`:
```js
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";
import { createNodeResolver, flatConfigs as importX } from "eslint-plugin-import-x";
import { boundaryRules } from "./base.js";

export const nextConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  importX.recommended,
  importX.typescript,
  {
    settings: {
      "import-x/resolver-next": [createNodeResolver({ extensions: [".ts", ".tsx", ".mts", ".js", ".mjs", ".json"] })],
    },
    rules: {
      ...boundaryRules,
      "import-x/no-unresolved": "off",
      "import-x/named": "off",
      "import-x/namespace": "off",
      "import-x/default": "off",
      "import-x/no-named-as-default-member": "off",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
```

- [ ] **Step 4: Write the Prettier config and root wiring**

`packages/config/prettier.config.js`:
```js
/** @type {import("prettier").Config} */
const config = {
  printWidth: 120,
  singleQuote: false,
  trailingComma: "all",
  semi: true,
  tabWidth: 2,
  proseWrap: "preserve",
};

export default config;
```

Root `prettier.config.js`:
```js
export { default } from "@thebingofi/config/prettier.config.js";
```

Root `.prettierignore`:
```
node_modules
pnpm-lock.yaml
.next
.turbo
dist
out
coverage
contracts/lib
contracts/out
contracts/cache
contracts/broadcast
video/public
video/out
video/node_modules
packages/chain/abi
packages/chain/deployments
docs
*.md
*.mdx
*.pptx
*.webp
*.png
*.svg
```
(Markdown is excluded because Phase 4 rewrites it; `docs/` is Mintlify's; generated chain artifacts are excluded so the generator does not have to run Prettier.)

- [ ] **Step 5: Write `packages/config/README.md`**

```md
# @thebingofi/config

Shared presets. Reference files by path — this package deliberately has no `exports` map.

| Use | Reference |
| --- | --- |
| Node package / server | `"extends": "@thebingofi/config/tsconfig/node.json"` |
| Next.js app | `"extends": "@thebingofi/config/tsconfig/nextjs.json"` |
| React library (`packages/ui`) | `"extends": "@thebingofi/config/tsconfig/react-library.json"` |
| ESLint, Node | `import { nodeConfig } from "@thebingofi/config/eslint/node.js"` |
| ESLint, Next.js | `import { nextConfig } from "@thebingofi/config/eslint/next.js"` |
| Prettier | root `prettier.config.js` re-exports `prettier.config.js` from here |

Every preset enforces `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly` (so packages can be
flipped from source exports to compiled output without code changes), and `verbatimModuleSyntax`.
The ESLint presets carry the dependency-boundary rules from the design spec §4.2.
```

- [ ] **Step 6: Install, add root devDependency on the config package, verify the presets load**

```bash
pnpm add -w -D "@thebingofi/config@workspace:*" eslint@^9.39.5
pnpm install
node --input-type=module -e "import('@thebingofi/config/eslint/node.js').then(m => console.log(Array.isArray(m.nodeConfig) ? 'node ok' : 'bad'))"
node --input-type=module -e "import('@thebingofi/config/eslint/next.js').then(m => console.log(Array.isArray(m.nextConfig) ? 'next ok' : 'bad'))"
node -e "for (const f of ['base','node','nextjs','react-library']) JSON.parse(require('fs').readFileSync('packages/config/tsconfig/'+f+'.json','utf8')); console.log('tsconfig ok')"
pnpm exec prettier --check turbo.json package.json
```
Expected: `node ok`, `next ok`, `tsconfig ok`, and Prettier reports the two files as formatted (if not, run `pnpm exec prettier --write turbo.json package.json`).

- [ ] **Step 7: Commit**

```bash
git add packages/config package.json pnpm-lock.yaml prettier.config.js .prettierignore
git commit -m "chore(config): shared tsconfig, ESLint, and Prettier presets

Adds @thebingofi/config with strict TypeScript presets (erasableSyntaxOnly,
noUncheckedIndexedAccess, verbatimModuleSyntax), ESLint flat configs for
Node and Next.js carrying the dependency-boundary rules from the design
spec, and the Prettier config re-exported at the repo root.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 3: `@thebingofi/engine` — extract game rules, bot, daily, quest from the server

**Files:**
- Move: `server/src/engine/*` → `packages/engine/src/engine/*`; `server/src/bot/*` → `packages/engine/src/bot/*`; `server/src/daily/*` → `packages/engine/src/daily/*`; `server/src/quest/*` → `packages/engine/src/quest/*`
- Create: `packages/engine/package.json`, `packages/engine/tsconfig.json`, `packages/engine/eslint.config.js`, `packages/engine/src/index.ts`, `packages/engine/README.md`
- Modify: `server/package.json` (add dependency, drop `./engine` export), `server/src/index.ts`, `server/src/realtime/{rooms,server,views,realtime.test}.ts`, `server/src/api/{http,http.test,questStore,protocol}.ts`, `server/src/plaza/{plaza,plaza.test}.ts`, `server/src/db/db.test.ts`
- Modify: `web/package.json`, and every `web/src/**` file importing `@thebingofi/server/engine`

**Interfaces:**
- Produces: `@thebingofi/engine` (`.` → board/lines/match/skills, `./bot`, `./daily`, `./quest`). Import names are unchanged: `validateBoard`, `markedCellsFor`, `createMatch`, `callNumber`, `useSkill`, `respondToSkill`, `WILD_DAUB`…`NULLIFY`, `BOARD_SIZE`, `MIN_PLAYERS`, `MAX_PLAYERS`, `pickCall`, `arrangeBoard`, `isBotPlayerId`, `MIN_BOT_LEVEL`, `MAX_BOT_LEVEL`, `playChallenge`, `challengeNumber`, `shareCard`, `applyEvent`, `exampleQuests`, `eventsFromCall`, `periodKeyFor`, and the types `Board`, `MatchState`, `MatchPlayer`, `SkillArgs`, `SkillInstance`, `PendingSkill`, `ChallengeResult`, `QuestDef`, `QuestProgress`, `GameEvent`, `Rng`.

- [ ] **Step 1: Move the source directories with `git mv` (keeps the intra-package relative imports valid)**

```bash
mkdir -p packages/engine/src
git mv server/src/engine packages/engine/src/engine
git mv server/src/bot packages/engine/src/bot
git mv server/src/daily packages/engine/src/daily
git mv server/src/quest packages/engine/src/quest
```
The moved files import each other as `../engine/board.ts`, `./challenge.ts`, etc. — those paths are unchanged because the four directories keep their relative positions.

- [ ] **Step 2: Create the package files**

`packages/engine/package.json`:
```json
{
  "name": "@thebingofi/engine",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Pure TheBingoFi game rules: board, lines, turn-based match, skills, bot AI, daily challenge, quest engine. No I/O, no dependencies.",
  "exports": {
    ".": "./src/index.ts",
    "./bot": "./src/bot/bot.ts",
    "./daily": "./src/daily/index.ts",
    "./quest": "./src/quest/index.ts"
  },
  "scripts": {
    "test": "node --test",
    "typecheck": "tsc --noEmit",
    "lint": "eslint ."
  },
  "devDependencies": {
    "@thebingofi/config": "workspace:*",
    "@types/node": "^24.13.3",
    "eslint": "^9.39.5",
    "typescript": "^5.9.3"
  }
}
```

`packages/engine/tsconfig.json`:
```json
{
  "extends": "@thebingofi/config/tsconfig/node.json",
  "include": ["src"]
}
```

`packages/engine/eslint.config.js`:
```js
import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default nodeConfig;
```

`packages/engine/src/index.ts`:
```ts
export * from "./engine/index.ts";
```

`packages/engine/README.md`:
```md
# @thebingofi/engine

Pure, dependency-free TypeScript: the authoritative bingo rules and the helpers built on them.
Every function is a pure transformation over plain immutable values; nothing here performs I/O.

| Export | Contents |
| --- | --- |
| `@thebingofi/engine` | `board.ts` (5×5 board, validation), `lines.ts` (12 winning lines, skill-aware marking), `match.ts` (turn-based match state machine, win detection), `skills.ts` (Wild Daub, Double Call, Ghost Call, Cell Swap, Nullify) |
| `@thebingofi/engine/bot` | VS Bot AI, 10 epsilon-greedy difficulty levels, sees only public information |
| `@thebingofi/engine/daily` | Daily Challenge: seeded call sequence, solo simulation, scoring |
| `@thebingofi/engine/quest` | Data-driven quest evaluation over `GameEvent`s derived from match transitions |

Tests: `pnpm --filter @thebingofi/engine test` (`node --test`, colocated `*.test.ts`).
Consumed by `apps/server` (authoritative execution) and `apps/web` (board validation, cell marking, constants).
```

- [ ] **Step 3: Repoint the server to the package**

`server/package.json`: remove the `"./engine": "./src/engine/index.ts"` line from `exports`, and add `"@thebingofi/engine": "workspace:*"` to `dependencies`.

Apply these exact import rewrites (each `old` → `new`; keep everything else on the line):

| File | Old | New |
| --- | --- | --- |
| `server/src/index.ts:22` | `from "./engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/index.ts:25-27` | `export * from "./engine/index.ts";` `export * from "./daily/index.ts";` `export * from "./quest/index.ts";` | delete these three lines (the server is not a library) |
| `server/src/realtime/rooms.ts:31` | `from "../bot/bot.ts"` | `from "@thebingofi/engine/bot"` |
| `server/src/realtime/rooms.ts:44` | `from "../engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/realtime/server.ts:49` | `from "../bot/bot.ts"` | `from "@thebingofi/engine/bot"` |
| `server/src/realtime/server.ts:50` | `from "../engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/realtime/server.ts:53` | `from "../quest/events.ts"` | `from "@thebingofi/engine/quest"` |
| `server/src/realtime/views.ts:9-10` | `from "../engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/realtime/realtime.test.ts:19` | `from "../engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/realtime/realtime.test.ts:20` | `from "../quest/index.ts"` | `from "@thebingofi/engine/quest"` |
| `server/src/api/http.ts:22` | `from "../daily/index.ts"` | `from "@thebingofi/engine/daily"` |
| `server/src/api/http.ts:23` | `from "../engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/api/http.ts:24` | `from "../quest/index.ts"` | `from "@thebingofi/engine/quest"` |
| `server/src/api/http.test.ts:15` | `from "../engine/index.ts"` | `from "@thebingofi/engine"` |
| `server/src/api/questStore.ts:34` | `from "../quest/index.ts"` | `from "@thebingofi/engine/quest"` |
| `server/src/api/protocol.ts:23` | `from "../engine/match.ts"` | `from "@thebingofi/engine"` |
| `server/src/api/protocol.ts:329` | `from "../daily/challenge.ts"` | `from "@thebingofi/engine/daily"` |
| `server/src/api/protocol.ts:339` | `from "../quest/quest.ts"` | `from "@thebingofi/engine/quest"` |
| `server/src/plaza/plaza.ts:70` | `from "../engine/board.ts"` | `from "@thebingofi/engine"` |
| `server/src/plaza/plaza.test.ts:15` | `from "../engine/board.ts"` | `from "@thebingofi/engine"` |
| `server/src/db/db.test.ts:29` | `from "../quest/events.ts"` | `from "@thebingofi/engine/quest"` |

Run this to confirm nothing still points at the moved directories:
```bash
grep -rn -e '"\.\./engine' -e '"\./engine' -e '"\.\./bot' -e '"\.\./daily' -e '"\./daily' -e '"\.\./quest' -e '"\./quest' server/src || echo "server clean"
```
Expected: `server clean`.

- [ ] **Step 4: Repoint the web app to the package**

`web/package.json`: add `"@thebingofi/engine": "workspace:*"` to `dependencies` (keep `@thebingofi/server` for now — Task 4 removes it).

```bash
grep -rl '@thebingofi/server/engine' web/src | xargs sed -i '' 's#@thebingofi/server/engine#@thebingofi/engine#g'
grep -rn '@thebingofi/server/engine' web/src || echo "web clean"
```
Expected: `web clean`. Files touched: `web/src/app/page.tsx`, `web/src/app/play/page.tsx`, `web/src/components/MatchBoard.tsx`, `web/src/hooks/useDraftBoard.ts`, `web/src/hooks/useRoom.ts`, `web/src/lib/matchShare.ts`.

`web/next.config.ts`: change `transpilePackages: ["@thebingofi/server"],` to `transpilePackages: ["@thebingofi/server", "@thebingofi/engine"],`.

- [ ] **Step 5: Install and run every affected check**

```bash
pnpm install
pnpm --filter @thebingofi/engine typecheck
pnpm --filter @thebingofi/engine lint
pnpm --filter @thebingofi/engine test 2>&1 | grep -E '^ℹ (tests|pass|fail)'
pnpm --filter @thebingofi/server typecheck
pnpm --filter @thebingofi/server test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)'
pnpm --filter @thebingofi/web exec tsc --noEmit
```
Expected: engine typecheck/lint clean; engine tests all pass (the 9 moved test files — board, lines, match, skills, bot, challenge, share, events, quest); server `fail 0`, `skipped 2`, and `pass` + engine `pass` together = 264; web tsc exit 0.

If the engine lint reports `@typescript-eslint/consistent-type-imports` or unused-var findings in moved files, fix them with `pnpm --filter @thebingofi/engine exec eslint . --fix` and re-run tests.

- [ ] **Step 6: Commit**

```bash
git add -A packages/engine server web pnpm-lock.yaml
git commit -m "refactor: extract @thebingofi/engine from the server

Moves the pure game rules (board, lines, match, skills), the bot AI, the
daily challenge, and the quest engine into packages/engine with their
tests. Server and web now import @thebingofi/engine; the server no longer
re-exports the engine as a library surface.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 4: `@thebingofi/protocol` — wire types out of the server

**Files:**
- Move: `server/src/api/protocol.ts` → `packages/protocol/src/protocol.ts`
- Create: `packages/protocol/package.json`, `tsconfig.json`, `eslint.config.js`, `src/index.ts`, `src/room.ts`, `src/views.ts`, `src/plaza.ts`, `src/leaderboard.ts`, `README.md`
- Modify: `server/src/realtime/views.ts` (types removed, builders keep), `server/src/realtime/rooms.ts` (import unions), `server/src/plaza/plaza.ts` (types removed), `server/src/api/dailyLeaderboard.ts` (type removed), `server/src/api/http.ts`, `server/src/realtime/server.ts`, `server/src/index.ts`, `server/package.json`
- Modify: `web/package.json`, `web/next.config.ts`, every `web/src/**` file importing `@thebingofi/server/protocol`

**Interfaces:**
- Produces: `@thebingofi/protocol` exporting everything today's `@thebingofi/server/protocol` exports, plus `RoomPhase`, `RoomMode`, `RoomVisibility`, `LeaderboardEntry`, `PlazaAttachment`, `PlazaMessage`, the view types, and the HTTP response types. Server view builders keep their names (`lobbyView`, `roomSummaryView`, `matchViewFor`) and now import their return types.

- [ ] **Step 1: Create the package skeleton**

`packages/protocol/package.json`:
```json
{
  "name": "@thebingofi/protocol",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Wire contract between @thebingofi/server and its clients: Socket.IO event maps, ack shapes, redacted view types, HTTP JSON response types. Types only.",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "test": "tsc --noEmit"
  },
  "dependencies": {
    "@thebingofi/engine": "workspace:*"
  },
  "devDependencies": {
    "@thebingofi/config": "workspace:*",
    "@types/node": "^24.13.3",
    "eslint": "^9.39.5",
    "typescript": "^5.9.3"
  }
}
```
(`test` runs the type check: a types-only package's test is that it compiles.)

`packages/protocol/tsconfig.json`:
```json
{
  "extends": "@thebingofi/config/tsconfig/node.json",
  "include": ["src"]
}
```

`packages/protocol/eslint.config.js`:
```js
import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default nodeConfig;
```

- [ ] **Step 2: Write the new type modules**

`packages/protocol/src/room.ts`:
```ts
/**
 * Room lifecycle enums as seen on the wire. The server's room module owns the
 * transitions; clients only ever read these values from LobbyView/RoomSummary.
 */
export type RoomPhase = "lobby" | "draft" | "playing" | "finished";

/** "casual" has no skill loadout; "standard" enables loadout:set. Fixed for a room's lifetime. */
export type RoomMode = "casual" | "standard";

/** "public" rooms are listed by room:list and matched by room:quick; "private" rooms are code-only. */
export type RoomVisibility = "public" | "private";
```

`packages/protocol/src/views.ts` — copy the six interfaces from `server/src/realtime/views.ts` verbatim (`LobbyPlayerView`, `LobbyView`, `RoomSummary`, `MatchPlayerPublicView`, `PendingSkillView`, `MyTurnArmedView`, `MatchView`) with their doc comments, changing only the imports at the top to:
```ts
import type { Board, SkillInstance } from "@thebingofi/engine";
import type { RoomMode, RoomPhase, RoomVisibility } from "./room.ts";
```
Do not copy the builder functions (`lobbyView`, `roomSummaryView`, `matchViewFor`) — they stay in the server.

`packages/protocol/src/plaza.ts` — copy `PlazaAttachment` and `PlazaMessage` from `server/src/plaza/plaza.ts` (lines 90–116 region) verbatim with their doc comments. No imports are needed.

`packages/protocol/src/leaderboard.ts`:
```ts
/** One row of GET /daily/leaderboard — best score for a nickname on a given day. */
export interface LeaderboardEntry {
  readonly nickname: string;
  readonly score: number;
  readonly callsToBingo: number;
}
```

- [ ] **Step 3: Move `protocol.ts` and fix its imports**

```bash
git mv server/src/api/protocol.ts packages/protocol/src/protocol.ts
```

In `packages/protocol/src/protocol.ts`:
- Replace lines 22–36 (the `import type {...} from "../realtime/views.ts"`, `import type { SkillArgs } from "@thebingofi/engine"`, `import type {...} from "../plaza/plaza.ts"`, and the two `export type {...}` re-export blocks) with:
  ```ts
  import type { SkillArgs } from "@thebingofi/engine";
  import type { LobbyView, MatchView, RoomSummary } from "./views.ts";
  import type { PlazaAttachment, PlazaMessage } from "./plaza.ts";
  ```
  (The re-exports move to `index.ts` below.)
- Replace the trailing imports (lines ~329–340):
  ```ts
  import type { ChallengeResult } from "@thebingofi/engine/daily";
  import type { LeaderboardEntry } from "./leaderboard.ts";

  export type { ChallengeResult, LeaderboardEntry };
  export type { QuestDef, QuestFilter, QuestProgress, QuestReward, QuestWindow } from "@thebingofi/engine/quest";
  ```
  (One `import` per line; `verbatimModuleSyntax` requires `import type` for type-only names, which these already are.)
- Update the header comment's first sentence to read: `Typed Socket.IO contract shared between apps/server and every client (import from "@thebingofi/protocol").` and change `realtime/views.ts` mentions to `./views.ts`.

`packages/protocol/src/index.ts`:
```ts
export type * from "./protocol.ts";
export type * from "./views.ts";
export type * from "./plaza.ts";
export type * from "./leaderboard.ts";
export type * from "./room.ts";
```

- [ ] **Step 4: Make the server consume the package**

`server/package.json`: remove the `"./protocol": "./src/api/protocol.ts"` export (the `exports` map is now just `"."`), add `"@thebingofi/protocol": "workspace:*"` to `dependencies`.

`server/src/realtime/views.ts`: delete the seven exported interfaces (keep the file header comment and the three builder functions) and set the imports to:
```ts
import { countCompletedLinesForPlayer } from "@thebingofi/engine";
import type { LobbyView, MatchView, PendingSkillView, MyTurnArmedView, RoomSummary } from "@thebingofi/protocol";
import type { Room } from "./rooms.ts";
```
Then re-export the types so existing in-server imports keep working:
```ts
export type { LobbyPlayerView, LobbyView, MatchPlayerPublicView, MatchView, MyTurnArmedView, PendingSkillView, RoomSummary } from "@thebingofi/protocol";
```

`server/src/realtime/rooms.ts`: replace the three local declarations
```ts
export type RoomPhase = "lobby" | "draft" | "playing" | "finished";
export type RoomMode = "casual" | "standard";
export type RoomVisibility = "public" | "private";
```
(and their doc comments) with
```ts
import type { RoomMode, RoomPhase, RoomVisibility } from "@thebingofi/protocol";
export type { RoomMode, RoomPhase, RoomVisibility };
```
placed with the other imports at the top of the file.

`server/src/plaza/plaza.ts`: delete the `PlazaAttachment` type and `PlazaMessage` interface declarations; add next to the imports:
```ts
import type { PlazaAttachment, PlazaMessage } from "@thebingofi/protocol";
export type { PlazaAttachment, PlazaMessage };
```

`server/src/api/dailyLeaderboard.ts`: delete the `LeaderboardEntry` interface; add:
```ts
import type { LeaderboardEntry } from "@thebingofi/protocol";
export type { LeaderboardEntry };
```
(`LeaderboardSubmission extends LeaderboardEntry` keeps compiling.)

`server/src/api/http.ts:26`: `from "./protocol.ts"` → `from "@thebingofi/protocol"`.
`server/src/realtime/server.ts:47`: `from "../api/protocol.ts"` → `from "@thebingofi/protocol"`.
`server/src/index.ts:28`: delete `export type * from "./api/protocol.ts";`.

```bash
grep -rn -e 'protocol.ts"' -e 'views.ts"' server/src | grep -v 'from "./views.ts"' || echo "server clean"
```
Expected: `server clean` (only `server.ts`'s builder import `from "./views.ts"` remains).

- [ ] **Step 5: Make the web app consume the package**

`web/package.json`: add `"@thebingofi/protocol": "workspace:*"`, remove `"@thebingofi/server": "workspace:*"`.
`web/next.config.ts`: `transpilePackages: ["@thebingofi/engine", "@thebingofi/protocol"],` (the server entry is gone).

```bash
grep -rl '@thebingofi/server/protocol' web/src | xargs sed -i '' 's#@thebingofi/server/protocol#@thebingofi/protocol#g'
grep -rn '@thebingofi/server' web/src || echo "web clean"
```
Expected: `web clean`. (Comments in `web/src/lib/api.ts` and `web/src/lib/chain.ts` mentioning `@thebingofi/server` are also rewritten by the sed; that is intended.)

- [ ] **Step 6: Install and verify**

```bash
pnpm install
pnpm --filter @thebingofi/protocol typecheck
pnpm --filter @thebingofi/protocol lint
pnpm --filter @thebingofi/server typecheck
pnpm --filter @thebingofi/server test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)'
pnpm --filter @thebingofi/web exec tsc --noEmit
pnpm --filter @thebingofi/web exec eslint .
```
Expected: all clean; server `fail 0`.

- [ ] **Step 7: Write `packages/protocol/README.md` and commit**

```md
# @thebingofi/protocol

The wire contract between `apps/server` and its clients. **Types only** — no runtime code.

- `protocol.ts` — Socket.IO `ClientToServerEvents` / `ServerToClientEvents`, payloads, `Ack<T>`, HTTP response types and `ApiEnvelope<T>`.
- `views.ts` — redacted per-viewer shapes (`LobbyView`, `MatchView`, `RoomSummary`, …). The server builds them in `apps/server/src/realtime/views.ts`; an opponent's board never appears in any view.
- `plaza.ts` — `PlazaMessage`, `PlazaAttachment`.
- `leaderboard.ts`, `room.ts` — small shared unions/records.

The server instantiates `new Server<ClientToServerEvents, ServerToClientEvents>`, so any drift between handler behaviour and this contract is a compile error, not a runtime surprise. Consumers: `apps/server`, `apps/web`.
```

```bash
git add -A packages/protocol server web pnpm-lock.yaml
git commit -m "refactor: extract @thebingofi/protocol wire types

Moves the Socket.IO event contract, redacted view types, Plaza message
types, and HTTP response types into a types-only package consumed by both
server and web. View builders, Plaza validation, and leaderboard storage
stay in the server, typed against the package.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 5: `@thebingofi/chain` — generated typed ABIs, deployments, chain definition

**Files:**
- Create: `packages/chain/package.json`, `tsconfig.json`, `eslint.config.js`, `src/index.ts`, `src/chain.ts`, `src/deployments.ts`, `src/helpers.ts`, `src/chain.test.ts`, `README.md`; generated `abi/*.ts`, `deployments/91342.ts`
- Rename: `contracts/export-abi.sh` → `contracts/export-artifacts.sh` (rewritten)
- Delete: `contracts/abi/*.json` (superseded by generated TS in the package)
- Modify: `server/src/chain/config.ts`, `server/src/chain/abi.ts` (delete), `server/src/chain/reader.ts`, `server/src/chain/defaultVerifier.ts`, `server/src/chain/defaultVerifier.test.ts`, `server/src/index.ts`, `server/package.json`
- Modify: `web/src/lib/chain.ts`, `web/package.json`, `web/next.config.ts`
- Modify: `contracts/README.md` (export section), `contracts/deployments/README.md`

**Interfaces:**
- Produces: `giwaSepolia` (viem `Chain`), `DEFAULT_CHAIN_ID = 91342`, `getDeployment(chainId)`, `type Deployment`, `skillRegistryAbi`, `skillFactoryAbi`, `skillCollectionAbi`, `marketplaceAbi` (all `as const`), `truncateAddress`, `explorerAddressUrl`, `explorerTxUrl`, `decodeEffectType`.
- Server: `resolveChainAddresses(env, deployment: Deployment | null = getDeployment(DEFAULT_CHAIN_ID))`, `createDefaultLoadoutVerifier(env, deployment)`, `createDefaultSkillMetadataReader(env, deployment)`.

- [ ] **Step 1: Write the generator script**

`contracts/export-artifacts.sh`:
```bash
#!/usr/bin/env bash
# Generates the consumer-facing chain artifacts in packages/chain from the
# Foundry project: one `as const` TypeScript ABI module per contract, and one
# TypeScript deployment module per <chainId>.json in contracts/deployments.
#
# Run from anywhere: ./contracts/export-artifacts.sh
# CI re-runs this and fails if packages/chain differs from the committed output.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$HERE/../packages/chain"
CONTRACTS=(SkillRegistry SkillFactory SkillCollection Marketplace)

lower_camel() {
  local name="$1"
  printf '%s%s' "$(printf '%s' "${name:0:1}" | tr '[:upper:]' '[:lower:]')" "${name:1}"
}

echo "forge build"
(cd "$HERE" && forge build --silent)

mkdir -p "$OUT/abi" "$OUT/deployments"

for name in "${CONTRACTS[@]}"; do
  target="$OUT/abi/$name.ts"
  echo "abi: $name -> packages/chain/abi/$name.ts"
  {
    echo "// Generated by contracts/export-artifacts.sh from \`forge inspect $name abi\`. Do not edit."
    printf 'export const %sAbi = ' "$(lower_camel "$name")"
    (cd "$HERE" && forge inspect "$name" abi --json)
    echo " as const;"
  } > "$target"
done

for manifest in "$HERE"/deployments/*.json; do
  chain_id="$(basename "$manifest" .json)"
  case "$chain_id" in
    31337) continue ;; # local anvil artefact, never published
  esac
  target="$OUT/deployments/$chain_id.ts"
  echo "deployment: $chain_id -> packages/chain/deployments/$chain_id.ts"
  {
    echo "// Generated by contracts/export-artifacts.sh from contracts/deployments/$chain_id.json. Do not edit."
    printf 'export const deployment%s = ' "$chain_id"
    cat "$manifest"
    echo " as const;"
  } > "$target"
done

echo "done"
```

```bash
chmod +x contracts/export-artifacts.sh
git rm -q contracts/export-abi.sh
./contracts/export-artifacts.sh
ls packages/chain/abi packages/chain/deployments
head -c 300 packages/chain/abi/SkillRegistry.ts; echo
cat packages/chain/deployments/91342.ts
```
Expected: four `abi/*.ts` files beginning `export const skillRegistryAbi = [` etc., and `deployments/91342.ts` containing the same JSON as `contracts/deployments/91342.json` followed by ` as const;`.

- [ ] **Step 2: Create the package files**

`packages/chain/package.json`:
```json
{
  "name": "@thebingofi/chain",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "GIWA chain definition, generated typed ABIs, and deployment addresses for the TheBingoFi contracts.",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "node --test",
    "typecheck": "tsc --noEmit",
    "lint": "eslint ."
  },
  "peerDependencies": {
    "viem": "^2.55.10"
  },
  "devDependencies": {
    "@thebingofi/config": "workspace:*",
    "@types/node": "^24.13.3",
    "eslint": "^9.39.5",
    "typescript": "^5.9.3",
    "viem": "^2.55.10"
  }
}
```

`packages/chain/tsconfig.json`:
```json
{
  "extends": "@thebingofi/config/tsconfig/node.json",
  "include": ["src", "abi", "deployments"]
}
```

`packages/chain/eslint.config.js`:
```js
import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default [...nodeConfig, { ignores: ["abi/**", "deployments/**"] }];
```

`packages/chain/src/chain.ts`:
```ts
import { defineChain } from "viem";

/**
 * GIWA Sepolia — OP Stack L2 testnet operated by Dunamu/Upbit; the only chain
 * TheBingoFi targets today (mainnet is not live). Single source of truth for
 * server and web; override the RPC per environment at the call site, not here.
 */
export const giwaSepolia = defineChain({
  id: 91342,
  name: "GIWA Sepolia",
  nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" },
  rpcUrls: {
    default: { http: ["https://sepolia-rpc.giwa.io/"] },
  },
  blockExplorers: {
    default: { name: "GIWA Sepolia Explorer", url: "https://sepolia-explorer.giwa.io" },
  },
  testnet: true,
});

export const DEFAULT_CHAIN_ID = giwaSepolia.id;
```

`packages/chain/src/deployments.ts`:
```ts
import { deployment91342 } from "../deployments/91342.ts";

export type ContractName = "SkillRegistry" | "SkillFactory" | "SkillCollection" | "Marketplace";

/** Shape of contracts/deployments/<chainId>.json as written by `forge script Deploy.s.sol --broadcast`. */
export interface Deployment {
  readonly chainId: number;
  readonly contracts: Readonly<Record<ContractName, `0x${string}`>>;
  readonly treasury: `0x${string}`;
  readonly timestamp: number;
}

const DEPLOYMENTS: Readonly<Record<number, Deployment>> = {
  [deployment91342.chainId]: deployment91342,
};

/** Live deployment for `chainId`. Throws for a chain with no committed deployment — callers that want "not configured" semantics should check `hasDeployment` first. */
export function getDeployment(chainId: number): Deployment {
  const deployment = DEPLOYMENTS[chainId];
  if (!deployment) {
    throw new Error(`No committed deployment for chain ${chainId}`);
  }
  return deployment;
}

export function hasDeployment(chainId: number): boolean {
  return chainId in DEPLOYMENTS;
}
```

`packages/chain/src/helpers.ts`:
```ts
import { giwaSepolia } from "./chain.ts";

/** `0x1234…abcd` — short display form for an address. */
export function truncateAddress(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function explorerAddressUrl(address: string): string {
  return `${giwaSepolia.blockExplorers.default.url}/address/${address}`;
}

export function explorerTxUrl(hash: string): string {
  return `${giwaSepolia.blockExplorers.default.url}/tx/${hash}`;
}

/**
 * Decodes a Solidity `bytes32` packed from an ASCII string (for example
 * `bytes32("WILD_DAUB")`, see SkillRegistry.SkillDef.effectType) back into a
 * plain string: hex-decode, then stop at the first NUL padding byte.
 */
export function decodeEffectType(raw: string): string {
  try {
    const hex = raw.startsWith("0x") ? raw.slice(2) : raw;
    const bytes = hex.match(/.{1,2}/g) ?? [];
    let out = "";
    for (const byte of bytes) {
      const code = parseInt(byte, 16);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out || raw;
  } catch {
    return raw;
  }
}
```

`packages/chain/src/index.ts`:
```ts
export { giwaSepolia, DEFAULT_CHAIN_ID } from "./chain.ts";
export { getDeployment, hasDeployment, type ContractName, type Deployment } from "./deployments.ts";
export { decodeEffectType, explorerAddressUrl, explorerTxUrl, truncateAddress } from "./helpers.ts";
export { skillRegistryAbi } from "../abi/SkillRegistry.ts";
export { skillFactoryAbi } from "../abi/SkillFactory.ts";
export { skillCollectionAbi } from "../abi/SkillCollection.ts";
export { marketplaceAbi } from "../abi/Marketplace.ts";
```

- [ ] **Step 3: Write the failing tests**

`packages/chain/src/chain.test.ts`:
```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_CHAIN_ID,
  decodeEffectType,
  getDeployment,
  giwaSepolia,
  hasDeployment,
  marketplaceAbi,
  skillCollectionAbi,
  skillFactoryAbi,
  skillRegistryAbi,
  truncateAddress,
} from "./index.ts";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

test("giwaSepolia is chain 91342 with the public RPC and Blockscout explorer", () => {
  assert.equal(giwaSepolia.id, 91342);
  assert.equal(DEFAULT_CHAIN_ID, 91342);
  assert.equal(giwaSepolia.rpcUrls.default.http[0], "https://sepolia-rpc.giwa.io/");
  assert.equal(giwaSepolia.blockExplorers.default.url, "https://sepolia-explorer.giwa.io");
});

test("the committed GIWA Sepolia deployment has all four contract addresses", () => {
  assert.equal(hasDeployment(91342), true);
  const deployment = getDeployment(91342);
  assert.equal(deployment.chainId, 91342);
  for (const name of ["SkillRegistry", "SkillFactory", "SkillCollection", "Marketplace"] as const) {
    assert.match(deployment.contracts[name], ADDRESS_RE, `${name} address`);
  }
  assert.match(deployment.treasury, ADDRESS_RE);
});

test("getDeployment throws for an unknown chain", () => {
  assert.equal(hasDeployment(1), false);
  assert.throws(() => getDeployment(1), /No committed deployment for chain 1/);
});

test("generated ABIs are non-empty and expose the functions the apps call", () => {
  const names = (abi: readonly { type: string; name?: string }[]) =>
    abi.filter((item) => item.type === "function").map((item) => item.name);
  assert.ok(names(skillRegistryAbi).includes("getSkill"));
  assert.ok(names(skillRegistryAbi).includes("nextSkillId"));
  assert.ok(names(skillCollectionAbi).includes("balanceOfBatch"));
  assert.ok(names(skillCollectionAbi).includes("uri"));
  assert.ok(names(skillFactoryAbi).includes("createSkill"));
  assert.ok(names(marketplaceAbi).includes("buy"));
  assert.ok(names(marketplaceAbi).includes("priceOf"));
  assert.ok(names(marketplaceAbi).includes("sales"));
});

test("helpers", () => {
  assert.equal(truncateAddress("0xDA50Dbbb2F23ED79F20d433396f6dbcB7EF2A674"), "0xDA50…A674");
  assert.equal(truncateAddress("0x1234"), "0x1234");
  assert.equal(decodeEffectType("0x57494c445f4441554200000000000000000000000000000000000000000000000000"), "WILD_DAUB");
  assert.equal(decodeEffectType("not-hex"), "not-hex");
});
```

```bash
pnpm install
pnpm --filter @thebingofi/chain test 2>&1 | grep -E '^ℹ (tests|pass|fail)'
```
Expected before implementation is complete: failures only if a generated file is missing; after Step 2 everything should pass — this step confirms `pass 5`, `fail 0`. Also run `pnpm --filter @thebingofi/chain typecheck` and `lint` (both clean).

- [ ] **Step 4: Switch the server to the package**

`server/package.json`: add `"@thebingofi/chain": "workspace:*"` to `dependencies`.

`server/src/chain/config.ts`: delete the local `giwaSepolia` `defineChain(...)` block and its doc comment; replace the imports with:
```ts
import { giwaSepolia } from "@thebingofi/chain";
import { createPublicClient, http, type Address, type PublicClient } from "viem";

export { giwaSepolia };
```

`server/src/chain/reader.ts:22`: `import { skillCollectionAbi, skillRegistryAbi } from "./abi.ts";` → `import { skillCollectionAbi, skillRegistryAbi } from "@thebingofi/chain";`. Then:
```bash
git rm -q server/src/chain/abi.ts
grep -rn '"./abi.ts"' server/src || echo "no abi.ts references"
```
If `server/src/chain/reader.test.ts` imports `./abi.ts`, change that import to `@thebingofi/chain` too. Run `pnpm --filter @thebingofi/server test` now — the reader tests must still pass with the generated ABI (its `getSkill` output components are named, so viem still decodes the struct as an object). If a reader test compares decoded output shape and fails, stop and report; do not weaken the assertion.

`server/src/chain/defaultVerifier.ts`: rewrite the resolution section. Remove the `node:fs`, `node:path`, `node:url` imports, `HERE`, `DEFAULT_DEPLOYMENTS_PATH`, `DeploymentsManifest`, and `readDeploymentsAddresses`. Add:
```ts
import { DEFAULT_CHAIN_ID, getDeployment, hasDeployment, type Deployment } from "@thebingofi/chain";
```
and:
```ts
/** The committed deployment for the default chain, or null when none is committed (fresh chain). */
export const DEFAULT_DEPLOYMENT: Deployment | null = hasDeployment(DEFAULT_CHAIN_ID) ? getDeployment(DEFAULT_CHAIN_ID) : null;

/**
 * Resolves {registryAddress, collectionAddress}: REGISTRY_ADDRESS + COLLECTION_ADDRESS
 * env vars first (both must be set), else the committed deployment, else undefined
 * ("chain not configured"). `deployment` is injectable so tests never depend on
 * what happens to be committed; pass `null` to simulate no deployment.
 */
export function resolveChainAddresses(
  env: NodeJS.ProcessEnv = process.env,
  deployment: Deployment | null = DEFAULT_DEPLOYMENT,
): ResolvedAddresses | undefined {
  const cfg = loadChainConfig(env);
  const envConfigured = cfg.registryAddress !== ZERO_ADDRESS && cfg.collectionAddress !== ZERO_ADDRESS;
  if (envConfigured) {
    return { registryAddress: cfg.registryAddress, collectionAddress: cfg.collectionAddress };
  }
  if (!deployment) return undefined;
  return {
    registryAddress: deployment.contracts.SkillRegistry,
    collectionAddress: deployment.contracts.SkillCollection,
  };
}
```
Change `createDefaultLoadoutVerifier` and `createDefaultSkillMetadataReader` signatures from `(env, deploymentsPath: string = DEFAULT_DEPLOYMENTS_PATH)` to `(env: NodeJS.ProcessEnv = process.env, deployment: Deployment | null = DEFAULT_DEPLOYMENT)` and pass `deployment` through to `resolveChainAddresses`. Update the header comment's resolution order to name `@thebingofi/chain`'s committed deployment instead of the JSON file path.

`server/src/index.ts`: remove `existsSync`, `readFileSync`, `path`, `fileURLToPath` imports, `HERE`, `DEFAULT_DEPLOYMENTS_PATH`, `DeploymentsManifest`, and `resolveRegistryAddress`. Import `resolveChainAddresses` from `./chain/defaultVerifier.ts` and rewrite the resolver's first lines:
```ts
function createDefaultLoadoutResolver(
  env: NodeJS.ProcessEnv = process.env,
): ((skillIds: readonly number[]) => Promise<SkillInstance[]>) | undefined {
  const registryAddress = resolveChainAddresses(env)?.registryAddress;
  if (!registryAddress) return undefined;
  // ... unchanged below
```
Also change the boot warning string to English: `'Chain not configured (REGISTRY_ADDRESS/COLLECTION_ADDRESS env or a committed deployment in @thebingofi/chain) — "standard" mode rooms are unavailable.'`.

`server/src/chain/defaultVerifier.test.ts`: replace the file body with fixture-based tests:
```ts
/**
 * Unit tests for the chain-address RESOLUTION logic only (env vars vs the
 * committed deployment vs "not configured"). Never invokes the returned
 * verifier, so no RPC endpoint is needed. Chain calls themselves are covered by
 * reader.test.ts (mocked) and chain.integration.test.ts (real anvil).
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Deployment } from "@thebingofi/chain";

import { createDefaultLoadoutVerifier, resolveChainAddresses } from "./defaultVerifier.ts";

const FIXTURE: Deployment = {
  chainId: 91342,
  contracts: {
    SkillRegistry: "0x453Ea80704A0d28c6a174c2eDACf49762813f308",
    SkillFactory: "0x1923eBbDd522c7FAd8BfCD8741372bff62109871",
    SkillCollection: "0x58ABFFcA5C517f93B0116b5b1b1b6AF914148077",
    Marketplace: "0xb3f468350c16906AA4E201CE4f7D464e0fb46D48",
  },
  treasury: "0xDA50Dbbb2F23ED79F20d433396f6dbcB7EF2A674",
  timestamp: 1785401476,
};

test("returns undefined when no env vars and no deployment exist", () => {
  assert.equal(createDefaultLoadoutVerifier({}, null), undefined);
});

test("returns undefined when only REGISTRY_ADDRESS is set (COLLECTION_ADDRESS missing)", () => {
  assert.equal(createDefaultLoadoutVerifier({ REGISTRY_ADDRESS: "0x1111111111111111111111111111111111111111" }, null), undefined);
});

test("returns a verifier when both env vars are set", () => {
  const verifier = createDefaultLoadoutVerifier(
    {
      REGISTRY_ADDRESS: "0x1111111111111111111111111111111111111111",
      COLLECTION_ADDRESS: "0x2222222222222222222222222222222222222222",
    },
    null,
  );
  assert.equal(typeof verifier, "function");
});

test("falls back to the deployment when no env vars are set", () => {
  assert.deepEqual(resolveChainAddresses({}, FIXTURE), {
    registryAddress: FIXTURE.contracts.SkillRegistry,
    collectionAddress: FIXTURE.contracts.SkillCollection,
  });
  assert.equal(typeof createDefaultLoadoutVerifier({}, FIXTURE), "function");
});

test("env vars take priority over the deployment when both are present", () => {
  const resolved = resolveChainAddresses(
    {
      REGISTRY_ADDRESS: "0x1111111111111111111111111111111111111111",
      COLLECTION_ADDRESS: "0x2222222222222222222222222222222222222222",
    },
    FIXTURE,
  );
  assert.equal(resolved?.registryAddress, "0x1111111111111111111111111111111111111111");
});

test("the committed default deployment resolves without any env", () => {
  assert.equal(typeof createDefaultLoadoutVerifier({}), "function");
});
```

```bash
pnpm --filter @thebingofi/server typecheck
pnpm --filter @thebingofi/server test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)'
```
Expected: `fail 0`. (`chain.integration.test.ts` is opt-in and still skipped; if it references `deploymentsPath`, update it to pass a `Deployment` fixture the same way.)

- [ ] **Step 5: Switch the web app to the package**

`web/package.json`: add `"@thebingofi/chain": "workspace:*"`.
`web/next.config.ts`: `transpilePackages: ["@thebingofi/engine", "@thebingofi/protocol", "@thebingofi/chain"],`.

Rewrite `web/src/lib/chain.ts` so it only owns the wagmi config and env overrides:
```ts
/**
 * Web-side chain wiring: env-overridable contract addresses, a read-only viem
 * client for guests, and the wagmi config (injected connector only). The chain
 * definition, ABIs, deployment addresses, and display helpers come from
 * @thebingofi/chain — the single source generated from the Foundry project.
 */

import {
  DEFAULT_CHAIN_ID,
  decodeEffectType,
  explorerAddressUrl,
  explorerTxUrl,
  getDeployment,
  giwaSepolia as baseChain,
  marketplaceAbi,
  skillCollectionAbi,
  skillFactoryAbi,
  skillRegistryAbi,
  truncateAddress,
} from "@thebingofi/chain";
import { createPublicClient, defineChain, http, type Address } from "viem";
import { createConfig, injected } from "wagmi";

export { decodeEffectType, explorerAddressUrl, explorerTxUrl, marketplaceAbi, skillCollectionAbi, skillFactoryAbi, skillRegistryAbi, truncateAddress };

/** GIWA Sepolia with an optional RPC override (NEXT_PUBLIC_RPC_URL), otherwise the canonical definition. */
export const giwaSepolia = process.env.NEXT_PUBLIC_RPC_URL
  ? defineChain({ ...baseChain, rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_RPC_URL] } } })
  : baseChain;

const deployment = getDeployment(DEFAULT_CHAIN_ID);

function envAddress(value: string | undefined, fallback: Address): Address {
  return (value && value.length > 0 ? value : fallback) as Address;
}

/** Contract addresses — env-overridable, defaulting to the committed GIWA Sepolia deployment. */
export const contractAddresses = {
  registry: envAddress(process.env.NEXT_PUBLIC_REGISTRY_ADDRESS, deployment.contracts.SkillRegistry),
  factory: envAddress(process.env.NEXT_PUBLIC_FACTORY_ADDRESS, deployment.contracts.SkillFactory),
  collection: envAddress(process.env.NEXT_PUBLIC_COLLECTION_ADDRESS, deployment.contracts.SkillCollection),
  marketplace: envAddress(process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS, deployment.contracts.Marketplace),
} as const;

/** Read-only client that works for guests (catalog, ownership, sales reads). Writes go through wagmi. */
export const publicClient = createPublicClient({
  chain: giwaSepolia,
  transport: http(giwaSepolia.rpcUrls.default.http[0]),
});

/**
 * wagmi config — injected connector only, no WalletConnect project id. `ssr: true`
 * defers reading a persisted connection until after mount so server HTML
 * ("disconnected") matches the first client paint.
 */
export const wagmiConfig = createConfig({
  chains: [giwaSepolia],
  connectors: [injected()],
  ssr: true,
  transports: {
    [giwaSepolia.id]: http(giwaSepolia.rpcUrls.default.http[0]),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
```
Any hook that previously relied on the loosely typed `Abi` casts now receives fully typed ABIs; if `tsc` reports a narrowed return type somewhere (for example `readContract` results), adjust the hook's local typing to the inferred type rather than casting back to `unknown`.

```bash
git rm -q -r contracts/abi
pnpm install
pnpm --filter @thebingofi/web exec tsc --noEmit
pnpm --filter @thebingofi/web exec eslint .
pnpm --filter @thebingofi/web build 2>&1 | tail -5
```
Expected: clean; build succeeds.

- [ ] **Step 6: Update contract docs and commit**

In `contracts/README.md`, replace the "export-abi.sh" section (around lines 277–291) with:
```md
### Exporting artifacts for the apps

```bash
./contracts/export-artifacts.sh
```

Runs `forge build`, then writes `packages/chain/abi/<Contract>.ts` (`export const <name>Abi = [...] as const`, full viem type inference) for the four contracts and `packages/chain/deployments/<chainId>.ts` for every committed `contracts/deployments/<chainId>.json` (anvil's 31337 is skipped). Server and web import these through `@thebingofi/chain`; never hand-edit them. CI re-runs the script and fails if the committed output differs.
```

`contracts/deployments/README.md`:
```md
# Deployments

`<chainId>.json` is written automatically by `forge script script/Deploy.s.sol --broadcast` (four contract addresses plus the treasury).

- `91342.json` → GIWA Sepolia. Commit this file after every deploy, then run `./contracts/export-artifacts.sh` so `packages/chain` picks up the new addresses.
- `31337.json` → local anvil (test artefact, git-ignored, never committed or exported).

Apps never read these files directly — they import `@thebingofi/chain`.
```

```bash
git add -A packages/chain contracts server web pnpm-lock.yaml
git commit -m "refactor: add @thebingofi/chain with generated typed ABIs and deployments

contracts/export-artifacts.sh now emits as-const TypeScript ABI modules and
deployment modules into packages/chain. Server and web import the chain
definition, ABIs, and addresses from the package instead of duplicating
giwaSepolia and reading contracts/ by relative path or filesystem lookup.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 6: `@thebingofi/i18n` — locale primitives (transitional `id|en`)

**Files:**
- Create: `packages/i18n/package.json`, `tsconfig.json`, `eslint.config.js`, `src/index.ts`, `src/locale.ts`, `src/locale.test.ts`, `src/store.ts`, `src/react.ts`, `README.md`
- Delete: `web/src/lib/locale.ts`, `web/src/hooks/useLocale.ts`
- Modify: `web/src/i18n/strings.ts` (import `Locale`), every `web/src/**` importer of `@/hooks/useLocale` and `@/lib/locale`, `web/package.json`, `web/next.config.ts`

**Interfaces:**
- Produces: `LOCALES`, `Locale`, `DEFAULT_LOCALE`, `isLocale`, `negotiateLocale` from `@thebingofi/i18n`; `getLocale`, `setLocale`, `subscribeLocale` from `@thebingofi/i18n`; `useLocale` from `@thebingofi/i18n/react`.
- Phase 2 changes `LOCALES` to `["en", "ko"]`; nothing else in the API changes.

- [ ] **Step 1: Write the failing test**

`packages/i18n/src/locale.test.ts`:
```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_LOCALE, isLocale, LOCALES, negotiateLocale } from "./locale.ts";

test("LOCALES lists the supported UI languages with en as default", () => {
  assert.ok(LOCALES.includes("en"));
  assert.equal(DEFAULT_LOCALE, "en");
});

test("isLocale accepts supported tags only", () => {
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("EN"), false);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(undefined), false);
  assert.equal(isLocale(42), false);
});

test("negotiateLocale picks the highest-q supported language, ignoring region subtags", () => {
  assert.equal(negotiateLocale("en-US,en;q=0.9"), "en");
  assert.equal(negotiateLocale(`${LOCALES[LOCALES.length - 1]}-XX;q=0.8,en;q=0.7`), LOCALES[LOCALES.length - 1]);
  assert.equal(negotiateLocale("fr-FR,fr;q=0.9,en;q=0.1"), "en");
});

test("negotiateLocale falls back to the default for missing, empty, malformed, or unsupported headers", () => {
  assert.equal(negotiateLocale(null), DEFAULT_LOCALE);
  assert.equal(negotiateLocale(""), DEFAULT_LOCALE);
  assert.equal(negotiateLocale("*"), DEFAULT_LOCALE);
  assert.equal(negotiateLocale(";;;q=abc"), DEFAULT_LOCALE);
  assert.equal(negotiateLocale("fr,de"), DEFAULT_LOCALE);
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
mkdir -p packages/i18n/src
pnpm --filter @thebingofi/i18n test 2>&1 | tail -3 || true
```
Expected: failure (package/module not found).

- [ ] **Step 3: Implement the package**

`packages/i18n/package.json`:
```json
{
  "name": "@thebingofi/i18n",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Locale primitives for TheBingoFi: supported locales, Accept-Language negotiation, client locale store, React hook.",
  "exports": {
    ".": "./src/index.ts",
    "./react": "./src/react.ts"
  },
  "scripts": {
    "test": "node --test",
    "typecheck": "tsc --noEmit",
    "lint": "eslint ."
  },
  "peerDependencies": {
    "react": "^19.0.0"
  },
  "peerDependenciesMeta": {
    "react": { "optional": true }
  },
  "devDependencies": {
    "@thebingofi/config": "workspace:*",
    "@types/node": "^24.13.3",
    "@types/react": "^19",
    "eslint": "^9.39.5",
    "react": "19.2.4",
    "typescript": "^5.9.3"
  }
}
```

`packages/i18n/tsconfig.json`:
```json
{
  "extends": "@thebingofi/config/tsconfig/react-library.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src"]
}
```

`packages/i18n/eslint.config.js`:
```js
import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default nodeConfig;
```

`packages/i18n/src/locale.ts`:
```ts
/**
 * Supported UI locales. Phase 1 keeps the pre-existing pair so the app is
 * unchanged; Phase 2 replaces "id" with "ko" (design spec §8).
 */
export const LOCALES = ["id", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * Picks the best supported locale from an HTTP Accept-Language header
 * (RFC 9110 §12.5.4): entries are ranked by their q-value (default 1), region
 * subtags are ignored (`ko-KR` matches `ko`), wildcards and unsupported tags are
 * skipped, and anything unparsable falls back to DEFAULT_LOCALE.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;

  const ranked = acceptLanguage
    .split(",")
    .map((entry, index) => {
      const [tagPart = "", ...params] = entry.trim().split(";");
      const tag = tagPart.trim().toLowerCase();
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam ? Number.parseFloat(qParam.slice(2)) : 1;
      return { tag, q: Number.isFinite(q) ? q : 0, index };
    })
    .filter((entry) => entry.tag.length > 0 && entry.tag !== "*" && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const { tag } of ranked) {
    const base = tag.split("-")[0] ?? tag;
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
```

`packages/i18n/src/store.ts` — move the body of `web/src/lib/locale.ts` here with two changes: import `Locale`, `DEFAULT_LOCALE`, `isLocale` from `./locale.ts`; in `readStored`, replace `=== "id" ? "id" : DEFAULT_LOCALE` with `isLocale(stored) ? stored : DEFAULT_LOCALE` (read the item into `const stored = window.localStorage.getItem(LOCALE_KEY)` first); in `setLocale`, after persisting, add `if (typeof document !== "undefined") document.documentElement.lang = locale;`. Keep the exported names `getLocale`, `setLocale`, `subscribeLocale`.

`packages/i18n/src/react.ts`:
```ts
"use client";

import { useSyncExternalStore } from "react";

import { DEFAULT_LOCALE, type Locale } from "./locale.ts";
import { getLocale, subscribeLocale } from "./store.ts";

/**
 * Reactive current locale. The server snapshot is always DEFAULT_LOCALE so
 * server-rendered HTML matches the first client paint (no hydration mismatch);
 * the client re-renders to the stored preference right after mount.
 */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, () => DEFAULT_LOCALE);
}
```

`packages/i18n/src/index.ts`:
```ts
export { DEFAULT_LOCALE, isLocale, LOCALES, negotiateLocale, type Locale } from "./locale.ts";
export { getLocale, setLocale, subscribeLocale } from "./store.ts";
```

- [ ] **Step 4: Run the package checks**

```bash
pnpm install
pnpm --filter @thebingofi/i18n test 2>&1 | grep -E '^ℹ (tests|pass|fail)'
pnpm --filter @thebingofi/i18n typecheck
pnpm --filter @thebingofi/i18n lint
```
Expected: `pass 4`, `fail 0`; typecheck/lint clean.

- [ ] **Step 5: Repoint the web app**

`web/package.json`: add `"@thebingofi/i18n": "workspace:*"`.
`web/next.config.ts`: `transpilePackages: ["@thebingofi/engine", "@thebingofi/protocol", "@thebingofi/chain", "@thebingofi/i18n"],`.

```bash
git rm -q web/src/lib/locale.ts web/src/hooks/useLocale.ts
grep -rl '@/hooks/useLocale' web/src | xargs sed -i '' 's#from "@/hooks/useLocale"#from "@thebingofi/i18n/react"#g'
grep -rl '@/lib/locale' web/src | xargs sed -i '' 's#from "@/lib/locale"#from "@thebingofi/i18n"#g'
grep -rn -e '@/hooks/useLocale' -e '@/lib/locale' web/src || echo "web clean"
```
Expected: `web clean`.

`web/src/i18n/strings.ts:1`: replace `export type Locale = "id" | "en";` with
```ts
import type { Locale } from "@thebingofi/i18n";

export type { Locale };
```

```bash
pnpm --filter @thebingofi/web exec tsc --noEmit
pnpm --filter @thebingofi/web exec eslint .
```
Expected: clean.

- [ ] **Step 6: README and commit**

`packages/i18n/README.md`:
```md
# @thebingofi/i18n

Locale primitives shared by the landing site and the game app.

- `LOCALES`, `Locale`, `DEFAULT_LOCALE`, `isLocale` — the supported UI languages.
- `negotiateLocale(acceptLanguage)` — RFC 9110 Accept-Language negotiation (q-values, region subtags ignored).
- `getLocale` / `setLocale` / `subscribeLocale` — client preference store (localStorage, syncs `<html lang>`).
- `@thebingofi/i18n/react` → `useLocale()` — `useSyncExternalStore` hook; server snapshot is `DEFAULT_LOCALE`.

Dictionaries live in each app (`apps/*/src/i18n`); shared vocabulary arrives in Phase 2.
```

```bash
git add -A packages/i18n web pnpm-lock.yaml
git commit -m "refactor: add @thebingofi/i18n locale primitives

Moves the client locale store and useLocale hook out of the web app into a
package, adds Accept-Language negotiation with tests. Locales stay id/en in
this phase; Phase 2 switches to en/ko.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 7: `@thebingofi/ui` — theme tokens, brand assets, `Logo`, `SkillArt`

**Files:**
- Create: `packages/ui/package.json`, `tsconfig.json`, `eslint.config.js`, `styles/theme.css`, `assets/logo.svg`, `assets/bg.webp`, `assets/portrait-bg.webp`, `assets/cards/*.webp`, `assets/skills/*.webp`, `src/index.ts`, `src/Logo.tsx`, `src/SkillArt.tsx`, `src/images.d.ts`, `README.md`
- Modify: `web/src/app/globals.css`, `web/src/components/Header.tsx`, `web/package.json`, `web/next.config.ts`

**Interfaces:**
- Produces: CSS import `@thebingofi/ui/styles/theme.css`; `import { Logo, SkillArt } from "@thebingofi/ui"`; `Logo({ size?: number; className?: string })`; `SkillArt({ effectType: string; size?: number; alt?: string; className?: string; priority?: boolean })` returning `next/image` for the five known effect types and `null` for unknown ones.

- [ ] **Step 1: Create the package and copy/convert assets**

```bash
mkdir -p packages/ui/styles packages/ui/assets/cards packages/ui/assets/skills packages/ui/src
cp web/public/logo.svg packages/ui/assets/logo.svg
cp web/public/images/background/bg.webp packages/ui/assets/bg.webp
cp web/public/images/background/potrait-bg.webp packages/ui/assets/portrait-bg.webp
cp web/public/images/card/*.webp packages/ui/assets/cards/
for f in web/public/assets/skills/*.png; do cwebp -quiet -q 82 -resize 512 512 "$f" -o "packages/ui/assets/skills/$(basename "$f" .png).webp"; done
ls -la packages/ui/assets/skills
```
Expected: five `.webp` files of roughly 70–90 KB each. (`cwebp` is installed at `/opt/homebrew/bin/cwebp`.)

`packages/ui/package.json`:
```json
{
  "name": "@thebingofi/ui",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "TheBingoFi visual foundation: Tailwind theme tokens, brand assets, presentational primitives.",
  "exports": {
    ".": "./src/index.ts",
    "./styles/theme.css": "./styles/theme.css",
    "./assets/*": "./assets/*"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "test": "tsc --noEmit"
  },
  "peerDependencies": {
    "next": "^16.0.0",
    "react": "^19.0.0"
  },
  "devDependencies": {
    "@thebingofi/config": "workspace:*",
    "@types/react": "^19",
    "eslint": "^9.39.5",
    "next": "16.2.12",
    "react": "19.2.4",
    "typescript": "^5.9.3"
  }
}
```

`packages/ui/tsconfig.json`:
```json
{
  "extends": "@thebingofi/config/tsconfig/react-library.json",
  "include": ["src"]
}
```

`packages/ui/eslint.config.js`:
```js
import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default nodeConfig;
```

`packages/ui/src/images.d.ts` (lets `tsc` in this package type static image imports the way Next does):
```ts
declare module "*.webp" {
  const src: import("next/image").StaticImageData;
  export default src;
}
declare module "*.svg" {
  const src: import("next/image").StaticImageData;
  export default src;
}
```

- [ ] **Step 2: Extract the theme**

`packages/ui/styles/theme.css` — move from `web/src/app/globals.css` the `:root { --background; --foreground }` block, the whole `@theme inline { ... }` block, and the two cursor rule blocks (`button:not(:disabled), ... { cursor: pointer; }` and `button:disabled, ... { cursor: not-allowed; }`) with their comments. Do **not** move `@import "tailwindcss"` or the keyframes/animation classes (`pulse-glow`, `daub-pop`, `letter-pop`, `.animate-*`, the `prefers-reduced-motion` blocks) — those stay in the app.

`web/src/app/globals.css` becomes:
```css
@import "tailwindcss";
@import "@thebingofi/ui/styles/theme.css";
@source "../../../../packages/ui/src";

/* Game-specific motion below: Nullify banner glow, daub pop, BINGO letter pop. */
```
followed by the untouched keyframes/animation blocks.

- [ ] **Step 3: Write the components**

`packages/ui/src/Logo.tsx`:
```tsx
import Image from "next/image";

import logo from "../assets/logo.svg";

export interface LogoProps {
  /** Rendered width and height in CSS pixels. */
  readonly size?: number;
  readonly className?: string;
}

/** Decorative brand mark. Pair it with visible text (the wordmark) for an accessible name. */
export function Logo({ size = 28, className }: LogoProps) {
  return <Image src={logo} alt="" aria-hidden width={size} height={size} priority className={className} />;
}
```

`packages/ui/src/SkillArt.tsx`:
```tsx
import Image, { type StaticImageData } from "next/image";

import cellSwap from "../assets/skills/cell-swap.webp";
import doubleCall from "../assets/skills/double-call.webp";
import ghostCall from "../assets/skills/ghost-call.webp";
import nullify from "../assets/skills/nullify.webp";
import wildDaub from "../assets/skills/wild-daub.webp";

/** Artwork per on-chain effectType (SkillRegistry.SkillDef.effectType). */
export const SKILL_ART: Readonly<Record<string, StaticImageData>> = {
  WILD_DAUB: wildDaub,
  DOUBLE_CALL: doubleCall,
  GHOST_CALL: ghostCall,
  CELL_SWAP: cellSwap,
  NULLIFY: nullify,
};

export interface SkillArtProps {
  readonly effectType: string;
  /** Rendered size in CSS pixels (square). */
  readonly size?: number;
  readonly alt?: string;
  readonly className?: string;
  readonly priority?: boolean;
}

/** Square skill artwork for a known effectType; renders nothing for an unknown one so callers can fall back. */
export function SkillArt({ effectType, size = 96, alt = "", className, priority }: SkillArtProps) {
  const src = SKILL_ART[effectType];
  if (!src) return null;
  return <Image src={src} alt={alt} width={size} height={size} className={className} priority={priority} />;
}
```

`packages/ui/src/index.ts`:
```ts
export { Logo, type LogoProps } from "./Logo.tsx";
export { SKILL_ART, SkillArt, type SkillArtProps } from "./SkillArt.tsx";
```

- [ ] **Step 4: Use `Logo` in the web Header, wire the package, verify**

`web/package.json`: add `"@thebingofi/ui": "workspace:*"`.
`web/next.config.ts`: `transpilePackages: ["@thebingofi/engine", "@thebingofi/protocol", "@thebingofi/chain", "@thebingofi/i18n", "@thebingofi/ui"],`.

`web/src/components/Header.tsx`: add `import { Logo } from "@thebingofi/ui";` and replace
```tsx
<Image src="/logo.svg" alt="" aria-hidden width={28} height={28} priority className="size-7" />
```
with
```tsx
<Logo className="size-7" />
```
Remove the now-unused `import Image from "next/image";` if nothing else in the file uses `Image` (check with `grep -n "Image" web/src/components/Header.tsx`).

```bash
pnpm install
pnpm --filter @thebingofi/ui typecheck
pnpm --filter @thebingofi/ui lint
pnpm --filter @thebingofi/web exec tsc --noEmit
pnpm --filter @thebingofi/web exec eslint .
pnpm --filter @thebingofi/web build 2>&1 | tail -8
grep -c "color-glacier" web/.next/static/css/*.css | head -1
```
Expected: clean; build succeeds; the grep shows the theme token present in the built CSS (proves the package CSS import resolved).

- [ ] **Step 5: README and commit**

`packages/ui/README.md`:
```md
# @thebingofi/ui

Shared visual foundation for `apps/web` and `apps/landing`. The UI team owns this package.

- `styles/theme.css` — Tailwind v4 `@theme` tokens (`night`, `frost`, `snow`, `ice`, `glacier*`, font variables) and global cursor rules. Import after `tailwindcss` in an app's `globals.css`, and add `@source "<relative path to>/packages/ui/src";` so Tailwind sees classes used here.
- `assets/` — logo, backgrounds, mode-card art, 512px WebP skill art. Import as static images: `import art from "@thebingofi/ui/assets/skills/wild-daub.webp"`.
- `Logo`, `SkillArt` — presentational primitives built on `next/image`. No data fetching, no wallet, no socket.

Fonts are loaded per app with `next/font` (the tokens only reference `--font-baloo`, `--font-nunito`, `--font-geist-mono`). The 768px PNG masters used by NFT metadata stay in `apps/web/public/assets/skills`.
```

```bash
git add -A packages/ui web pnpm-lock.yaml
git commit -m "refactor: add @thebingofi/ui theme tokens, brand assets, Logo and SkillArt

Extracts the Tailwind theme block into a shared stylesheet, adds optimized
WebP skill art and brand assets importable as static images, and the first
presentational primitives. The web app imports the theme and uses Logo.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 8: Move `server/` → `apps/server/`, bundle with tsup, update Railway

**Files:**
- Move: `server/**` → `apps/server/**`
- Modify: `apps/server/package.json`, `apps/server/tsconfig.json`, create `apps/server/eslint.config.js`, `apps/server/tsup.config.ts`, `apps/server/README.md`
- Modify: `railway.json`, `.railwayignore`, `pnpm-workspace.yaml`

**Interfaces:**
- Produces: `pnpm --filter @thebingofi/server build` → `apps/server/dist/index.js`; `start` → `node dist/index.js`; `dev` → `node --watch src/index.ts`.

- [ ] **Step 1: Move**

```bash
mkdir -p apps
git mv server apps/server
sed -i '' '/^  - server$/d' pnpm-workspace.yaml
cat pnpm-workspace.yaml
```
Expected: `packages:` lists `apps/*`, `packages/*`, `web`.

- [ ] **Step 2: Package manifest, tsconfig, eslint, tsup**

`apps/server/package.json`:
```json
{
  "name": "@thebingofi/server",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "TheBingoFi authoritative game server: Socket.IO rooms/matches/Plaza and the HTTP JSON API.",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "dev": "node --watch src/index.ts",
    "build": "tsup",
    "start": "node dist/index.js",
    "test": "node --test",
    "test:chain": "RUN_CHAIN_TESTS=1 node --test src/chain/chain.integration.test.ts",
    "test:db": "RUN_DB_TESTS=1 node --test src/db/db.test.ts",
    "typecheck": "tsc --noEmit",
    "lint": "eslint ."
  },
  "dependencies": {
    "@thebingofi/chain": "workspace:*",
    "@thebingofi/engine": "workspace:*",
    "@thebingofi/protocol": "workspace:*",
    "pg": "^8.22.0",
    "socket.io": "^4.8.3",
    "viem": "^2.55.10"
  },
  "devDependencies": {
    "@thebingofi/config": "workspace:*",
    "@types/node": "^24.13.3",
    "@types/pg": "^8.20.0",
    "eslint": "^9.39.5",
    "socket.io-client": "^4.8.3",
    "tsup": "^8.5.1",
    "typescript": "^5.9.3"
  }
}
```
(The `exports` map is gone: nothing imports the server.)

`apps/server/tsconfig.json`:
```json
{
  "extends": "@thebingofi/config/tsconfig/node.json",
  "include": ["src", "tsup.config.ts"]
}
```

`apps/server/eslint.config.js`:
```js
import { nodeConfig } from "@thebingofi/config/eslint/node.js";

export default [...nodeConfig, { ignores: ["dist/**"] }];
```

`apps/server/tsup.config.ts`:
```ts
import { defineConfig } from "tsup";

/**
 * Production bundle. Workspace packages are inlined (they ship TypeScript
 * source, which Node refuses to type-strip under node_modules); third-party
 * dependencies stay external and are installed normally.
 */
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node24",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [/^@thebingofi\//],
});
```

Delete `apps/server/.node-version` (the root `.node-version` is authoritative): `git rm -q apps/server/.node-version`.

- [ ] **Step 3: Railway config**

`railway.json`:
```json
{
  "$schema": "https://railway.com/railway.schema.json",
  "build": {
    "builder": "RAILPACK",
    "buildCommand": "pnpm --filter @thebingofi/server build"
  },
  "deploy": {
    "startCommand": "pnpm --filter @thebingofi/server start",
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 5
  }
}
```

`.railwayignore`:
```
# The server deploy needs apps/server plus the workspace packages it bundles
# (packages/engine, protocol, chain, config). Everything else only inflates the
# upload (artwork, docs, video, Foundry sources) and slows `railway up`.
apps/web/
apps/landing/
packages/ui/
docs/
assets/
video/
engineering/
contracts/
.github/
```

- [ ] **Step 4: Install, test, build, smoke both runtimes**

```bash
pnpm install
pnpm --filter @thebingofi/server typecheck
pnpm --filter @thebingofi/server lint
pnpm --filter @thebingofi/server test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)'
pnpm --filter @thebingofi/server build
ls -la apps/server/dist
```
Expected: clean; `fail 0`; `dist/index.js` + `dist/index.js.map` exist.

Dev-mode boot smoke (type stripping through pnpm symlinks):
```bash
(PORT=3101 node apps/server/src/index.ts & echo $! > /tmp/bingofi-dev.pid; sleep 3; curl -sf http://localhost:3101/health; echo; kill "$(cat /tmp/bingofi-dev.pid)")
```
Expected: the health JSON (`{"ok":true,...}`) printed, process exits. If Node prints `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, stop and report — the design's fallback (compiled packages) must be discussed before proceeding.

Production-mode boot smoke (bundle):
```bash
(PORT=3102 node apps/server/dist/index.js & echo $! > /tmp/bingofi-prod.pid; sleep 3; curl -sf http://localhost:3102/health; echo; kill "$(cat /tmp/bingofi-prod.pid)")
```
Expected: same health JSON.

Lint fixes: if `eslint` flags `consistent-type-imports` in moved files, run `pnpm --filter @thebingofi/server exec eslint . --fix`, re-run tests.

- [ ] **Step 5: `apps/server/README.md` and commit**

```md
# @thebingofi/server

Authoritative game server: Socket.IO rooms, matchmaking, turn validation, skill execution, Plaza chat, and the HTTP JSON API (daily challenge, quests, leaderboard, NFT metadata). Game rules come from `@thebingofi/engine`; wire types from `@thebingofi/protocol`; chain addresses/ABIs from `@thebingofi/chain`.

```bash
pnpm --filter @thebingofi/server dev     # node --watch src/index.ts on :3001
pnpm --filter @thebingofi/server test    # node --test (opt-in: test:chain, test:db)
pnpm --filter @thebingofi/server build   # tsup → dist/index.js (workspace packages inlined)
pnpm --filter @thebingofi/server start   # node dist/index.js
```

API contract: `API.md`. Environment: `PORT`, `RPC_URL`, `REGISTRY_ADDRESS`, `COLLECTION_ADDRESS`, `MARKETPLACE_ADDRESS`, `DATABASE_URL`, `ASSET_BASE_URL` — all optional; without them the server runs in-memory against the committed GIWA Sepolia deployment. Deployed on Railway from the repository root (see `railway.json`, `.railwayignore`, `DEPLOYMENT.md`).
```

```bash
git add -A apps/server pnpm-workspace.yaml pnpm-lock.yaml railway.json .railwayignore
git commit -m "refactor: move server to apps/server and bundle with tsup for production

Railway now builds dist/index.js (workspace packages inlined) and starts it
with plain node; dev keeps node --watch on the TypeScript source.
.railwayignore excludes the other apps, UI assets, docs, video, and the
Foundry project the server no longer reads.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 9: Move `web/` → `apps/web/`, adopt presets, verify routes unchanged

**Files:**
- Move: `web/**` → `apps/web/**`
- Modify: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/eslint.config.mjs`, `apps/web/next.config.ts`, `pnpm-workspace.yaml`
- Delete: `apps/web/.gitignore`, `apps/web/AGENTS.md`, `apps/web/CLAUDE.md` (root CLAUDE.md will carry the Next 16 note in Phase 4; keep a one-line pointer)
- Modify: `video/scripts/sync-assets.mjs`, `video/README.md` (paths)

**Interfaces:**
- Produces: `pnpm --filter @thebingofi/web build|dev|lint|typecheck`.

- [ ] **Step 1: Move and drop the transitional workspace entry**

```bash
git mv web apps/web
sed -i '' '/^  - web$/d' pnpm-workspace.yaml
cat pnpm-workspace.yaml
```
Expected: `packages:` lists only `apps/*` and `packages/*`.

- [ ] **Step 2: Manifest and configs**

`apps/web/package.json` — set `scripts` to:
```json
"scripts": {
  "dev": "next dev --port 3000",
  "build": "next build",
  "start": "next start",
  "lint": "eslint .",
  "typecheck": "tsc --noEmit",
  "test": "tsc --noEmit"
}
```
add `"engines": { "node": ">=24" }`, add `"@thebingofi/config": "workspace:*"` to `devDependencies`, change `"@types/node": "^20"` to `"^24.13.3"`, change `"typescript": "^5"` to `"^5.9.3"`, `"eslint": "^9"` to `"^9.39.5"`. (`test` is the type check until Phase 2 adds `lib` unit tests.)

`apps/web/tsconfig.json`:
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
If `tsc` then reports errors caused by `noUncheckedIndexedAccess` or `verbatimModuleSyntax` in existing web code, fix each site properly (add the missing `undefined` guard or `type` modifier); do not disable the flags.

`apps/web/eslint.config.mjs`:
```js
import { nextConfig } from "@thebingofi/config/eslint/next.js";

export default nextConfig;
```

`apps/web/next.config.ts`:
```ts
import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@thebingofi/engine", "@thebingofi/protocol", "@thebingofi/chain", "@thebingofi/i18n", "@thebingofi/ui"],
  turbopack: {
    // Monorepo root, so module resolution covers packages/* (spec §6).
    root: path.join(__dirname, "../.."),
  },
  images: {
    // Skill metadata `image` URLs (server ASSET_BASE_URL) are absolute; next/image
    // needs the host allow-listed even when it is this app's own deployment.
    remotePatterns: [
      new URL("https://thebingofi.vercel.app/assets/skills/**"),
      new URL("https://app.thebingofi.xyz/assets/skills/**"),
    ],
  },
};

export default nextConfig;
```

```bash
git rm -q apps/web/.gitignore apps/web/AGENTS.md
```
Replace `apps/web/CLAUDE.md` content with a single line: `See the repository root CLAUDE.md. This app runs Next.js 16 — read node_modules/next/dist/docs before writing Next-specific code.`

- [ ] **Step 3: Repoint the video tool's asset sources**

`video/scripts/sync-assets.mjs` `COPIES`: change `"web/public/assets/skills"` → `"apps/web/public/assets/skills"`, `"web/public/images/background/bg.webp"` → `"apps/web/public/images/background/bg.webp"`, `"web/public/images/card"` → `"apps/web/public/images/card"`. In `video/README.md`, replace every `web/public/` with `apps/web/public/` and `web/src/` with `apps/web/src/`. (`video/src/scenes/ChainScene.tsx` keeps importing `../../../contracts/deployments/91342.json` — unchanged, same data.)

- [ ] **Step 4: Install, verify, and diff the route table against the baseline**

```bash
pnpm install
pnpm --filter @thebingofi/web typecheck
pnpm --filter @thebingofi/web lint
pnpm --filter @thebingofi/web build 2>&1 | tee /tmp/bingofi-web-build.txt | tail -20
grep -E '^\s*[├└┌│]|^\s*(ƒ|○|●) ' /tmp/bingofi-web-build.txt > /tmp/bingofi-after-web-routes.txt
diff <(sed -E 's/[0-9.]+ ?k?B//g' /tmp/bingofi-baseline-web-routes.txt) <(sed -E 's/[0-9.]+ ?k?B//g' /tmp/bingofi-after-web-routes.txt) && echo "routes identical"
```
Expected: clean typecheck/lint, successful build, `routes identical` (sizes stripped before diffing).

Dev-server smoke: run `pnpm --filter @thebingofi/web dev` in the background, `curl -sf -o /dev/null -w '%{http_code}\n' http://localhost:3000/` → `200`, then stop it.

- [ ] **Step 5: Commit**

```bash
git add -A apps/web video pnpm-workspace.yaml pnpm-lock.yaml
git commit -m "refactor: move web to apps/web on shared presets

Adopts the config package's tsconfig and ESLint presets (dependency-
boundary rules included), pins the Turbopack root to the monorepo root,
allow-lists the future app.thebingofi.xyz metadata host, and repoints the
video tool's asset sources. Route table is unchanged.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 10: Repository-wide formatting and the full Turborepo gate

**Files:**
- Modify: every formatted file (Prettier), `turbo.json` if a task name needs correcting

- [ ] **Step 1: Format once, as its own commit**

```bash
pnpm format
git status --short | wc -l
pnpm format:check
```
Expected: `format:check` passes. Review `git diff --stat` — only whitespace/quote/trailing-comma changes; no file should show content changes beyond formatting.

```bash
git add -A
git commit -m "style: apply Prettier across the repository

Formatting only, committed separately from the moves so rename detection
stays intact.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

- [ ] **Step 2: Run the whole graph exactly as CI will**

```bash
pnpm turbo run lint typecheck test build --continue 2>&1 | tail -30
pnpm format:check
```
Expected: every task succeeds for all eight workspaces (`config` has no tasks; `engine`, `protocol`, `chain`, `i18n`, `ui`, `server`, `web`), and the combined server + engine test totals equal the baseline (264 pass, 2 skipped). Fix anything red properly before continuing.

- [ ] **Step 3: Verify the dependency boundary rule actually fires**

```bash
echo 'import "../../../../packages/engine/src/index.ts";' > apps/web/src/lib/_boundary_probe.ts
pnpm --filter @thebingofi/web lint 2>&1 | grep -E "no-relative-packages|_boundary_probe" | head -3
rm apps/web/src/lib/_boundary_probe.ts
```
Expected: a lint error naming `import-x/no-relative-packages` on the probe file. If the rule does not fire, fix the ESLint preset (resolver settings) before continuing — the gate is a design requirement (§4.2).

No commit needed for this step (the probe is deleted); if a preset fix was required, commit it:
```bash
git add packages/config
git commit -m "fix(config): make the dependency-boundary lint rule resolve relative imports

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 11: CI — GitHub Actions and Dependabot

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/contracts.yml`, `.github/dependabot.yml`

- [ ] **Step 1: `ci.yml`**

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  checks:
    name: lint · typecheck · test · build
    runs-on: ubuntu-latest
    timeout-minutes: 25
    env:
      TURBO_TOKEN: ${{ secrets.TURBO_TOKEN }}
      TURBO_TEAM: ${{ vars.TURBO_TEAM }}
      # Build-time public config so `next build` has deterministic inputs.
      NEXT_PUBLIC_SERVER_URL: https://server-production-623e.up.railway.app
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .node-version
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - name: Turborepo (affected on PRs, everything on main)
        run: |
          if [ "${{ github.event_name }}" = "pull_request" ]; then
            pnpm turbo run lint typecheck test build --filter='...[origin/${{ github.base_ref }}]'
          else
            pnpm turbo run lint typecheck test build
          fi
      - run: pnpm format:check
```

- [ ] **Step 2: `contracts.yml`**

```yaml
name: Contracts

on:
  pull_request:
    paths:
      - "contracts/**"
      - "packages/chain/**"
      - ".github/workflows/contracts.yml"
  push:
    branches: [main]
    paths:
      - "contracts/**"
      - "packages/chain/**"

concurrency:
  group: contracts-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  forge:
    name: forge test · artifacts in sync
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
        with:
          submodules: recursive
      - uses: foundry-rs/foundry-toolchain@v1
        with:
          version: stable
      - name: forge fmt --check
        run: forge fmt --check
        working-directory: contracts
      - name: forge test
        run: forge test -vv
        working-directory: contracts
      - name: Regenerate packages/chain and fail on drift
        run: |
          ./contracts/export-artifacts.sh
          git diff --exit-code -- packages/chain
```

Before committing, run `forge fmt --check` locally from `contracts/`; if it reports differences, run `forge fmt` there and include the result in this commit (formatting only).

- [ ] **Step 3: `dependabot.yml`**

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
      day: monday
    groups:
      minor-and-patch:
        update-types: [minor, patch]
    open-pull-requests-limit: 5
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
      day: monday
```

- [ ] **Step 4: Validate YAML and commit**

```bash
node -e "const y=require('js-yaml')" 2>/dev/null || pnpm add -w -D js-yaml@^4.1.0
node -e "const y=require('js-yaml'),fs=require('fs');for(const f of ['.github/workflows/ci.yml','.github/workflows/contracts.yml','.github/dependabot.yml']){y.load(fs.readFileSync(f,'utf8'));console.log(f,'ok')}"
```
Expected: three `ok` lines. (`js-yaml` stays as a root devDependency for future workflow edits.)

```bash
git add .github package.json pnpm-lock.yaml contracts
git commit -m "ci: GitHub Actions for the monorepo and contracts, Dependabot

CI runs Turborepo lint/typecheck/test/build (affected packages on PRs) and
the Prettier check; the contracts workflow runs forge fmt/test and fails if
packages/chain drifts from the generated artifacts. Dependabot groups
minor/patch npm updates weekly.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 12: Documentation for the new layout and initial deployment runbook

**Files:**
- Move: `apps/web/README.md` stays (already moved with the app); `apps/server/API.md` stays
- Modify: `README.md`, `CLAUDE.md`, `BRIEF.md` (path references only), `apps/web/README.md` (path references only)
- Create: `DEPLOYMENT.md`

- [ ] **Step 1: Root `README.md` — replace the "Struktur", "Setup & Jalanin", "Test", and deploy sections with the new layout (English; the rest of the file is translated in Phase 4)**

Replace the `## Struktur` block with:
````md
## Repository layout

```
apps/
  landing/     Marketing site (Next.js) — thebingofi.xyz            [Phase 3]
  web/         Game app (Next.js) — app.thebingofi.xyz
  server/      Authoritative game server (Node 24, Socket.IO, HTTP JSON API) — Railway
packages/
  engine/      Pure game rules, bot AI, daily challenge, quest engine
  protocol/    Wire types shared by server and clients
  chain/       GIWA chain definition, generated typed ABIs, deployment addresses
  ui/          Tailwind theme tokens, brand assets, presentational primitives
  i18n/        Locale primitives
  config/      Shared tsconfig / ESLint / Prettier presets
contracts/     Solidity (Foundry) — SkillRegistry, SkillFactory, SkillCollection, Marketplace
docs/          Whitepaper (Mintlify)
engineering/   Design specs and implementation plans
video/         Intro film (Remotion; standalone npm project)
```

Apps depend only on `@thebingofi/*` packages — never on each other. Packages export TypeScript source; Next compiles them, the server bundles them with `tsup`.

## Develop

```bash
pnpm install
pnpm dev                                  # web :3000 + server :3001 via Turborepo
pnpm --filter @thebingofi/server dev      # or individually
pnpm --filter @thebingofi/web dev
```

## Verify

```bash
pnpm turbo run lint typecheck test build   # everything CI runs
pnpm format:check
pnpm test:contracts                        # forge test
./contracts/export-artifacts.sh            # regenerate packages/chain after a contract change
```
````

Update the two deploy sections: Vercel — "Root Directory = `apps/web`"; Railway — "build: `pnpm --filter @thebingofi/server build`, start: `pnpm --filter @thebingofi/server start`, see `DEPLOYMENT.md`". Replace remaining `web/` and `server/` path mentions with `apps/web/` and `apps/server/`; `contracts/abi/*.json` mentions become `packages/chain`.

- [ ] **Step 2: `CLAUDE.md` — update the "Arsitektur" and "Konvensi" path references**

In the `## Arsitektur` section replace the three bullets' leading paths: `contracts/` (unchanged), `server/` → `apps/server/`, `web/` → `apps/web/`; add bullets:
```md
- `packages/engine`, `packages/protocol`, `packages/chain`, `packages/ui`, `packages/i18n`, `packages/config` — shared workspace packages. Apps import only `@thebingofi/*`; never another app, never a relative path outside their own folder (ESLint enforces this).
- Design specs and plans: `engineering/specs`, `engineering/plans`. `docs/` is the public Mintlify site — do not put internal documents there.
```
In the suggested work-order section (formerly Indonesian copy), change step 1 to `Monorepo: pnpm workspaces + Turborepo (apps/*, packages/*)`. Leave the remaining Indonesian text for Phase 4.

- [ ] **Step 3: `BRIEF.md` and `apps/web/README.md` — paths only**

Replace `web/src/` → `apps/web/src/`, `web/README.md` → `apps/web/README.md`, `server/` → `apps/server/`, `server/API.md` → `apps/server/API.md`, `contracts/abi/` → `packages/chain/abi/` throughout both files. In `BRIEF.md` §3 add `packages/ui/` to the "Free to change" row (formerly Indonesian copy). In `apps/web/README.md`, the "Types from the server" section (formerly Indonesian copy) must now read: `import type { ... } from "@thebingofi/protocol"`, `import { ... } from "@thebingofi/engine"`, ABIs/addresses from `@thebingofi/chain`; remove the sentence about `@thebingofi/server` root imports.

- [ ] **Step 4: `DEPLOYMENT.md` (initial — Phase 5 completes domains and switch sequence)**

```md
# Deployment

Three deployables, one repository. Vercel projects use the Git integration with a Root Directory; Railway deploys from the repository root.

| Deployable | Platform | Root / build | Domain (target) |
| --- | --- | --- | --- |
| `apps/web` | Vercel project `thebingofi` | Root Directory `apps/web`; framework Next.js; Ignored Build Step `npx turbo-ignore` | `app.thebingofi.xyz` (alias `thebingofi.vercel.app` kept while metadata images point at it) |
| `apps/landing` | Vercel project `thebingofi-landing` (Phase 3) | Root Directory `apps/landing`; Ignored Build Step `npx turbo-ignore` | `thebingofi.xyz`, `www` → apex |
| `apps/server` | Railway service `server` | repository root; build `pnpm --filter @thebingofi/server build`; start `pnpm --filter @thebingofi/server start` (`railway.json`) | `server-production-623e.up.railway.app` |

## Environment

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SERVER_URL` | web | Railway server URL. Required in production. |
| `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_*_ADDRESS` | web | Optional overrides; defaults come from `@thebingofi/chain`. |
| `NEXT_PUBLIC_LANDING_URL` | web | Optional; header logo target. |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL` | landing | Required (Phase 3). |
| `PORT`, `RPC_URL`, `REGISTRY_ADDRESS`, `COLLECTION_ADDRESS`, `MARKETPLACE_ADDRESS`, `DATABASE_URL`, `ASSET_BASE_URL` | server | All optional; see `apps/server/README.md`. |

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
  Expected: install succeeds and `dist/index.js` exists. If pnpm rejects the lockfile, change the Railway build command to `pnpm install --frozen-lockfile --filter @thebingofi/server... && pnpm --filter @thebingofi/server build`.
- Rollback: Railway → Deployments → redeploy the previous successful deployment.

## Manual settings CI cannot enforce

- GitHub branch protection on `main`: require `CI / checks` and `Contracts / forge` to pass; require the branch to be up to date.
- Turborepo remote cache: `TURBO_TOKEN` secret and `TURBO_TEAM` variable in the repository settings (optional).
```

- [ ] **Step 5: Run the Railway scratch verification now, then commit**

Execute the scratch commands from `DEPLOYMENT.md` → Railway. Expected: `dist/index.js` listed. If it fails, apply the documented fallback build command in `railway.json` and record that in `DEPLOYMENT.md`.

```bash
git add README.md CLAUDE.md BRIEF.md apps/web/README.md DEPLOYMENT.md railway.json
git commit -m "docs: describe the apps/packages layout and add the deployment runbook

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P"
```

---

### Task 13: Phase 1 acceptance

- [ ] **Step 1: Full gate**

```bash
pnpm install --frozen-lockfile
pnpm turbo run lint typecheck test build 2>&1 | tail -15
pnpm format:check
pnpm test:contracts 2>&1 | tail -3
```
Expected: all green; `forge test` reports 52 passing.

- [ ] **Step 2: Test-count reconciliation against the Task 1 baseline**

```bash
pnpm --filter @thebingofi/engine test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)'
pnpm --filter @thebingofi/server test 2>&1 | grep -E '^ℹ (tests|pass|fail|skipped)'
pnpm --filter @thebingofi/chain test 2>&1 | grep -E '^ℹ (tests|pass|fail)'
pnpm --filter @thebingofi/i18n test 2>&1 | grep -E '^ℹ (tests|pass|fail)'
cat /tmp/bingofi-baseline-server-tests.txt
```
Expected: engine `pass` + server `pass` = 264 and server `skipped` = 2 (baseline), plus chain `pass 5` and i18n `pass 4`; `fail 0` everywhere.

- [ ] **Step 3: Manual gameplay smoke (both servers running)**

Start `pnpm dev`. In a browser at `http://localhost:3000`:
1. Enter a nickname → VS Bot Lv3 → draft → lock board → call numbers until someone wins → result screen shows the winner, "Play again" starts another bot match.
2. Open a second tab → Quick Match, 2 players, in both tabs → both land in the same room, draft auto-starts, calls alternate between tabs, the winner is announced in both.
3. `/market` loads the five skills with prices; `/daily` accepts a board and shows a score and leaderboard; `/plaza` shows history; `/quests` lists quests.
Record the result in the PR description. Stop the dev servers.

- [ ] **Step 4: Open the PR**

```bash
git push -u origin HEAD
gh pr create --title "Phase 1: monorepo restructure (apps/ + packages/ + Turborepo)" --body "$(cat <<'EOF'
Implements Phase 1 of engineering/specs/2026-08-31-monorepo-fe-split-design.md.

- apps/web, apps/server; packages/engine, protocol, chain, ui, i18n, config
- Turborepo task graph, Prettier, ESLint dependency-boundary rules
- Server bundled with tsup for production; Railway build/start updated
- Generated typed ABIs + deployments (contracts/export-artifacts.sh) with a CI drift check
- GitHub Actions CI + contracts workflow, Dependabot
- Zero behaviour change: 264 tests pass (engine + server), web route table identical

Manual smoke: VS Bot to victory ✅ · Quick Match across two tabs ✅ · market/daily/plaza/quests load ✅

Deployment: before merging, switch Vercel project `thebingofi` Root Directory to `apps/web` (see DEPLOYMENT.md).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P
EOF
)"
```
(Work happens on a branch `phase-1/restructure` created at the start of execution; if execution began on `main`, create the branch before pushing: `git switch -c phase-1/restructure`.)

---

## Self-review against the spec

- §4 layout — Tasks 3–9 produce every directory listed; `apps/landing` is Phase 3 by design.
- §4.2 rules — Task 2 presets + Task 10 Step 3 probe.
- §5.1–5.6 packages — Tasks 3–7 and 2; `EngineError`, `LocalizedText`, `ErrorCode`, `LOCALES=["en","ko"]`, vocabulary dictionaries are Phase 2 (spec §16).
- §6 build/runtime — Tasks 1 (turbo), 8 (tsup, dev smoke), 9 (`transpilePackages`, `turbopack.root`).
- §12 deployment — Tasks 8, 12 (Railway, runbook, scratch verification); Vercel switch sequence documented, executed at merge.
- §13 CI/tooling — Tasks 2, 10, 11.
- §16 Phase 1 acceptance — Task 13.
- Type consistency: `resolveChainAddresses(env, deployment: Deployment | null)` is used identically in Task 5's implementation, its tests, and `index.ts`; `Logo`/`SkillArt` props match between definition and use; `LOCALES`/`negotiateLocale` names match between test and implementation.
