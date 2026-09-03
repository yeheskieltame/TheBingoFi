# Phase 11 — Rail Shell & Market Storefront Design

Date: 2026-09-03 · Branch: `phase-11/rail-shell` · Follows: phase 10 (PRs #24/#25)

The user judged the wave-1 sidebar "still ugly" against their reference — a
game-launcher dashboard whose layout is: a **slim icon-only left rail**
(logo mark top, icon stack, action at the bottom), a wide content area
opened by a large greeting, and a **right rail** of social/summary modules.
The Market page was also judged ugly. This phase adopts the reference's
LAYOUT exactly where the product allows; the night/frost palette stays (the
complaint is shape, not color). Per the standing taste rule: copy the
approved reference's structure, adapt only what the product forces, and
list each adaptation.

User decisions (2026-09-03, via AskUserQuestion): right rail =
**PlayerChip card + daily-leaderboard top 5 + recent Clubhouse posts**
(honest stand-ins for the reference's friends list — friends don't exist);
scope = **shell + Market in one PR**.

## Non-negotiables carried over

Server authoritative; no invented numbers; per-module fault isolation
(a failed fetch never blanks siblings). en+ko copy only (Korean flagged for
native review); English code/docs. No new dependencies; no DOM test harness
(pure-`.ts` extraction). The live match stays immersive and untouched.
`Marketplace.priceOf` stays the only quote source.

## 1. Left rail — slim, icon-only (desktop ≥lg)

- Width collapses `w-56` → `w-[4.5rem]`: logo MARK only at top (no wordmark;
  it links to the landing/home exactly as today), then the 5 nav icons as
  centered square pills (`aria-label` + `title` supply the name; active =
  glacier pill), and at the bottom the locale toggle (moved out of the
  PlayerChip menu — it is chrome, not identity) as a small icon button.
- The PlayerChip leaves the left rail — it becomes the right rail's top
  card (below). The mobile layout is untouched: bottom tab bar + floating
  compact chip.
- Adaptation vs reference: the reference's bottom "+" action has no product
  meaning here; the locale toggle takes that slot.

## 2. Right rail — social/summary modules (desktop ≥xl)

Fixed right rail (`w-72`, `xl:` and up; hidden below — the content it
mirrors is one tap away on Home). Modules top to bottom, each with its own
loading/error state:

1. **Player card**: the PlayerChip (avatar, nickname, Lv + XP bar, wallet
   menu) restyled as the rail's header card.
2. **Daily leaderboard**: top 5 from the existing `GET /daily/leaderboard`,
   linking to `/daily`.
3. **Clubhouse latest**: the 3 newest top-level posts (nickname, snippet,
   relative time), linking to `/clubhouse`. Requires a new read-only
   endpoint (§3) — the socket stays a `/clubhouse`-page concern.

Content area: between the rails (`lg:pl-[4.5rem] xl:pr-72`), inner
container widens to `max-w-7xl`. Market's full-bleed trick is retired by
the redesign (§4) — no page may underlap either rail.

## 3. Server: `GET /plaza/recent`

`?limit=` capped 1..10 (default 3): the newest top-level (non-reply) plaza
messages, newest first, from the SAME plaza store the socket uses — a
read-only projection, no new table. Response items: `{ id, nickname, text,
at, hasAttachment }` (attachments are summarized as a boolean; the
rail shows text snippets only). Protocol type `PlazaRecentItem` +
`ALL_ERROR_CODES` untouched. Tests: shape, limit clamp, replies excluded.

## 4. Market — reference-style storefront

Same data hooks and behaviors (catalog/sales/prices/metadata/ownership,
AmountStepper, buy statuses, detail Dialog, refund note); the presentation
is rebuilt:

- **One wide hero** replaces today's banner+spotlight pair: the rarest
  skill's art fills a rounded-3xl panel (gradient scrim), tier chip +
  "SPOTLIGHT" micro-label, big display name, live `priceOf` price and a Buy
  CTA (wallet-gated exactly like the cards; opens the detail dialog for
  amount choice), skeleton while loading.
- **Catalog grid**: art-forward cards — art fills the card top (aspect
  ~3/4, gradient bottom scrim), name + tier chip over the scrim, below it a
  compact row: price pill, stock line, amount stepper + Buy. Hover: lift +
  ring. Grid `grid-cols-2 sm:3 lg:4` within the new content width (4 columns is
  the right density inside max-w-7xl minus both rails).
- The explorer link stays in the PageHeader action; one `h1` per page holds.

## 5. Home greeting row

The content area opens with a reference-style greeting line ("Good
evening, {nick}" scale) — implemented on Home only: the greeting moves OUT
of the banner into a page-top display row (time-of-day aware:
morning/afternoon/evening keys, en+ko); the banner keeps the stats. Other
pages keep PageHeader.

## Testing

Pure fns (`node --test`): rail nav geometry stays in `shellNav.ts` (no
change to active rules); new `greeting.ts` (time-of-day bucket) and any
rail-module derivations extracted + tested; server tests for `/plaza/recent`
(shape, clamp, reply exclusion). Gates: full turbo + format + lang; READMEs
+ totals refreshed at the end.

## Risks

- The right rail must never crowd content: it exists only ≥xl, and the
  content container keeps its own max width.
- Market rebuild must not regress buy flow — the wiring (statuses, priceOf,
  dialog) is moved, not rewritten; the final review diff-checks that.
