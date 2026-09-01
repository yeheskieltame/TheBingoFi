# TheBingoFi — UI Team Brief

> **TL;DR: the whole application is already 100% functional and tested. You have exactly one job: make it look like a real game, without changing any logic.** This document explains the product, how to run it, and then the per-screen work list with priorities.

---

## 1. What the Product Is

**TheBingoFi = strategic multiplayer bingo, free-to-play, NOT gambling.** Players arrange their own 5×5 board (numbers 1–25) and then **call numbers in turns** — you win by being the first to complete **5 lines** (each completed line lights a letter: 1 line = **B**, 2 = **B-I**, … 5 = **B-I-N-G-O**). On top of that come **Skill NFTs** (special action cards, like chess pieces). Gameplay is 100% web2 — the wallet is only for buying/collecting NFTs. There is no betting or staking of any kind.

Short business context: this is aimed at the **GASOK** accelerator (GIWA L2), **Consumer/Social** track — what is judged is mass appeal plus the social loop. KPIs: DAU, retention (daily challenge + quests), K-factor (share card + profile), guest→wallet conversion. Which means: **the daily challenge share card, the profile, and the market are the "marketing" screens** — not afterthoughts.

## 2. Getting Started (5 minutes)

```bash
git clone <repo> && cd TheBingoFi
pnpm install
pnpm --filter @thebingofi/server dev   # terminal 1 — API + realtime :3001
pnpm --filter @thebingofi/web dev      # terminal 2 — web :3000
```

See everything that needs design in 10 minutes:

1. Open `localhost:3000` → enter a nickname → **VS Bot Lv3** → play it through to a win (see the draft, the board, the BINGO letters, the result).
2. Open 2 tabs → **Quick Match, 2 players** in both (auto-start, real multiplayer).
3. Open `/daily` (play + share card), `/quests`, `/market`, `/plaza`, `/profile/0xDA50Dbbb2F23ED79F20d433396f6dbcB7EF2A674`.

## 3. Working Rules (REQUIRED — so we do not collide with the logic team)

| | |
|---|---|
| ✅ **Free to change** | `apps/web/src/components/`, `apps/web/src/app/` (pages), `globals.css`, `packages/ui/`, adding UI/animation/font libraries |
| ❌ **Do not touch** | `apps/web/src/lib/`, `apps/web/src/hooks/` (tested logic — you do not need to understand sockets/wagmi), `apps/landing/src/lib/`, `apps/landing/src/i18n/`, `apps/server/`, `packages/engine/`, `packages/protocol/`, `packages/chain/`, `contracts/` |
| 📝 **Text** | ALL of it through `apps/web/src/i18n/en.ts` and `apps/web/src/i18n/ko.ts` (shared skill/mode vocabulary comes from `packages/i18n`). Never hardcode a string in a component |
| 🧩 **Component contract** | Components take props — restyle them however you like, but **do not change prop names or shapes**. Component + props list: [apps/web/README.md](apps/web/README.md) |
| ✅ **Definition of done** | `pnpm --filter @thebingofi/web build` green + every flow in §2 still works + readable on a phone screen |

## 4. Work List per Screen (with priorities)

### P1 — `/play`: the match screen (the heart of the product)

What already exists (functional, plain-looking): 4 phases in a single page.

- **Lobby** — player list "X/Y" (2–5), Public/Private/BOT badge, copyable room code; Quick Match auto-starts without a host; Standard rooms: wallet link button + NFT loadout picker.
- **Draft** — arrange the board: click 2 cells OR drag & drop to swap, a shuffle button, realtime validation.
- **Match** — **your own board is where you call numbers** (click an unmarked cell on your turn; there is no separate number picker grid). Large **B-I-N-G-O** letters above the board + a mini set per player in the table. Turn indicator, the row of called numbers, the **skill panel** (charges, the cell-picking mode for Wild Daub/Cell Swap), the **Nullify banner with its 15-second countdown**, quest-completed notifications + skill history.
- **Result** — the winner, and a "Play Again" button (repeats the same mode).

Design needed:

