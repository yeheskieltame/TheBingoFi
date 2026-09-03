# Wave 2 Surfaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the remaining surfaces into the launcher's product language: Plaza → Clubhouse (user-facing rename + redirect), a shared PageHeader cohesion pass, an own-account `/profile` page, and the deferred wave-1 fixes.

**Architecture:** Surface-only rename (route, nav, copy — internal `plaza` identifiers and the wire protocol untouched); one new shared `PageHeader` shell component applied to Market/Clubhouse/Daily/Profile (Quests keeps its bespoke HUD window); `/profile` composes existing hooks (`useProgression`, quest/skill hooks) — no new backend except a 400-validation guard on two existing routes.

**Tech Stack:** Next.js 16 (App Router `redirects()`), TypeScript strict, Tailwind v4 night/frost tokens, `node --test`.

**Spec:** `engineering/specs/2026-09-03-wave-2-surfaces-design.md`

## Global Constraints

- Server authoritative; no invented numbers. Free-to-play copy; UI copy en+ko only (mirrored key structure; new Korean flagged for native review); code/comments/docs English; `pnpm lang:check` green.
- No new dependencies. No DOM test harness — UI logic tests are pure-`.ts` extractions (`node --test`).
- **Internal identifiers keep `plaza`** (protocol types, socket events, server module/table, `Plaza*` components/hooks, localStorage keys). Only the user-facing surface renames: route, nav href, dictionary section + copy, landing copy.
- `/plaza` → `/clubhouse` redirect is permanent and query-preserving (Next `redirects()`).
- `/profile` never puts an accountId in a URL or share surface; public sharing stays on `/profile/<address>`.
- The live match tree (`app/play/match/page.tsx`) stays untouched.
- Night/frost vocabulary as established by Home/Play (bg-night-soft cards, frost/ice borders, `font-display` headings, 10px tracked uppercase micro-labels).
- Update `apps/web/README.md` component table + route map for every change; refresh the three test-totals lines (CLAUDE.md, root README, apps/web README) once at the end.

---

### Task 1: 400-validation for non-UUID `:playerId` (server)

**Files:**
- Modify: `apps/server/src/api/http.ts` (both `/quests/progress/` and `/progression/` handlers)
- Test: `apps/server/src/api/http.test.ts`

**Interfaces:**
- Consumes: existing `HttpError(400, message, "INVALID_PAYLOAD")` pattern in `http.ts`.
- Produces: both routes return `400 INVALID_PAYLOAD` for a non-UUID id, before any store call.

