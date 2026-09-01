# TheBingoFi — Game Design & Architecture Concept v0.1

Strategic free-to-play bingo. Gameplay is 100% web2 (no transactions during a match). Monetization comes from the platform selling Skill & Skin NFTs — a "modern chess GameFi" model: you buy special abilities, not bets.

Target chain: GIWA (OP Stack L2). Target program: GASOK — Consumer/Social track (alternative: GIWA-Native Ideas).

---

## 1. Design Principles

1. **Not gambling.** No stake, no pot, no betting pool. Revenue comes purely from selling skills/skins. This is the complete break from Bingochain.
2. **Web2 feel.** Users log in, play, and are done — without a single on-chain tx while playing. The wallet is only used to buy/claim NFTs.
3. **Skill over luck.** Classic bingo is pure luck; skill NFTs plus player decisions are what turn it into a strategy game.
4. **Fair, not pay-to-win.** Skills are capped by slots + charges, and matchmaking separates tiers.

## 2. Core Gameplay (baseline, no skills)

- 5×5 board, 2–5 players per room (the room creator sets the target of 2–5).
- Before the match, players **arrange the number placement themselves** (1–25) on their own board (draft phase). The opponent's board is hidden.
- **Players call numbers in turns** (turn-based) — not a server random. A called number is marked on EVERY board.
- Core strategy: the board layout plus picking the number that helps your own board most while guessing/denying what the opponent needs.
- **Winning: the first player to complete 5 lines** (horizontal/vertical/diagonal), each line = 5 marked numbers → B-I-N-G-O.
- Win rewards: XP, season points, leaderboard, non-tradeable cosmetic items. **Never money.**

### 2b. Into a Match Without Waiting (matchmaking)

Principle: a user must be able to PLAY within seconds, not sit in an empty lobby.