- [ ] Board cells: clearly distinguish 4 states — unmarked, **clickable (my turn)**, marked, skill target — plus a daub animation when a cell gets marked (this is the most frequent moment in the game).
- [ ] The moment a BINGO letter lights up (a completed line) is the dopamine moment — give it a visual celebration.
- [ ] "My turn vs waiting" must be readable in under a second, including "Bot Lv7's turn".
- [ ] The Nullify banner is the tense moment (15s countdown) — design it like a fighting-game "interrupt".
- [ ] A win/lose screen worth screenshotting.

### P1 — `/` home: the entrance to the 4 modes

What already exists: a nickname input → 4 mode cards: **Quick Match** (pick 2–5 players), **Open Rooms** (public browser, refreshes every 10s), **Create Room** (player target, casual/standard, public/private), **VS Bot** (a 1–10 level grid) + a join-by-code form.

- [ ] Hierarchy: a new player must immediately understand "click here to play right now" (Quick Match / VS Bot stand out).
- [ ] The 1–10 bot level grid: give it a "ladder" feel (Lv1 relaxed → Lv10 brutal; hint at the rewarded Lv1/3/5/7/10 quests).

### P1 — `/daily`: the viral engine

What already exists: arrange a board → submit → score + a **text share card** (copy button) → daily leaderboard.

- [ ] **The share card is your most important deliverable on this page** — design a visual version (emoji/color grid, challenge number, score) that makes people proud to post it to X or an IG story.
- [ ] A leaderboard that is pleasant to look at (top 3 stand out).

### P2 — `/market`: the premium storefront

What already exists: the on-chain catalog, **dynamic pricing** (a "x% off" / "Price rising (selling fast)" badge), a stock progress bar "X of Y left", **tier badges** Super Rare (supply ≤10) → Rare → Uncommon → Common, purchase through the wallet + a tx link, `image`/`animation_url` slots per skill (initials as a fallback).

- [ ] **A skill card is a premium canvas** (reference feel: **Pixie Chess**) — every skill is treated as a character/mascot: illustration, a frame per tier, the rarer the more "alive" (static → animated). You produce the final assets; the system simply takes the files (dropped into the metadata slots — no code or contract changes).
- [ ] Super Rare (Nullify, 10 units @0.01 ETH) has to feel expensive and scarce.

### P2 — `/plaza` + `/profile/[address]`: the social screens

What already exists: realtime global chat (a message can **attach a skill card** you own — flex/promo; clicking the card opens the market), a public profile with the on-chain collection + copy/X/Telegram share buttons.

- [ ] A skill card in chat must stand out from the text (this is the flex feature).
- [ ] The profile is the page that gets shared outward — a showcase layout worthy of being a player's "business card".

### P3 — `/quests`, header/nav, states

- [ ] Quest list + progress bars (including the 5 bot-ladder quests in the "season" window).
- [ ] Consistent nav, wallet connect states, the en/ko language switcher.
- [ ] Uniform loading/empty/error states (they exist today, but only barely).

## 5. Direction of Feel (guidance, not rules)

- **Web2 game feel** — nickname onboarding → playing in under 30 seconds; it must not feel like a "crypto app". The wallet only shows up in the market, the profile, and Standard rooms.
- **Mobile first** — the 5×5 board and every action must be comfortable with one thumb.
- **Juicy but legible** — animation can be loud at the big moments (daub, BINGO letters, victory), but the game state must always be readable at a glance.
- Bilingual en/ko is already in place — do not let a design depend on the text length of one language.

## 6. What NOT to Design Yet (not on the server yet)

Friends/referral, club/guild, spectator, in-match emotes, weekend events/tournaments, season pass, user-to-user P2P marketplace. A follow-up brief will cover them.

## 7. References

| What you need | Where |
|---|---|
| Whitepaper (product, economy, architecture) | https://the-bingo-fi-a4951ed8.mintlify.site |
| How to run it + **the component & props list** | [apps/web/README.md](apps/web/README.md) |
| Full concept & game design (rules, skills, economy, social) | [CONCEPT.md](CONCEPT.md) |
| Architecture + the live GIWA Sepolia contracts | [README.md](README.md) |
| Server API (if you are curious — not required) | [apps/server/API.md](apps/server/API.md) |
| Technical status: engine 104 + server 170 (168 + 2 skipped) + web 53 + landing 14 unit and 23 Playwright + i18n 12 + chain 5 tests, 52 contract tests (100% coverage), build green | — |
