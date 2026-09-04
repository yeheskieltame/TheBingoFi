# Phase 12 Reference Mood Repaint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repaint every non-match surface into the user's reference mood — warm burgundy flat canvas, solid elevated borderless cards, ember/butter accents — and replace alarming red error boxes with calm muted states.

**Architecture:** New "HALL" tokens land in `packages/ui/styles/theme.css` beside the night/frost set (the match keeps night/frost untouched); the background photo becomes match-route-only; then three sweep tasks restyle (1) chrome + shared primitives, (2) the flagship surfaces (Home/Play/Market), (3) the remaining surfaces — presentation only, zero logic changes.

**Tech Stack:** Tailwind v4 `@theme` tokens, Next.js 16, existing components.

**Spec:** `engineering/specs/2026-09-04-reference-mood-design.md` — its §1 token values and language rules and §2 error-state rules are BINDING; read it before each task.

## Global Constraints

- Token values verbatim from spec §1: `hall #46161F`, `hall-deep #380F17`, `card #5C1F28`, `card-raised #6E2630`, `ember #E5484D`, `ember-deep #B93A3F`, `butter #F6D879`, `cream #FBEFEA`, `cream-muted #D9A7A5`.
- Language rules (spec §1): solid `bg-card` cards, NO borders/rings at rest (soft shadow allowed), hover `bg-card-raised` + lift; flat `bg-hall` canvas (no photography outside the match); pill buttons (`bg-ember` primary, `bg-card-raised` secondary); active nav = ember pill; art inside cards with `from-hall-deep` scrims; 10px tracked micro-labels in `cream-muted`.
- Error/empty states (spec §2): muted `bg-hall-deep` wells + `text-cream-muted` copy — never red borders. Red only for actions/destructive. Logic (`homeCardState`, isolation) untouched.
- **The live match tree is untouched** (spec §3 exclusion list) and the background art still renders there; night/frost tokens stay defined.
- Presentation only: no logic, hook, endpoint, i18n-key, or test-behavior changes (class-string edits inside existing tests are fine if any assert on them — none are known to).
- No new dependencies; `pnpm lang:check`/`format:check` stay green; existing suites stay green untouched.
- Contrast: body text pairs must clear WCAG AA (cream on card/hall ✓; where `cream-muted` carries reading text on `card`, verify ≥4.5:1 — if it fails, use `cream` at 80% opacity instead).
- Update `apps/web/README.md` only where it names removed visual traits (e.g. "night/frost" surface descriptions in component rows touched here).

---

### Task 1: Tokens, canvas, chrome, shared primitives

