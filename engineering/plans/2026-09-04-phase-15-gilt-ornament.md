# Phase 15 GILT Ornament Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dress every launcher surface in the reference's premium gold ornament — gilt gradient frames with SVG corner filigree, regal serif display type, an ornate primary button, jeweled avatar rings, and an ember-dust ambient canvas — without touching layout, data, or the match world.

**Architecture:** New GILT tokens + two CSS custom properties in the shared theme; a vector-only ornament kit in `apps/web/src/components/ornament/` (GiltFrame/GiltCorner, GiltButton, GiltRing, Sparkle, EmberField); Cinzel via `next/font/google` as `font-regal` for display moments; then two sweep tasks apply the kit (Home+shell+Play hub showcase first, remaining surfaces second).

**Tech Stack:** Tailwind v4 tokens, inline SVG, `next/font/google` (Cinzel — allowed, not a package), CSS keyframes (reduced-motion aware).

**Spec:** `engineering/specs/2026-09-04-gilt-ornament-design.md` — its §1 token values, §2 component contracts, §3 typography rules, and §4 placement map are BINDING; read it before each task.

## Global Constraints

- Token values verbatim (spec §1): `gold` retuned in place to `#C9A86A`, new `gold-deep #7A5B28`, `gold-bright #F0E2C4`, `--gradient-gilt` and `--shadow-gilt` exactly as written.
- **Gold is FRAME and GLORY, arctic is ACTION**: gold for borders, titles, emblems, display numerals; arctic keeps progress fills, links, live/interactive accents. Gold never becomes body text or large fills.
- Ornament is CSS/SVG only — no raster assets, no canvas element, no new packages. `EmberField` animates transform/opacity only, ~14 specks, one shared keyframe, fully static under `prefers-reduced-motion`, `pointer-events-none`, mounted once in GameShell's NON-immersive branch.
- Cinzel (`font-regal`) for display moments only (spec §3); body stays Nunito; the match world (Baloo, `/play/match` tree, `components/match/*`) is untouched. Korean display lines must remain legible via the fallback stack — verify on `ko` visually.
- Layout/data/logic unchanged: every diff outside the new ornament kit + font wiring is class strings, small JSX wrapping (GiltFrame/GiltButton around EXISTING elements), and comments. Buy wiring, honesty rules, calm-state semantics, a11y roles all preserved; interactive elements keep their exact handlers/semantics.
- Gradient borders use the padding-box/border-box double-background technique (border-image breaks radius). Gradient TEXT keeps AA: on hall/card, if the gradient's darkest stop dips below 4.5:1 for text-bearing sizes, lift with the spec's aura shadow or restrict gradient text to ≥24px display sizes.
- No new dependencies; `pnpm lang:check`/`format:check` green; suites stay green untouched; update `apps/web/README.md` rows for new components; refresh totals only if test counts change.

---

### Task 1: GILT foundation — tokens, font, ornament kit, shell + ambient

**Files:**
- Modify: `packages/ui/styles/theme.css` (gold retune + `gold-deep`/`gold-bright` + `--gradient-gilt`/`--shadow-gilt`, documented)
- Modify: `apps/web/src/app/layout.tsx` (Cinzel via `next/font/google`, variable `--font-cinzel`) + theme `--font-regal` mapping (utility `font-regal`)
- Create: `apps/web/src/components/ornament/GiltFrame.tsx` (incl. `GiltCorner` SVG), `GiltButton.tsx`, `GiltRing.tsx`, `Sparkle.tsx`, `EmberField.tsx`
- Modify: `apps/web/src/app/globals.css` (the ember keyframe + reduced-motion guard, gilt gradient-border utility if done as CSS)
- Modify: `apps/web/src/components/shell/GameShell.tsx` (mount EmberField in the non-immersive branch; rail icons gold-tinted idle `text-gold/60`; logo slot gets the gold emblem treatment), `shell/RightRail.tsx` + `shell/PlayerChip.tsx` (GiltFrame on module cards, GiltRing on the chip avatar)
- Modify: `apps/web/README.md` (ornament kit rows)

**Interfaces:**
- Produces (Tasks 2–3 rely on these exact contracts): `GiltFrame({ children?, corners = true, inset = false, className? })` rendering the gradient hairline + aura + 4 corners as an absolutely-positioned overlay (usable inside any existing `relative` card without changing its layout); `GiltButton({ as?, children, className?, ...rest })` preserving underlying element semantics; `GiltRing({ size, children })`; `Sparkle({ className? })`; `EmberField()` (no props); utility classes `font-regal`, `text-gold`/`gold-deep`/`gold-bright`.