- [ ] **Step 1: Failing tests** in `http.test.ts` (mirror the file's existing request-helper style): GET `/progression/not-a-uuid` → 400, `error.code === "INVALID_PAYLOAD"`; GET `/quests/progress/not-a-uuid` → 400 likewise; a valid random UUID still returns 200 zeroed (existing behavior).
- [ ] **Step 2: Implement** — one module-level helper in `http.ts`:

```ts
/** Both :playerId routes key stores by the uuid accountId (players.id) - reject garbage before it can 500 the Postgres path (uuid column comparison). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requirePlayerId(pathname: string, prefix: string): string {
  const playerId = decodeURIComponent(pathname.slice(prefix.length));
  if (!UUID_RE.test(playerId)) throw new HttpError(400, "playerId must be a UUID", "INVALID_PAYLOAD");
  return playerId;
}
```

Use it in both handlers (replacing their inline slice + empty-check).
- [ ] **Step 3: Run** — `pnpm --filter @thebingofi/server test` (all green) and `pnpm --filter @thebingofi/server typecheck lint`.
- [ ] **Step 4: Commit** — `fix(server): 400 for non-UUID :playerId on progression and quest-progress routes`

---

### Task 2: Clubhouse rename (route, redirect, nav, copy)

**Files:**
- Move: `apps/web/src/app/plaza/page.tsx` → `apps/web/src/app/clubhouse/page.tsx` (`git mv`; update its doc comment to say Clubhouse (née Plaza), logic untouched)
- Modify: `apps/web/next.config.ts` (add `redirects()`)
- Modify: `apps/web/src/lib/shellNav.ts` + `shellNav.test.ts` (href `/plaza` → `/clubhouse`)
- Modify: `apps/web/src/i18n/en.ts` + `ko.ts` (section `plaza` → `clubhouse`; every consumer's `strings[locale].plaza` reference updated; user-facing copy says Clubhouse / 클럽하우스)
- Modify: every web file whose USER-FACING copy or link says Plaza/`/plaza` — find with `grep -rn "plaza\|Plaza" apps/web/src` and touch only links/copy/comments describing the surface (component/hook/type/storage identifiers stay)
- Modify: `apps/landing/src/i18n/en.ts` + `ko.ts` (+ `apps/landing/src/components/Social.tsx` if it hardcodes the word) — Plaza mentions become Clubhouse in both locales

**Interfaces:**
- Consumes: `SHELL_NAV_ITEMS` from wave 1.
- Produces: `/clubhouse` route; `/plaza` 308-redirects with query preserved; Task 3 styles `app/clubhouse/page.tsx`.

- [ ] **Step 1: Failing test** — update `shellNav.test.ts`: CLUBHOUSE item href is `/clubhouse`; active-state test for `/clubhouse`.
- [ ] **Step 2: Move + rewire** — `git mv`; `shellNav.ts` href; in `next.config.ts` add:

```ts
async redirects() {
  // Wave 2 (spec §1): the social surface renamed Plaza → Clubhouse; permanent,
  // query-preserving so every previously shared /plaza link keeps working.
  return [{ source: "/plaza", destination: "/clubhouse", permanent: true }];
},
```

- [ ] **Step 3: Dictionary rename** — rename the `plaza` section to `clubhouse` in `en.ts`/`ko.ts`, update titles/copy (EN "Clubhouse", KO "클럽하우스"), then update every `strings[locale].plaza`/`.plaza` dictionary consumer (grep `\.plaza\b` in `apps/web/src`). `usePlazaShare`'s share text and MatchResult/daily share-CTA copy that say "Plaza" become "Clubhouse". Keep the `KO_INTENTIONALLY_LATIN` list in `dictionary.test.ts` consistent.
- [ ] **Step 4: Landing copy** — update the landing dictionaries' (and Social.tsx's, if hardcoded) Plaza mentions to Clubhouse (en+ko); any landing link to `app.thebingofi.xyz/plaza` targets `/clubhouse` directly.
- [ ] **Step 5: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm --filter @thebingofi/landing test typecheck lint`, `pnpm lang:check`, `pnpm format:check`. Dev-server: `/clubhouse` renders the feed; `curl -I localhost:3000/plaza?x=1` → 308 to `/clubhouse?x=1`.
- [ ] **Step 6: Commit** — `feat(web,landing): Plaza surface renamed Clubhouse (/clubhouse + permanent redirect)`

---

### Task 3: PageHeader cohesion pass + deferred Home fixes

**Files:**
- Create: `apps/web/src/components/shell/PageHeader.tsx`
- Modify: `apps/web/src/app/market/page.tsx`, `apps/web/src/app/clubhouse/page.tsx`, `apps/web/src/app/daily/page.tsx` (adopt PageHeader; spacing/copy cohesion)
- Modify: `apps/web/src/app/quests/page.tsx` ONLY if a real mismatch is found (its HUD window stays)
- Modify: `apps/web/src/components/home/DashboardCards.tsx` (owned-skills art via `useSkillMetadata`, webp fallback)
- Modify: `apps/web/src/app/play/page.tsx` (Ranked card: drop `tabIndex={0}`/`role="button"`, keep `aria-label` + `aria-disabled` on a plain element)
- Modify: `apps/web/src/i18n/en.ts`/`ko.ts` (home-specific nickname hint key; PageHeader micro-labels if new keys are needed)
- Modify: `apps/web/src/components/home/PlayerBanner.tsx` (use the new hint key)
- Modify: `apps/web/README.md` (PageHeader row; fix the `useProgression` "consumed by PlayerBanner" phrasing — `app/page.tsx` consumes, banner receives props)

**Interfaces:**
- Consumes: night/frost tokens; `useSkillMetadata(skillIds)` as used by `market/page.tsx`.
- Produces: `PageHeader({ label, title, action?, children? })` — Task 4's `/profile` uses it.

- [ ] **Step 1: PageHeader** — presentational only:

```tsx
/** Shared content-surface header (wave 2 spec §2): micro-label + display title
 *  + optional right-side action, matching Home/Play's vocabulary. */
export default function PageHeader({ label, title, action }: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ice/50">{label}</p>
        <h1 className="font-display text-2xl font-bold tracking-tight text-frost sm:text-3xl">{title}</h1>
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </header>
  );
}
```

(Exact props type in the file; adjust classes only to match real neighbors.)
- [ ] **Step 2: Adopt** on market/clubhouse/daily — replace each page's ad-hoc heading block, moving any action buttons into `action`. Judge quests against the shared language; leave its HUD window unless something genuinely clashes (report what you decided).
- [ ] **Step 3: Home fixes** — owned-skills tiles use `useSkillMetadata` art with the webp fallback (mirror `market/page.tsx`'s usage); Ranked card a11y change; home nickname hint copy (`home.nicknameHint` en+ko, banner uses it); README phrasing fix.
- [ ] **Step 4: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm lang:check`, `pnpm format:check`; dev-server visual pass on all touched pages (desktop + narrow).
- [ ] **Step 5: Commit** — `feat(web): PageHeader cohesion pass + deferred home/play fixes`

