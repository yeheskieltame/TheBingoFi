# Skill Codex — Per-Skill Detail Pages (Phase 16)

Every Skill NFT gets its own page at its own URL, keyed by on-chain skill id:
`/market/[skillId]`. The page is the skill's "codex entry": a cinematic media
stage (video-ready), its story, how to use it, its strengths, and the live
on-chain sale — deep-linkable and shareable.

Why: the marketplace currently explains a skill in one metadata sentence
inside a dialog. A player deciding whether to buy — or bragging in the
Clubhouse — needs a page that sells the identity of the item (CONCEPT.md §3
"A premium identity per skill").

## 1. Route & components

- `apps/web/src/app/market/[skillId]/page.tsx` — server component. Awaits
  `params` (Next 16), parses `skillId` (positive integer; anything else →
  `notFound()`), exports `generateMetadata` with the title `"Skill #N —
  Codex"` (always the numeric id, never a display name: a server component
  can't read the client-side catalog that maps id → effectType → codex
  name, and duplicating an id→name map here would fork chain truth).
  Renders the client view.
- `apps/web/src/components/SkillCodexView.tsx` — client component, owns all
  data plumbing via the EXISTING market hooks for `[skillId]` only:
  `useSkillCatalog` (filter to the id), `useSkillOwnership`,
  `useMarketplaceSales`, `useSkillPrices`, `useSkillMetadata`, `useBuySkill`,
  `useWallet`. No new data sources, no server round-trips beyond what
  `/market` already does.
- An id past the live catalog (catalog loaded, id absent) renders the
  market's calm empty treatment with a back-to-market link — never a crash;
  new drops get a working page with generic copy automatically.
- Links in: `SkillMarketCard` and the `SkillDetail` dialog each gain one
  link to `/market/[skillId]` (i18n key `market.codex.openPage`). Existing
  dialog behavior is unchanged — the page is additive.

## 2. Page anatomy (top to bottom)

1. **Media stage** — large `SkillMedia` (the same `animation_url`-over-image
   preference it already has). When intro videos land later, the server
   metadata starts returning `animation_url` and this stage plays it with
   zero further work — that is the plan of record for the "intro video"
   slot; no placeholder player, no dead controls today.
2. **Identity row** — display name (`font-regal`, gilt), `#id`,
   `SkillTierBadge`, rarity/charges/cooldown/maxPerLoadout stat strip
   (labels reuse `market.*` keys).
3. **Story** — the codex lore (§3).
4. **How to use** — ordered steps (§3), including the Nullify-window rule
   for the skill and the modes note (Standard/Ranked only; Casual is
   skill-free).
5. **Strengths** — 3 bullets + a counterplay line (honest: what beats it).
6. **Live sale** — price (gilt numeral), stock, "you own", AmountStepper +
   GiltButton buy CTA, explorer link. Exact same wiring/gates as
   `SkillDetail` (wallet gate, sold-out, inactive, buffer refund note).

Visual language: HALL/BLACKOUT tokens + the GILT ornament kit exactly as the
other launcher surfaces use them (GiltFrame on primary cards, gold =
frame/glory, arctic = action). No new tokens, no new ornament components.

## 3. Copy system (binding)

- New dictionary section `market.codex` in `apps/web/src/i18n/en.ts` +
  `ko.ts`, keyed by effectType:
  `codex: { openPage, backToMarket, storyTitle, howToTitle, strengthsTitle, counterTitle, modesNote, notFoundTitle, notFoundBody, fallback: CodexEntry, entries: Record<effectType, CodexEntry> }`
  with `CodexEntry = { story: string; howTo: readonly string[]; strengths: readonly string[]; counter: string }`.
- Entries for all 5 starter effectTypes (WILD_DAUB, DOUBLE_CALL, GHOST_CALL,
  CELL_SWAP, NULLIFY) + a generic `fallback` used for any unknown
  effectType. The FULL verbatim en+ko copy ships in the implementation plan
  and is binding there.
- Tone: the hall/caller/dauber world, "modern chess" strategy — never
  wagering, luck-selling, or money language (CLAUDE.md non-negotiables).
- ko copy follows `ko.ts`'s header rules (skill names stay English, polite
  game register). Mechanical claims in the copy MUST match the engine:
  Cell Swap has no Nullify window; a nullified skill's charge stays spent;
  a ghost number never enters the shared called pool; marks follow numbers
  after a swap.

## 4. Testing

- Dictionary test (node --test, next to the existing `dictionary.test.ts`
  pattern): both locales have a codex entry for every engine effectType
  constant, every entry has non-empty story/counter and ≥3 howTo steps and
  ≥3 strengths, and en/ko never share an identical string (catches
  untranslated paste).
- Route helper test: skillId param parsing (valid / non-numeric / negative /
  overflow → notFound).
- `apps/web/README.md` gains rows for the new page + view; test totals
  refreshed if counts change.

## 5. Non-goals

No CMS or server-driven copy, no new packages, no video player chrome, no
per-skill static params (ids grow with drops), no changes to `SkillDetail`'s
dialog beyond the one link, no on-chain or server API changes.