1. **Quick Match (VS Player):** pick the player count (2–5) → auto-join a matching public room, or a new public room is created. Quick Match rooms start the draft as soon as they fill — no host.
2. **Room Browser:** the list of public rooms still open (host, seats filled/target, mode) → join in one click. A manually created room can be public (listed in the browser) or private (code only).
3. **Create Room:** set the player target 2–5 + mode + public/private.
4. **VS Bot:** play solo against a bot with **10 difficulty levels** (Lv1 almost random → Lv10 always picks the optimal call; the bot only knows public information — it never sees the player's board, so it is fair). The bot plays casual (no skills). The match starts instantly.
   - **The bot ladder is the quest/progression engine:** milestone quests "Beat Bot Lv1/3/5/7/10" (reward: XP + cosmetics) — the highest level beaten becomes a profile badge. Onboarding: new players are pointed at the bot before ranked.

## 3. Skill System

- A skill is an **active action card** used during a match, like a chess piece with a special move.
- **Loadout:** at most 2 skills per match.
- **Charge:** each skill has a number of uses per match (usually 1) + a cooldown between turns.
- **Counterplay:** every skill has an answer (see Disrupt/Shield), so the meta is rock-paper-scissors, not a stat war.
- **Matchmaking:** rooms are split into Casual (no skills), Standard (loadout active), Ranked (loadout + tier matching).

### The 5 Starter Skills

| # | Skill | Effect | Charge | Counter |
|---|-------|------|--------|---------|
| 1 | **Wild Daub** | Mark 1 cell on your own board without its number being called | 1x/match | Nullify |
| 2 | **Double Call** | Call 2 numbers in a single turn | 1x/match | Nullify |
| 3 | **Ghost Call** | The number you call this turn is marked only on your board, not on the opponents' | 1x/match | Nullify |
| 4 | **Cell Swap** | Swap the positions of 2 cells on your own board mid-match | 1x/match | — |
| 5 | **Nullify** | Cancel 1 skill an opponent has just used | 1x/match | timing |

Skins (the second line, purely cosmetic): board themes, daub effects, avatar frames, victory animations. No gameplay effect.

### Rarity & Variants

One skill has rarity variants that change the *flavor*, not the raw power — e.g. a rare Wild Daub has a special animation + 1 cosmetic reroll. Effect strength is kept flat so it never becomes pay-to-win; rarity sells prestige and visuals.

**A premium identity per skill** (reference feel: Pixie Chess): every skill is a character/mascot with dedicated visual assets — icon, card illustration, cast animation on the board (the daub explodes, the ghost casts a shadow, the swap spins), and a different frame/effect per rarity tier. The rarer it is, the more "alive" the asset (static → animated → full effect). The NFT metadata structure provides `image` + `animation_url` slots and rarity attributes from the start, so the visual team can simply drop the assets in without changing the contracts.

## 4. Economy

- **Primary sale:** the platform mints & sells skills/skins (a limited drop per season) with **dynamic on-chain pricing**:
  - **Scarcity ramp:** the price rises as stock sells (near sold-out = more expensive). Items with a very small supply (e.g. 1 unit = super rare) carry a premium base price from release.
  - **Demand decay:** when nothing sells for a while, a gradual discount appears (up to a maximum); as soon as someone buys, the discount resets. Busy = expensive, quiet = discounted — the market regulates itself.
  - The parameters (ramp percentage, decay interval, maximum discount) are set by the platform per marketplace and can be tuned without a redeploy.
- **Secondary:** tradeable on marketplaces, the platform takes a royalty (e.g. 5%).
- **Season model:** every season ships a new batch of skills through the factory — fresh content without changing the contracts.
- **Free players stay competitive:** the Casual mode without skills plus loaner starter skills (non-NFT, not tradeable) so onboarding needs no wallet at all.

## 5. On-chain Architecture (modular)

Principle: **on-chain = ownership & catalog; off-chain = gameplay.** The game server reads the chain through an indexer; it never writes during a match.

```
┌─────────────────────────── GIWA L2 ───────────────────────────┐
│                                                               │
│  SkillFactory ──creates──► SkillCollection (ERC-1155)         │
│       │                        │                              │
│       └──registers──► SkillRegistry (on-chain effect catalog) │
│                                                               │
│  Marketplace (primary sale + royalty)                         │
└───────────────────────────────────────────────────────────────┘
              ▲ read-only (indexer)
              │
   Game Backend (authoritative server)
   - verifies skill ownership at matchmaking
   - executes skill effects (off-chain logic)
   - validates player turns and number calls (turn-based)
              │
   Client (web, web2 UX, optional wallet connect)
```

### Contracts

**SkillRegistry** — the source of truth for the skill catalog.

```solidity
struct SkillDef {
    uint256 skillId;
    bytes32 effectType;   // "WILD_DAUB", "ORACLE_EYE", ...
    uint8   charges;      // uses per match
    uint8   cooldown;     // turns
    uint8   maxPerLoadout;
    uint16  rarity;
    bool    active;       // can be disabled without deleting
    string  metadataURI;
}
```

**SkillFactory** — only the platform (owner/role) can mint a new type.

```solidity
function createSkill(SkillDef calldata def, uint256 maxSupply, uint256 price)
    external onlyRole(CREATOR_ROLE) returns (uint256 skillId);
```

- `createSkill` is the "skill constructor" referred to above: one call defines the effect, supply, and price → immediately registered in the Registry and ready to sell.
- Game effects are **not executed on-chain** — `effectType` is only an identifier; its interpretation lives in the game server. That is what makes this truly modular: any game (even a second game later) just reads the Registry and maps effectType → its own logic.

**SkillCollection (ERC-1155)** — a single contract for every skill & skin; `tokenId = skillId`. Cheaper in gas and simpler to index than one ERC-721 per skill.

**Marketplace** — primary sale (mint on purchase) + EIP-2981 royalty for the secondary market.

### Why modular

- Adding a new skill = 1 `createSkill` tx, with no contract deploy/upgrade.
- Nerfing/disabling a problem skill = set `active=false` (the game server honors the flag).
- A balance patch = a new version of the skill; the old version can be sunset from ranked but stays owned (collection value).
- The Registry is separate from the token → skins, skills, and even other game items use the same pipeline.

## 6. GIWA / GASOK Fit

- **Track:** Consumer/Social (games + creator economy) or GIWA-Native.
- **GIWA ID:** the player's on-chain username on the leaderboard.
- **Dojang (KYC attestation):** ranked/tournaments reserved for verified users → anti-smurf & anti-bot, a strong narrative for "fair competitive gaming".
- **GASOK narrative:** "web2 gameplay, web3 ownership" is exactly the mass-adoption thesis; and the pivot from gambling → skill game demonstrates design maturity.
- **GIWA's 1s block time:** claiming and buying NFTs feels instant, which supports the web2 UX.

## 7. Social & Live-Ops Layer (the heart of the Consumer/Social track)

GASOK has no GameFi track — what is judged is the ability to bring in massive users and social interaction. So the social loop is a first-class feature, not an add-on.

### 7.1 Daily Challenge (viral hook, Wordle-style)

- One solo puzzle per day, the SAME one for every player worldwide: the number call order is deterministic (seed = the date), players arrange a board and the result is scored (number of lines + how fast it completes).
- Global + friends daily leaderboard. The result can be shared as a card/emoji grid ("BingoFi #127 — 5 lines, call 18") → a free viral loop.
- Daily streaks (3/7/30 days) with cosmetic rewards. This is the main daily-retention engine.

### 7.2 Quest System

- **Daily quests** (daily reset): play 3 matches, win once, use a particular skill, complete a diagonal line, play with a friend.
- **Weekly quests**: win 10 matches, a 3-win streak, invite 1 friend, join 1 event.
- **Monthly/seasonal quest chain**: a narrative quest chain per season, culminating in exclusive season cosmetics.
- Rewards: XP, season points, non-tradeable cosmetics, event tickets. Never money/tokens.
- **Free Season Pass** (cosmetic progression track) — the optional premium track contains cosmetics only.

### 7.3 Recurring Events & Challenges

- **Weekend Event**: a special mode (a specific winning pattern — letters, shapes; playful modifiers, e.g. everyone gets 1 free Wild Daub).
- **Monthly Tournament**: an open bracket whose final is restricted to Dojang-verified players (anti-bot/smurf) — a strong GIWA-native narrative.
- **Community Goal**: a global milestone ("the community completes 100k lines this week → every player gets a free skin") — collaborative, not competitive.

### 7.4 Social Graph & Interaction

- Friends + invite link; a **referral quest** (both the inviter and the invitee get a reward).
- **Private room via code** (play with friends without matchmaking) + one-click rematch.
- **Spectator mode** for friends' rooms/tournaments.
- **Emote & quick chat** in-match (presets, safe from toxicity; premium emotes are a cosmetic line).
- **Club/Guild**: weekly club quests (accumulated across members), club leaderboard, club chat.

### 7.4b Plaza — Social Space & Showcase (social-media style)

- **Global discussion space (Plaza):** realtime public chat — talk strategy, look for opponents, **promote assets** ("selling a rare Wild Daub, check my profile").
- **Show off your skills:** a chat message can attach a skill card you own (rendered as a card, not as text) — flex your collection right inside the conversation.
- **Shareable public profile:** `/profile/<address>` — on-chain skill collection, stats, streak. A share button for other social networks (X/Telegram/copy link) with a preview card (OG image) — every share is free acquisition (K-factor).
- Moderation: rate limit + message length first; report/mute follow later. A P2P marketplace (escrow listings between users) comes once the Plaza is alive — v1 is chat-based promotion, and the EIP-2981 royalty already applies to any transfer.

### 7.5 Leaderboard & Identity

- Leaderboards: global, weekly (reset every Monday), friends-only, club, daily challenge.
- Identity: GIWA ID as the on-chain username; a public profile (stats, skill/skin collection, streak).

### 7.6 Metrics (for the GASOK KPIs)

DAU & D1/D7/D30 retention (daily challenge + quests), K-factor (referral + share card), matches per user per day, guest → wallet-linked conversion. Each feature above targets at least one of these metrics.

## 8. Open Questions (next iteration)

1. Draft phase: are numbers arranged freely from 1–25, or from a larger pool (e.g. 1–50) so that not every board holds the same numbers?
2. Skill pricing: fixed price vs a dutch auction per drop?
3. Non-NFT starter skills: how long before a user "graduates" to NFTs?
4. Anti-cheat: anchor a match replay hash to the chain per batch (optional, cheap on GIWA)?
5. Daily challenge: score by the minimum number of calls, by a timer, or a combination?
6. Clubs: what is the maximum member count, and does a club need an on-chain representation (later) or stay fully off-chain for now?

## 9. Short Roadmap

1. **W1:** Finalize the concept + apply to GASOK (deadline 31 Jul).
2. **W2–4:** Web2 gameplay prototype (no chain) + balancing the 5 skills + **daily challenge**.
3. **W5–6:** Registry/Factory/Collection contracts on GIWA Sepolia + indexer + **quest engine & leaderboard**.
4. **W7–8:** Marketplace + ownership integration + **friends/private room/share card** → MVP demo.