**Files:**
- Modify: `packages/ui/styles/theme.css` (add the HALL token block after the night/frost block, with a comment: hall = launcher surfaces, night/frost = the live match's world)
- Modify: `apps/web/src/app/layout.tsx` + `apps/web/src/components/shell/GameShell.tsx` (background photo becomes immersive-only: move the bg `<Image>`+gradient block out of `layout.tsx` into GameShell's immersive branch — GameShell is already client and already keys on `isImmersive`; body class becomes `bg-hall` — set via layout `<body>` utility)
- Modify: `apps/web/src/components/shell/GameShell.tsx` (rails + tab bar restyle), `shell/RightRail.tsx` (floating solid cards, calm states), `shell/PlayerChip.tsx`, `shell/PageHeader.tsx`
- Modify: `apps/web/src/components/Dialog.tsx`, `NicknameField.tsx`, `SkillCardSkeleton.tsx`, `components/home/HomeCard.tsx` (CardSkeleton/CardError → spec §2 calm treatment)

**Interfaces:**
- Produces: the token utilities (`bg-hall`, `bg-hall-deep`, `bg-card`, `bg-card-raised`, `bg-ember`, `text-cream`, `text-cream-muted`, `text-butter`, …) and the restyled primitives Tasks 2–3 compose. CardError's calm look is THE error treatment everywhere.

- [ ] **Step 1: Tokens** — add to `@theme inline` exactly the spec §1 values (`--color-hall`, `--color-hall-deep`, `--color-card`, `--color-card-raised`, `--color-ember`, `--color-ember-deep`, `--color-butter`, `--color-cream`, `--color-cream-muted`).
- [ ] **Step 2: Canvas + photo** — body `bg-hall text-cream`; the bg art block renders only inside GameShell's immersive branch (match keeps its night ambience; every other route sits on flat `bg-hall`). Verify `/play/match?bot=1` still shows the art and `/` does not.
- [ ] **Step 3: Chrome** — left rail: `bg-hall-deep` (or flat hall with value-contrast pills), active nav pill `bg-ember text-cream`, idle `text-cream-muted`; mobile tab bar same language; right rail: NO full-height slab — transparent rail whose modules are floating `bg-card rounded-2xl shadow` cards; PlayerChip/PageHeader/Dialog/NicknameField/skeletons adopt the language (no rest borders).
- [ ] **Step 4: Calm states** — rework `CardError` (and the rail's error rendering if separate) per spec §2; skeletons pulse on `bg-card-raised/40`.
- [ ] **Step 5: Run** — `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm format:check`, `pnpm lang:check`; dev-server: `/` (flat canvas, chrome repainted, calm module states when the server is stopped), `/play/match?bot=1` (unchanged night world, art present).
- [ ] **Step 6: Commit** — `feat(web,ui): HALL tokens, flat canvas, chrome + primitives repaint`

---

### Task 2: Flagship surfaces — Home, Play hub, Market

**Files:**
- Modify: `apps/web/src/app/page.tsx`, `components/home/PlayerBanner.tsx`, `components/home/DashboardCards.tsx`
- Modify: `apps/web/src/app/play/page.tsx` (mode cards, option dialogs, Ranked locked card)
- Modify: `apps/web/src/app/market/page.tsx`, `components/SkillMarketCard.tsx`, `components/SkillDetail.tsx`, `components/SkillTierBadge.tsx` (container only — rarity colors stay semantic), `components/AmountStepper.tsx`

**Interfaces:**
- Consumes: Task 1's tokens + primitives. Produces: the three surfaces the user screenshots first.

- [ ] **Step 1: Home** — greeting `text-cream` with the nickname in `text-butter`; banner and every dashboard card → solid `bg-card` language; level ring/XP fill `ember`→`butter`; PLAY hero: art fills, `from-hall-deep` scrim, ember CTA pill.
- [ ] **Step 2: Play hub** — mode cards solid with art + scrims, hover raise; Ranked locked stays dimmed/inert but on the new surface; dialogs inherit Task 1's Dialog.
- [ ] **Step 3: Market** — hero + cards + detail dialog + stepper onto the language (price pill `bg-ember`, discount badge `butter`); skeletons match.
- [ ] **Step 4: Run** — same gates; dev-server pass at mobile/lg/xl on `/`, `/play`, `/market` (buy flow still reaches its wallet-gated state — wiring untouched).
- [ ] **Step 5: Commit** — `feat(web): home, play hub, market on the HALL language`

---

### Task 3: Remaining surfaces + sweep gate

**Files:**
- Modify: `apps/web/src/app/quests/page.tsx` (+`QuestList.tsx`, `QuestNotifications.tsx`), `app/clubhouse/page.tsx` (+`Plaza*.tsx` components), `app/daily/page.tsx` (+`DailyLeaderboard.tsx`, `DailyResult.tsx`), `app/profile/page.tsx`, `components/ProfileView.tsx` (+`ProfileSkillCard.tsx`), `components/LoadoutPicker.tsx` if it renders outside the match (check — if match-only, skip it)
- Modify: `apps/web/README.md` (visual-language mentions on touched rows)

**Interfaces:** consumes Tasks 1–2. Produces: full-app consistency + the sweep gate.

- [ ] **Step 1: Quests** — re-skin the HUD window to warm palette (brackets/frame identity kept: `cream` lines on `hall-deep`).
- [ ] **Step 2: Clubhouse/Daily/Profiles** — feed/composer/posts, daily card + leaderboard, both profile pages onto the language; calm error states throughout.
- [ ] **Step 3: Sweep gate** — run and record: `grep -rEn "night|frost|\bice\b|glacier" apps/web/src --include="*.tsx" --include="*.ts" | grep -v "app/play/match\|components/match/\|MatchBoard\|BingoLetters\|DraftBoard\|Lobby\|PlayerList\|SkillPanel\|SkillHand\|MatchResult\|LoadoutPicker\|juice\|sfx\|winSequence\|skillCast\|handFan\|draftMotion\|lineGeometry\|boardSkins"` — remaining hits must each be justified in the report (e.g. comments, the theme file) or fixed.
- [ ] **Step 4: Run** — full gates (`pnpm turbo run lint typecheck test build`, `format:check`, `lang:check`); dev-server pass on `/quests`, `/clubhouse`, `/daily`, `/profile`, `/profile/<addr>`; `/play/match` unchanged final check.
- [ ] **Step 5: Commit** — `feat(web): quests, clubhouse, daily, profiles on the HALL language`

---

### Final verification (before the whole-branch review)

- Full turbo + format + lang green; the Task 3 sweep grep output recorded.
- Visual pass (mobile/lg/xl): flat canvas everywhere outside the match; solid borderless cards; no red error boxes anywhere outside the match; `/play/match?bot=1` night world intact with background art.
- No i18n or logic diffs (`git diff --stat` shows only tsx/css/README churn plus the docs).
