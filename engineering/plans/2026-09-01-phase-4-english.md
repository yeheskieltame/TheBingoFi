# Phase 4 — English-only Codebase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every source comment, document, log, and caption in the repository is English (UI copy stays `en` + `ko`), enforced by `scripts/check-language.mjs` in CI — spec `engineering/specs/2026-08-31-monorepo-fe-split-design.md` §14 and §16 Phase 4.

**Architecture:** A dependency-free Node checker (`scripts/lib/language.mjs` pure scanner + `scripts/check-language.mjs` CLI over `git ls-files`) with a stop-list of Indonesian function words and an allowlist file for genuine false positives. Translation is split into six independent groups with disjoint file sets so they can run as parallel agents in the same working tree; each group's diff is reviewed for fidelity (no meaning drift, no dropped facts, glossary-consistent terms) and must pass the checker on its own paths before the CI gate is switched on last.

**Tech Stack:** Node 24 (`node:test`, `node:fs`, `node:child_process`), Prettier (Markdown is formatted — every translated `.md` must pass `format:check`), GitHub Actions.

## Global Constraints

- Branch `phase-4/english`, stacked on `phase-3/landing` (base `85324e0`). Every commit carries the trailers `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01UE17FGqujWpNWpL12hqQ9P`.
- Scope: comments, JSDoc/NatSpec, Markdown, CSS comments, `.env.example` comments, engineering plans/specs. UI dictionaries (`apps/web/src/i18n/{en,ko}.ts`, `apps/landing/src/i18n/{en,ko}.ts`, `packages/i18n/src/vocabulary/*`) are NOT touched. No identifier renames (the inventory found none in Indonesian). No behaviour change: `git diff --stat` per group must show only comment/doc lines; test counts stay engine 104 · server 170 (168 + 2 skip) · web 53 · landing 14 · i18n 12 · chain 5 · contracts 52.
- Translation rules: faithful, complete, technical register; keep every fact, number, path, code sample, table, link, and heading structure; do not "improve" designs or drop sections; do not add claims. Where a passage is stale (pre-Phase-1 paths, `strings.ts`, "id/en"), update it to the current truth and list the change in the report. Product/brand nouns unchanged (TheBingoFi, GIWA, GASOK, Dojang, GIWA ID, skill names).
- Glossary (spec §14, binding for every group): draft phase · call (a number) / called numbers · mark / marked cell · daub · line · B-I-N-G-O letters · board · seat · room code · host · loadout · charge · Nullify window · turn · opponent · guest play · wallet link · entitlement · share card · streak · season · quest · Daily Challenge · Plaza · Marketplace · public profile · matchmaking · Quick Match · Room Browser · Create Room · VS Bot · casual / standard mode · ranked (only where the source says it).
- Parallel safety (Tasks 2–7 run concurrently in ONE working tree): touch only the files listed for your group; stage with explicit paths (`git add <file>…`), never `git add -A`/`-u`/`.`; never `git stash`, `checkout`, `reset`, `rebase`, or `pnpm install`; if `git commit` fails with `index.lock`, wait 2–5 s and retry (up to 5×); do not run `pnpm turbo run build`/`next build` (only `lint`, `typecheck`, `test` for your workspace and `prettier --check <your files>`).
- Checker usage per group: `node scripts/check-language.mjs <path>…` restricted to your files must print nothing and exit 0 before you commit; add an allowlist entry ONLY for a genuine false positive (English text that happens to contain a stop word), never to skip untranslated text.
- Gate at the end (Task 8): `pnpm turbo run lint typecheck test build --continue` (27/27) · `pnpm format:check` · `node scripts/check-language.mjs` on the whole repo · `pnpm test:contracts` (52).
- macOS/BSD tooling; never rely on `grep -E` leading-alternation patterns; the checker is Node, not grep.

---

### Task 1: Language checker (`scripts/check-language.mjs`) with tests

**Files:**
- Create: `scripts/lib/language.mjs`, `scripts/lib/language.test.mjs`, `scripts/check-language.mjs`, `scripts/check-language.allow`
- Modify: root `package.json` (`"lang:check": "node scripts/check-language.mjs"`, `"test:scripts": "node --test \"scripts/**/*.test.mjs\""`), `.prettierignore` only if the `.allow` file needs excluding (it is plain text; Prettier ignores unknown extensions — verify), `README.md` Verify section adds `pnpm lang:check` (English line only)

