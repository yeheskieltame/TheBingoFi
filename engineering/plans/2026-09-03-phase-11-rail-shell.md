# Phase 11 Rail Shell & Market Storefront Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adopt the user's reference layout — slim icon-only left rail, right rail of live modules, greeting-led content — and rebuild Market as an art-forward storefront.

**Architecture:** GameShell reshapes (left rail shrinks to icons; a new right rail composes three self-isolated modules fed by existing + one new read-only endpoint `GET /plaza/recent`); Market keeps every data hook and buy behavior but its presentation is rebuilt (one wide hero + art-forward cards). Palette stays night/frost — this phase changes shape, not color.

**Tech Stack:** Next.js 16, TypeScript strict, Tailwind v4 night/frost tokens, `node --test`.

**Spec:** `engineering/specs/2026-09-03-rail-shell-design.md`

## Global Constraints

- Server authoritative; no invented numbers; per-module/per-card fault isolation (one failed fetch never blanks siblings; loading = skeleton/dash, never a guessed value).
- UI copy en+ko only, mirrored keys (new Korean flagged for native review); English code/comments; `pnpm lang:check` green.
- No new dependencies; no DOM test harness — UI logic tests are pure-`.ts` extractions (`node --test`).
- The live match (`/play/match`) stays immersive and untouched; `isImmersive` behavior unchanged.
- `Marketplace.priceOf` is the ONLY price quote source (never `sale.basePrice`).
- Right rail exists only `xl:` and up; left rail `lg:` and up; mobile keeps the bottom tab bar + floating compact PlayerChip exactly as today.
- No page may underlap either rail (Market's full-bleed `-translate-x-1/2` trick is removed).
- Internal `plaza` identifiers keep their names (phase-10 ruling); the new endpoint/type use the `plaza` name (`/plaza/recent`, `PlazaRecentItem`) since they're internal wire surface.
- Update `apps/web/README.md` per component change; refresh test-totals lines once at the end.

---

### Task 1: `GET /plaza/recent` (protocol + server)

**Files:**
- Modify: `packages/protocol/src/plaza.ts` (add `PlazaRecentItem`)
- Modify: `apps/server/src/api/http.ts` (route)
- Modify: `apps/server/src/api/http.test.ts` (tests)
- Read first: `apps/server/src/plaza/plaza.ts` (the `PlazaStore` interface and however the realtime layer obtains the module-level store/history — reuse that exact accessor; do NOT create a second store)

**Interfaces:**
- Produces (Task 2 consumes): `PlazaRecentItem { id: string; nickname: string; text: string; at: number; hasAttachment: boolean }`; `GET /plaza/recent?limit=N` → `{ ok: true, data: PlazaRecentItem[] }`, newest first, top-level posts only (no `replyTo`), `limit` clamped 1..10, default 3.

- [ ] **Step 1: Failing tests** in `http.test.ts` (existing harness): empty store → `[]`; after posting via the store (use the same helper the plaza tests use to add messages, or the store's own add/post fn): a top-level post and a reply → only the top-level appears, newest first; `?limit=1` returns 1; `?limit=99` clamps to 10; item shape has exactly the 5 fields with `hasAttachment: false`/`true` matching whether `attachment` is set.
- [ ] **Step 2: Protocol type** in `packages/protocol/src/plaza.ts`:

```ts
/** One item of GET /plaza/recent (apps/server/src/api/http.ts): a read-only
 *  projection of the newest top-level plaza posts for summary surfaces (the
 *  web app's right rail). Attachments are summarized as a boolean - summary
 *  surfaces render text snippets only. */
export interface PlazaRecentItem {
  readonly id: string;
  readonly nickname: string;
  readonly text: string;
  readonly at: number;
  readonly hasAttachment: boolean;
}
```

- [ ] **Step 3: Route** in `http.ts` (mirror sibling GET routes' style):

```ts
if (method === "GET" && pathname === "/plaza/recent") {
  const rawLimit = url.searchParams.get("limit");
  const parsed = rawLimit === null ? NaN : Number.parseInt(rawLimit, 10);
  const limit = Number.isNaN(parsed) ? 3 : Math.min(10, Math.max(1, parsed));
  const history = await /* the store's history accessor */;
  const items: PlazaRecentItem[] = history
    .filter((message) => message.replyTo === undefined)
    .slice(-limit)
    .reverse()
    .map((message) => ({
      id: message.id,
      nickname: message.nickname,
      text: message.text,
      at: message.at,
      hasAttachment: message.attachment !== undefined,
    }));
  ok(res, items);
  return;
}
```

(History is oldest→newest per the store's contract — verify in `plaza.ts` and adjust the tail-take if not.)
- [ ] **Step 4: Run** — `pnpm --filter @thebingofi/server test typecheck lint`, `pnpm --filter @thebingofi/protocol typecheck`, `pnpm format:check`. Document the endpoint in `apps/server/API.md` (same style as siblings).
- [ ] **Step 5: Commit** — `feat(server,protocol): GET /plaza/recent read-only projection`

---

### Task 2: Rail shell (slim left rail, right rail modules, Home greeting)

**Files:**
- Modify: `apps/web/src/components/shell/GameShell.tsx` (left rail slims; right rail mounts; content insets)
- Create: `apps/web/src/components/shell/RightRail.tsx` (player card + two modules)
- Create: `apps/web/src/hooks/usePlazaRecent.ts` (fetch-on-mount, `useQuests` pattern)
- Modify: `apps/web/src/lib/api.ts` (`getPlazaRecent(limit?)`)
- Create: `apps/web/src/lib/greeting.ts` + `greeting.test.ts`
- Modify: `apps/web/src/app/page.tsx` + `apps/web/src/components/home/PlayerBanner.tsx` (greeting moves out of the banner into a page-top display row; banner keeps stats + nickname prompt)
- Modify: `apps/web/src/components/shell/PlayerChip.tsx` only as needed for its right-rail presentation (menu behavior unchanged; the mobile floating compact chip unchanged)
- Modify: `apps/web/src/i18n/en.ts` / `ko.ts`
- Modify: `apps/web/README.md`

**Interfaces:**
- Consumes: `PlazaRecentItem` + `GET /plaza/recent` (Task 1), `getDailyLeaderboard()` from `lib/api.ts`, `relativeTime` (`lib/relativeTime.ts`) for post timestamps, `PlayerChip`, `SHELL_NAV_ITEMS`/`isNavActive`/`isImmersive` (unchanged).
- Produces: `greetingKeyFor(hour: number): "morning" | "afternoon" | "evening"`; the new shell layout Task 3's Market must fit inside (`max-w-7xl` content, no full-bleed).

- [ ] **Step 1: Failing test** (`greeting.test.ts`): hours 5–11 → morning, 12–17 → afternoon, 18–23 and 0–4 → evening; boundary values 5, 12, 18 exact.
- [ ] **Step 2: `greeting.ts`**:

```ts
/** Time-of-day bucket for the Home greeting (reference layout's "Good evening, NAME"). Pure so it's testable; the caller passes the local hour. */
export function greetingKeyFor(hour: number): "morning" | "afternoon" | "evening" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}
```

- [ ] **Step 3: Left rail.** In `GameShell.tsx` (desktop branch only; the mobile tab bar markup stays byte-identical): width `lg:w-[4.5rem]`; brand = `Logo` mark only (`title` keeps the accessible name; wordmark removed); nav items become centered icon pills (`size-11`, `rounded-xl`, `grid place-items-center`; active = `bg-glacier/30 text-frost`, idle = `text-ice/60 hover:bg-white/5`), each Link keeps `aria-label={t.shell[item.key]}` + `title` (labels no longer render as text on desktop); rail bottom = a locale toggle icon button (`LuLanguages`, `aria-label`, flips `setLocale` en↔ko — the PlayerChip menu KEEPS its own toggle since the rail is hidden on mobile). Remove the PlayerChip from the left rail.
- [ ] **Step 4: Right rail** (`RightRail.tsx`, mounted by GameShell): `hidden xl:flex fixed inset-y-0 right-0 w-72 flex-col gap-3 overflow-y-auto border-l border-white/8 bg-night-soft/60 p-3 backdrop-blur-md`. Modules, each isolating its own state (reuse `CardSkeleton`/`CardError` from `home/HomeCard.tsx`):
  1. `<PlayerChip />` as the top card.
  2. Daily leaderboard: micro-label header, top 5 (`rank · nickname · score`), footer link `/daily`. Data: `getDailyLeaderboard()` on mount.
  3. Clubhouse latest: 3 posts (avatar tint dot, nickname, one-line text snippet `truncate`, `relativeTime(at)`, a small attachment glyph when `hasAttachment`), footer link `/clubhouse`. Data: `usePlazaRecent`.
- [ ] **Step 5: Content insets.** Content wrapper: `lg:pl-[4.5rem] xl:pr-72`; inner container `max-w-7xl`. Verify every page (Home, Play hub, Quests, Market pre-redesign, Clubhouse, Daily, both profiles) renders without underlap at lg (rail, no right rail) and xl.
- [ ] **Step 6: Home greeting row.** Top of Home: `{t.home[greetingKeyFor(hour)]}` interpolated with the nickname (guest fallback) as a display-scale line (`font-display text-3xl sm:text-4xl`), sub-line reuses existing sub copy; remove the greeting from `PlayerBanner` (stats/nickname-prompt stay). Hour read client-side after mount (`useState` + effect or the repo's mounted pattern) with a neutral SSR fallback (render the evening key only after mount to avoid a hydration mismatch — or render nickname-only line pre-mount; pick the repo-consistent pattern and note it).
- [ ] **Step 7: i18n** en+ko: `home.greetingMorning/greetingAfternoon/greetingEvening` ("Good morning, {name}" / "좋은 아침이에요, {name}" etc.), `shell.leaderboard`, `shell.clubhouseLatest`, `shell.viewAll`, `shell.language`. Delete the old single `home.greeting` if nothing else uses it (grep first).
- [ ] **Step 8: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm lang:check`, `pnpm format:check`; dev-server pass at lg and xl widths + mobile width (tab bar unchanged), and `/play/match?bot=1` still chrome-less.
- [ ] **Step 9: Commit** — `feat(web): slim icon rail + right rail modules + Home greeting row`

---

### Task 3: Market storefront rebuild

**Files:**
- Modify: `apps/web/src/app/market/page.tsx` (hero + layout; all data/handler wiring preserved)
- Modify: `apps/web/src/components/SkillMarketCard.tsx` (markup rebuilt; props UNCHANGED)
- Modify: `apps/web/src/components/SkillCardSkeleton.tsx` (match the new card shape)
- Modify: `apps/web/src/i18n/en.ts` / `ko.ts` (only if hero copy needs new/changed keys — reuse `market.*` where possible)
- Modify: `apps/web/README.md`

**Interfaces:**
- Consumes: everything the page already wires (catalog/sales/prices/metadata/ownership/buy, `statusFor`/`handleBuy`/`amountFor`, `SkillDetail` dialog, `tierForMaxSupply`) and Task 2's layout contract: content lives inside `max-w-7xl`, NO full-bleed (`-translate-x-1/2` removed).
- Produces: the shipped storefront.

- [ ] **Step 1: Hero.** Replace the banner+spotlight two-panel grid with ONE `rounded-3xl` panel (min-h ~20rem): the spotlight skill's art as the fill (`SkillMedia` or `next/image` on `metadata.image`, fallback webp), left-to-right night gradient scrim, content bottom-left: "SPOTLIGHT" micro-label + tier chip, display name (`text-3xl sm:text-5xl`), live price (`priceOf` value, `—` while loading), CTA row: Buy (opens the detail dialog for that skill — reuses `setDetailSkillId`; wallet-gated visual state like the cards) + secondary link to `#catalog`. Skeleton state while the spotlight resolves. Spotlight selection rule unchanged (smallest `maxSupply` with a loaded sale).
- [ ] **Step 2: Cards.** Rebuild `SkillMarketCard` markup (props/type untouched): top = art filling an `aspect-[3/4]` block with a bottom gradient scrim carrying name + tier chip; below = price pill (dynamic price, discount/premium badge logic kept), stock line, `AmountStepper` + Buy button row, status/error/tx-link rendering kept. Card: `rounded-2xl ring-1 ring-white/10 bg-night-soft/70 transition hover:-translate-y-1 hover:ring-glacier/50`. Keep `onViewDetails` (whole-art click + a details affordance).
- [ ] **Step 3: Page layout.** Remove the full-bleed wrapper (plain `<main>` in the shell's container); grid `grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4`; PageHeader + explorer action, connect prompt, error/empty states, refund note, and the detail Dialog all preserved.
- [ ] **Step 4: Skeleton** matches the new card silhouette (art block + rows).
- [ ] **Step 5: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm lang:check`, `pnpm format:check`; dev-server: catalog renders with real testnet data, buy flow reaches the wallet-gated state, detail dialog opens from hero CTA and cards, no underlap with either rail at xl.
- [ ] **Step 6: Commit** — `feat(web): market storefront rebuild (hero spotlight, art-forward cards)`

---

### Final verification (before the whole-branch review)

- Refresh test-totals lines (CLAUDE.md, root README, apps/web README) in one docs commit.
- `pnpm turbo run lint typecheck test build`; `pnpm format:check`; `pnpm lang:check`.
- Manual smoke at xl: rails left+right, Home greeting, Market hero + cards, right-rail modules live; at lg: no right rail, content fine; mobile: tab bar + chip unchanged; `/play/match` immersive.