- [ ] **Step 1: Tokens + font.** Theme values verbatim; Cinzel wired (subset latin, weights 400/700); `font-regal` utility. Note in the theme comment: gold = frame/glory, arctic = action.
- [ ] **Step 2: Ornament kit.** Hand-drawn `GiltCorner` (one SVG, ~3 paths: L-bracket + small flourish + dot terminal, stroke `url(#giltGradient)` defined once via `<defs>` per frame), rotated ×4 inside `GiltFrame`; gradient hairline via double-background; `--shadow-gilt` aura. GiltButton with two chevron-finial SVG caps + tracked `font-regal` caps label. GiltRing with 4 compass finials. Sparkle 4-point star. EmberField per the Global Constraints line. Keep every component `aria-hidden` on its decorative SVGs.
- [ ] **Step 3: Shell dress-up.** EmberField mounted (non-immersive only — verify `/play/match?bot=1` has none); rail icons/logo gold treatment (active state stays legible per the gold/arctic rule — pick gilt-framed pill or keep arctic fill, judge against the reference's lit-gold active and record the call); RightRail cards + PlayerChip on GiltFrame; chip avatar in GiltRing.
- [ ] **Step 4: Verify.** `pnpm --filter @thebingofi/web test typecheck lint`, `pnpm format:check`, `pnpm lang:check`; dev-server (Playwright ok): `/` shows ambient specks + ornate rail/right-rail; reduced-motion emulation freezes specks; `/play/match?bot=1` chrome-less and ember-free; `ko` locale spot-check.
- [ ] **Step 5: Commit** — `feat(web,ui): GILT foundation — gold tokens, regal type, ornament kit, shell dress`

---

### Task 2: Showcase surfaces — Home + Play hub

**Files:**
- Modify: `apps/web/src/app/page.tsx`, `components/home/PlayerBanner.tsx`, `components/home/DashboardCards.tsx`, `components/home/HomeCard.tsx`
- Modify: `apps/web/src/app/play/page.tsx`
- Modify: `apps/web/README.md` (touched rows)

**Interfaces:** consumes Task 1's kit verbatim (GiltFrame/GiltButton/GiltRing/Sparkle, `font-regal`, gold tokens).

- [ ] **Step 1: Home banner.** Greeting: keep the sentence in Nunito, the NAME becomes `font-regal` tracked caps with gilt gradient text + a `Sparkle` (mirror the reference's "KIEL ✦"); banner card gets GiltFrame; avatar disc wrapped in GiltRing; SEASON POINTS/RECORD micro-labels per the reference (gold micro-labels).
- [ ] **Step 2: Home cards.** PLAY hero: GiltFrame + `GiltButton` "PLAY NOW"-style CTA (label from existing i18n `home.playCta` — no copy change; `font-regal` caps); Daily card: `#N` numeral in `font-regal` gold display size; quests/skills/leaderboard cards: GiltFrame (corners-only for the list-dense leaderboard/quests); skill tiles: thin gilt edge around the existing art.
- [ ] **Step 3: Play hub.** Mode cards on GiltFrame; each card's primary action → GiltButton; Ranked lock badge gold; nickname panel ornate; hub `h1` stays PageHeader-owned (PageHeader title adopts `font-regal` — do it HERE if PageHeader is shared, noting Task 3 surfaces inherit it automatically).
- [ ] **Step 4: Verify** — same gates; visual pass `/` + `/play` at 390/1024/1440, en + ko; buy nothing here (no market yet); confirm zero handler/semantic diffs (grep the diff for `onClick|href` changes — only wrappers).
- [ ] **Step 5: Commit** — `feat(web): gilt ornament on home + play hub`

---

### Task 3: Remaining surfaces + gates

**Files:**
- Modify: `apps/web/src/app/market/page.tsx`, `components/SkillMarketCard.tsx`, `components/SkillDetail.tsx` (thin gilt edges, gold display name/price numerals, GiltButton buy CTA)
- Modify: `apps/web/src/app/quests/page.tsx` (+`QuestList.tsx`) — re-draw the bespoke bracket frame with `--gradient-gilt` (it converges with the system; keep its identity)
- Modify: `app/clubhouse/page.tsx` + `Plaza*` primary cards, `app/daily/page.tsx` (+`DailyResult.tsx`, `DailyLeaderboard.tsx`), `app/profile/page.tsx` + `ProfileView.tsx`
- Modify: `apps/web/README.md`

**Interfaces:** consumes Tasks 1–2 (incl. PageHeader's `font-regal` title if done there).

- [ ] **Step 1: Market** — hero GiltFrame + gold `font-regal` display name + gold price numeral + GiltButton CTA; cards thin gilt edge (art stays the star); price pill gold-framed (arctic fill stays for the buy action if that reads better — judge by the gold/arctic rule, record the call).
- [ ] **Step 2: Quests** — bracket HUD onto the gilt gradient (strokes, corner brackets, `!` badge), chest-free (no raster props this phase).
- [ ] **Step 3: Clubhouse/Daily/Profiles** — GiltFrame primary cards, gold display accents (daily `#N`, profile level), GiltButton on each primary action; calm states untouched in semantics.
- [ ] **Step 4: Full gates** — `pnpm turbo run lint typecheck test build`, `format:check`, `lang:check`; visual pass on all 8 launcher surfaces (en+ko, 3 widths); `/play/match` final unchanged check; grep the whole branch diff for handler/semantic changes (none allowed); contrast spot-check on every gradient-text instance.
- [ ] **Step 5: Commit** — `feat(web): gilt ornament across market, quests, clubhouse, daily, profiles`

---

### Final verification (before the whole-branch review)

- Totals refreshed only if counts changed; README rows done.
- The mustard check (spec Risks): screenshot review of every surface — gold stays frames/titles/emblems; if any card reads heavy, corners-only variant applied and noted.