**Interfaces:**
- Produces: `scanText(text: string, options?: { stopWords?: readonly string[]; allow?: readonly AllowRule[]; file?: string }): Hit[]` where `Hit = { line: number; word: string; text: string }`; `parseAllowlist(text): AllowRule[]` with rules `path` (whole file), `path:word`, `path:/regex/` (line regex); `DEFAULT_STOP_WORDS`; `TEXT_EXTENSIONS`; `EXCLUDED_PREFIXES`. CLI: `node scripts/check-language.mjs [path…]` — scans tracked files under the given paths (default: repo), prints `file:line: word — <line text trimmed to 120 chars>` per hit, exit 1 if any hit, 0 otherwise; `--list-words` prints the stop-list.

- [ ] **Step 1: Write the failing tests**

`scripts/lib/language.test.mjs`:

```js
import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_STOP_WORDS, parseAllowlist, scanText } from "./language.mjs";

test("flags whole-word, case-insensitive Indonesian function words with line numbers", () => {
  const hits = scanText("// Papan pemain disusun saat draft\nconst x = 1;\n/* Yang penting */");
  assert.deepEqual(
    hits.map((h) => [h.line, h.word]),
    [
      [1, "pemain"],
      [1, "saat"],
      [3, "yang"],
    ],
  );
});

test("does not flag English words that merely contain a stop word", () => {
  assert.deepEqual(scanText("// initial payload: dataset, itemize, bisection"), []);
  assert.deepEqual(scanText("const skill = registry.getSkill(id); // Skill NFT catalog"), []);
});

test("allowlist rules: whole file, file:word, file:/regex/", () => {
  const allow = parseAllowlist(["docs/glossary.md", "src/a.ts:agar", "src/b.ts:/stop-list: .*yang/"].join("\n"));
  assert.deepEqual(scanText("yang untuk", { allow, file: "docs/glossary.md" }), []);
  assert.deepEqual(
    scanText("agar plate; yang", { allow, file: "src/a.ts" }).map((h) => h.word),
    ["yang"],
  );
  assert.deepEqual(scanText("stop-list: yang, untuk", { allow, file: "src/b.ts" }), []);
  assert.equal(scanText("stop-list: yang, untuk", { allow, file: "src/c.ts" }).length, 2);
});

test("allowlist parser ignores blank lines and # comments", () => {
  assert.deepEqual(parseAllowlist("# comment\n\nsrc/a.ts:agar\n"), [{ path: "src/a.ts", word: "agar" }]);
});

test("the default stop-list contains the spec's words and not the product noun skill", () => {
  for (const w of ["yang", "untuk", "dengan", "tidak", "pemain", "papan", "giliran"]) assert.ok(DEFAULT_STOP_WORDS.includes(w), w);
  assert.ok(!DEFAULT_STOP_WORDS.includes("skill"));
});
```

Run: `node --test "scripts/**/*.test.mjs"` → FAIL (module missing).

- [ ] **Step 2: Implement `scripts/lib/language.mjs`**