---

### Task 4: Own-account `/profile` page

**Files:**
- Create: `apps/web/src/app/profile/page.tsx` (own account; `/profile/[address]` untouched)
- Create: `apps/web/src/lib/profileStats.ts` + `profileStats.test.ts` (pure derivations)
- Modify: `apps/web/src/components/shell/PlayerChip.tsx` ("My Profile" → `/profile`, shown for guests too)
- Modify: `apps/web/src/i18n/en.ts`/`ko.ts` (new `myProfile` section — keep the existing `profile` section for the public page)
- Modify: `apps/web/README.md` (route map + components)

**Interfaces:**
- Consumes: `useProgression()` (`ProgressionView | null`), `useQuests()` (`quests`, `progress`), `useSkillCatalog`/`useSkillOwnership`/`useWallet`, `NicknameField` + `getStoredNickname`/`setStoredNickname`, `avatarTint`, `PageHeader` (Task 3), `xpPercent` from `lib/playerChip.ts`.
- Produces: `/profile` route; `profileStats.ts` exports `questSummary(progress: readonly QuestProgress[] | null): { completed: number; total: number } | null` (null when no data — render a dash, never zeros that lie) and any other display derivation the page needs.

- [ ] **Step 1: Failing tests** — `profileStats.test.ts`: `questSummary(null)` → null; counts completed vs total from a mixed list; empty list → `{ completed: 0, total: 0 }`.
- [ ] **Step 2: Page** — client component composing: `PageHeader` (label MY PROFILE / title = nickname or guest copy); identity card (avatar tint disc, inline nickname edit via the existing pattern); stats card from `useProgression` (level ring or `Lv N`, XP bar via `xpPercent`, season points, W/P — skeleton while `progression === null` for a known account); quest summary line (from `questSummary`, links `/quests`); wallet section — linked: owned-skills grid reusing the public page's collection components + a "view public profile" link to `/profile/<address>`; guest: link-wallet nudge. No accountId ever rendered into a URL or share text.
- [ ] **Step 3: PlayerChip** — "My Profile" menu item always visible, href `/profile` (drop the wallet-gated `/profile/${wallet.address}` link).
- [ ] **Step 4: i18n** — `myProfile` section en+ko (heading, guest fallback, stats labels reusing `home` vocabulary where identical — don't duplicate keys that exist; Korean flagged for native review).
- [ ] **Step 5: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm lang:check`, `pnpm format:check`; dev-server: `/profile` as guest (zero-state honest), with wallet (collection shows); `/profile/<address>` unchanged.
- [ ] **Step 6: Commit** — `feat(web): own-account /profile page; PlayerChip links it`

---

### Final verification (before the whole-branch review)

- Refresh the three test-totals lines (CLAUDE.md, root README.md, apps/web/README.md) to the new numbers in one docs commit.
- `pnpm turbo run lint typecheck test build` all green; `pnpm format:check`; `pnpm lang:check`.
- Manual smoke: `/plaza?x=1` → 308 → `/clubhouse?x=1`; Clubhouse feed posts as guest; `/profile` guest + wallet; Home skills art real; Ranked still inert.