```js
/**
 * Pure text scanner behind scripts/check-language.mjs (spec §14).
 * Whole-word, case-insensitive matches against a stop-list of high-frequency
 * Indonesian function words; an allowlist suppresses genuine false positives.
 */

export const DEFAULT_STOP_WORDS = Object.freeze([
  "yang", "untuk", "dengan", "tidak", "supaya", "karena", "sudah", "belum", "hanya", "kalau", "jadi", "bisa",
  "saat", "lewat", "tiap", "semua", "adalah", "akan", "harus", "wajib", "bukan", "sendiri", "pemain", "papan",
  "angka", "giliran", "dipakai", "tanpa", "dalam", "sehingga", "agar", "tetap", "jangan", "lihat", "pakai",
  "tambah", "ubah", "hapus", "dari", "pada", "ini", "itu", "juga", "atau", "oleh", "sebelum", "setelah",
  "ketika", "masih", "lalu", "kemudian", "kalian", "kita", "kami", "mereka", "sekarang", "nanti", "dulu",
  "cuma", "biar", "gimana", "kenapa", "bagaimana", "misal", "contoh", "catatan", "aturan", "menang", "kalah",
  "peluang", "bikin", "buat", "sudah", "belum", "pemain",
].filter((w, i, a) => a.indexOf(w) === i));

export const TEXT_EXTENSIONS = Object.freeze([
  ".ts", ".tsx", ".js", ".mjs", ".cjs", ".sol", ".md", ".mdx", ".css", ".json", ".yml", ".yaml", ".sh", ".toml",
]);

/** Path prefixes never scanned (generated, vendored, binary-heavy). */
export const EXCLUDED_PREFIXES = Object.freeze([
  "node_modules/", "pnpm-lock.yaml", "video/public/", "video/package-lock.json", "contracts/lib/", "contracts/out/",
  ".superpowers/", "apps/web/public/", "packages/ui/assets/",
]);

/** @typedef {{ path: string; word?: string; pattern?: RegExp }} AllowRule */

export function parseAllowlist(text) {
  const rules = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf(":");
    if (idx === -1) {
      rules.push({ path: line });
      continue;
    }
    const path = line.slice(0, idx);
    const rest = line.slice(idx + 1);
    if (rest.startsWith("/") && rest.endsWith("/") && rest.length > 1) rules.push({ path, pattern: new RegExp(rest.slice(1, -1)) });
    else rules.push({ path, word: rest.toLowerCase() });
  }
  return rules;
}

function allowed(rules, file, word, lineText) {
  return rules.some(
    (r) => r.path === file && (r.word === undefined && r.pattern === undefined || r.word === word || (r.pattern !== undefined && r.pattern.test(lineText))),
  );
}

export function scanText(text, { stopWords = DEFAULT_STOP_WORDS, allow = [], file = "" } = {}) {
  const pattern = new RegExp(`\\b(${stopWords.join("|")})\\b`, "gi");
  const hits = [];
  text.split("\n").forEach((lineText, i) => {
    for (const m of lineText.matchAll(pattern)) {
      const word = m[1].toLowerCase();
      if (!allowed(allow, file, word, lineText)) hits.push({ line: i + 1, word, text: lineText });
    }
  });
  return hits;
}
```

(Keep the stop-list exactly the spec's words plus the extra function words above; dedupe; NEVER include `skill`.)

- [ ] **Step 3: Implement the CLI `scripts/check-language.mjs`**

```js
#!/usr/bin/env node
/** Fails when any tracked text file contains Indonesian (spec §14). Usage: node scripts/check-language.mjs [path…] [--list-words] */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_STOP_WORDS, EXCLUDED_PREFIXES, TEXT_EXTENSIONS, parseAllowlist, scanText } from "./lib/language.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
if (args.includes("--list-words")) {
  console.log(DEFAULT_STOP_WORDS.join("\n"));
  process.exit(0);
}
const scopes = args.filter((a) => !a.startsWith("--"));
const allowPath = path.join(root, "scripts", "check-language.allow");
const allow = existsSync(allowPath) ? parseAllowlist(readFileSync(allowPath, "utf8")) : [];

const tracked = execFileSync("git", ["ls-files", "-z", "--", ...(scopes.length ? scopes : ["."])], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((f) => TEXT_EXTENSIONS.includes(path.extname(f)) || f.endsWith(".env.example"))
  .filter((f) => !EXCLUDED_PREFIXES.some((p) => f === p || f.startsWith(p)));

let total = 0;
for (const file of tracked) {
  const text = readFileSync(path.join(root, file), "utf8");
  for (const hit of scanText(text, { allow, file })) {
    total += 1;
    console.log(`${file}:${hit.line}: ${hit.word} — ${hit.text.trim().slice(0, 120)}`);
  }
}
if (total > 0) {
  console.error(`\ncheck-language: ${total} hit(s). Translate the text or add a justified entry to scripts/check-language.allow.`);
  process.exit(1);
}
```

`scripts/check-language.allow` initial content:

```
# Genuine false positives only — one rule per line: <path> | <path>:<word> | <path>:/<line regex>/
# The spec documents the stop-list itself.
engineering/specs/2026-08-31-monorepo-fe-split-design.md:/stop-list of/
```

- [ ] **Step 4: Run tests, then the CLI against the repo to produce the baseline inventory**

`node --test "scripts/**/*.test.mjs"` → 5 passing. `node scripts/check-language.mjs | tail -1` → non-zero with the current hit count (expected: hundreds — this is the Phase 4 backlog; paste the per-group counts into the report using `node scripts/check-language.mjs apps/web/src | wc -l` etc. for the seven group scopes in Tasks 2–7).

- [ ] **Step 5: Root scripts + README line; Prettier; commit**

`pnpm format` on the new files; `pnpm format:check`.

```bash
git add scripts package.json README.md
git commit -m "chore: language checker (scripts/check-language.mjs) with tests and allowlist"
```

---

### Task 2 (parallel group A): `apps/web/src` comments

**Files (only these):** every file under `apps/web/src` that the checker reports (≈37 files; run `node scripts/check-language.mjs apps/web/src` for the exact list), plus `apps/web/next.config.ts`, `apps/web/README.md` is NOT yours (Task 7), `apps/web/src/i18n/*` is NOT yours (dictionaries are en/ko already — if the checker flags a comment inside them, translate only that comment).

**Steps:**
1. `node scripts/check-language.mjs apps/web/src apps/web/next.config.ts` → list.
2. Translate every Indonesian comment/JSDoc in place, preserving intent and any referenced CONCEPT.md section numbers; keep code untouched (`git diff` must show only comment lines — verify with `git diff -U0 apps/web | grep '^[+-]' | grep -v '^[+-][+-]' | grep -vE '^\+\s*(//|/\*|\*)|^-\s*(//|/\*|\*)'` printing nothing except JSX comment braces).
3. `pnpm --filter @thebingofi/web lint`, `typecheck`, `test` (53) — unchanged.
4. Checker on your paths → empty. `pnpm prettier --check <your files>`.
5. Commit: `docs(web): English comments across apps/web/src`.

---

### Task 3 (parallel group B): server, packages, contracts tests

**Files (only these):** `apps/server/src/**` files the checker reports (≈7), `apps/server/README.md`, `packages/engine/src/**` (quest.ts, bot.ts, daily/challenge.ts, …), `packages/protocol/src/**` (protocol.ts, …), `packages/ui/styles/theme.css`, `packages/ui/src/**` if flagged, `contracts/test/BaseTest.sol`, `contracts/test/SkillRegistry.t.sol`, root `.env.example`.

**Steps:** as Task 2 with `pnpm --filter @thebingofi/server lint typecheck test` (run separately; 170 = 168 + 2 skip), `pnpm --filter @thebingofi/engine test` (104), `pnpm --filter @thebingofi/protocol typecheck`, `pnpm --filter @thebingofi/ui lint typecheck`, `forge fmt --check --root contracts` and `pnpm test:contracts` (52). Commit: `docs(server,packages,contracts): English comments`.

---

### Task 4 (parallel group C): `video/src` director's comments

**Files (only these):** `video/src/**` (≈20 files), `video/remotion.config.ts`, `video/scripts/sync-assets.mjs`, `video/tsconfig.json` if flagged. NOT `video/README.md` (Task 7).

**Steps:** translate comments only (on-screen captions are already English — confirm `grep -n 'text="' video/src/scenes/*.tsx` shows only English and report it; no re-render is needed, state this explicitly). `cd`-free check: `npm --prefix video run typecheck` (Node 24 required; if the local Node is 25+, run it with `npx -p node@24`… or report the constraint and rely on `tsc --noEmit -p video/tsconfig.json` via `pnpm exec tsc`? — use whatever gives a real typecheck and say which). Checker on `video/src` → empty. Prettier: `video/` is outside the workspace — check `.prettierignore`; if Prettier covers it, `pnpm prettier --check video/src`. Commit: `docs(video): English director's comments`.

---

### Task 5 (parallel group D, most capable model): root documents — `README.md`, `CLAUDE.md`, `CONCEPT.md`, `BRIEF.md`, `engineering/*`

**Files (only these):** `README.md` (translate the remaining Indonesian sections; keep the English ones), `CLAUDE.md` (REWRITE in English around the current layout: summary, non-negotiable rules — non-gambling, no wagering mechanics, server-authoritative, on-chain = ownership only — game rules, skill system, social/live-ops requirements, architecture per spec §4 with the real package list and `apps/landing`, GIWA chain facts, conventions incl. the language policy and `pnpm lang:check`, the phase status and PR ordering, suggested next work; keep every fact from the current file), `CONCEPT.md` (full faithful translation; it is the design source of truth — keep section numbering because code comments cite "CONCEPT.md §N"), `BRIEF.md` (translate and refresh stale facts: `strings.ts` → `apps/web/src/i18n/{en,ko}.ts`, "id/en" → "en/ko", test totals, paths), `engineering/plans/2026-08-31-phase-1-restructure.md`, `…phase-2-i18n.md`, `2026-09-01-phase-3-landing.md`, `engineering/specs/2026-08-31-monorepo-fe-split-design.md` (translate the few Indonesian fragments; the stop-list line is allowlisted by Task 1).

**Steps:** translate; keep Markdown structure, anchors, tables, mermaid; `pnpm prettier --write <files>` then `--check`; checker on the files → empty; verify every relative link in the four root docs still resolves (`node -e` script or manual `ls`); commit `docs: English README, CLAUDE.md, CONCEPT.md, BRIEF.md, engineering docs`.

---

### Task 6 (parallel group E1, most capable model): `apps/server/API.md`

**Files (only these):** `apps/server/API.md` (1264 lines — the FE contract; sections added in Phase 2/3 are already English).

**Steps:** full faithful translation keeping every heading, table, code block, event/field name, error-code table, and section order (other docs link to its anchors — recompute anchors only if a heading text changes and update in-file links; do not rename headings that are linked from `README.md`, `BRIEF.md`, `docs/`; check with `grep -rn "API.md#" README.md BRIEF.md docs apps`). Prettier; checker; commit `docs(server): English API.md`.

---

### Task 7 (parallel group E2): `apps/web/README.md`, `contracts/README.md`, `video/README.md`

**Files (only these):** the three READMEs.

**Steps:** faithful translation; refresh stale facts you encounter (paths, `strings.ts`, id/en, totals) and list them; keep the component/props tables in `apps/web/README.md` intact (the UI team relies on them); Prettier; checker; commit `docs: English READMEs for web, contracts, video`.

---

### Task 8: CI gate + Phase 4 acceptance

**Files:**
- Modify: `.github/workflows/ci.yml` (in the `checks` job, after `format:check`: `- run: pnpm test:scripts` and `- run: pnpm lang:check`), `DEPLOYMENT.md` or `README.md` Verify list if not already mentioning `pnpm lang:check`.

**Steps:**
1. Merge state: all six group commits present on `phase-4/english`; `git status` clean.
2. `node scripts/check-language.mjs` on the whole repository → exit 0, no output. If hits remain, they are missed files — assign back to the owning group (fix round), never allowlist.
3. `pnpm turbo run lint typecheck test build --continue` (27/27) with totals engine 104 · server 170 (168+2) · web 53 · landing 14 · i18n 12 · chain 5; `pnpm test:scripts` (5); `pnpm format:check`; `pnpm test:contracts` (52); `pnpm install --frozen-lockfile` no drift.
4. `docs/` cross-references: script over `docs/**/*.mdx` + `docs.json` extracting repo-relative paths (`apps/…`, `packages/…`, `contracts/…`, `CONCEPT.md`, `README.md`, `API.md`) and asserting each exists; list results.
5. Sanity read: `CLAUDE.md` renders the current layout and rules; `CONCEPT.md` section numbers unchanged (`grep -c '^## ' CONCEPT.md` before/after equal — take the "before" from `git show 85324e0:CONCEPT.md`).
6. Behaviour-only-comments proof: `git diff 85324e0..HEAD --stat -- '*.ts' '*.tsx' '*.sol' '*.css' '*.mjs'` and a spot check that no non-comment line changed in five random files (`git diff -U0 85324e0..HEAD -- <file> | grep '^[+-]' | grep -v '^[+-][+-]'`).
7. Spec §16 Phase 4 acceptance table: language check passes on the whole repository (PASS + output); `docs/` cross-references resolve (PASS + list); test counts unchanged (PASS + numbers).
8. Commit `ci: language check gate`; report.

---

## Self-review against the spec

- §14 policy + checker + allowlist + CI → Tasks 1, 8. Directory groups per §16 Phase 4 → Tasks 2–7 (video captions are already English; the phase's "re-render captions" item is moot and is stated as such in the PR). `CLAUDE.md` rewrite → Task 5. `docs/` cross-reference check + unchanged test counts → Task 8.
- Deviations to state in the PR: `skill` is deliberately absent from the stop-list (product noun); `EXCLUDED_PREFIXES` adds `apps/web/public/` and `packages/ui/assets/` (binary art); engineering plans/specs are translated too (they are tracked text and would otherwise fail the gate).
