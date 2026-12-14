# TheBingoFi Server API

This document is for the frontend developers (Next.js + `socket.io-client` +
`wagmi`/`viem`) who consume `apps/server/`. This server is **authoritative**:
every game rule (turn order, board validation, win detection, daily challenge
scoring) is re-validated on the server — the client is never trusted.

Two API surfaces:

1. **Realtime (Socket.IO)** — rooms/matchmaking, draft phase, live match,
   plus the global Clubhouse: posts (the `plaza:*` events), the activity
   feed and clubs (not per room).
2. **HTTP JSON** — daily challenge (read/play/leaderboard/streak), quests,
   progression, the linked-wallet probe, and skill NFT metadata, without
   needing a persistent socket connection.

Both run on the same port (`PORT`, default `3001`), see
`apps/server/src/index.ts`.

---

## 1. Realtime (Socket.IO)

### Connect

```ts
import { io } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@thebingofi/protocol";

const socket = io("http://localhost:3001", {
  // guest play: no auth/token of any kind is needed to start playing.
}) as import("socket.io-client").Socket<ServerToClientEvents, ClientToServerEvents>;
```

A browser connection is accepted only from an `Origin` in `ALLOWED_ORIGINS`
(§3); the handshake of any other origin is refused. A client without an
`Origin` header (non-browser) may connect, but cannot request a wallet
challenge.

> Type note: the `Socket<ListenEvents, EmitEvents>` generic from
> `socket.io-client` has the **opposite** order from the server-side
> `socket.io` one (`Server<ClientToServerEvents, ServerToClientEvents>`) —
> the client side *listens* to `ServerToClientEvents` and *emits*
> `ClientToServerEvents`.

`ClientToServerEvents`/`ServerToClientEvents` (plus every view type such as
`LobbyView`, `MatchView`) are exported from `@thebingofi/protocol` — the
exact same single source of truth the server uses to type
`new Server<...>(...)`, so they can never drift from the real
implementation.

### Ack pattern

Every client→server event uses an ack callback (not a promise/separate
event): the server ALWAYS calls back with one of the two shapes below, it
never simply stays silent.

```ts
type Ack<T> = (
  response: ({ ok: true } & T) | { ok: false; error: string; code?: ErrorCode }
) => void;
```

On failure the ack carries two fields, and they are **not** interchangeable:

- `error` — an English diagnostic for logs and developers. Its wording is
  NOT a stable API and may change at any time. Never string-match it.
- `code` — the stable, machine-readable reason (see
  [section 6, Error codes](#6-error-codes)). This is what a client branches
  on and what it maps to a localized message.

> **Careful: `code` carries TWO meanings.** In the SUCCESS ack of
> `room:create`/`room:join`/`room:quick`/`room:createBot`
> (`RoomJoinedAckData`), `code` is the ROOM CODE (e.g. `"7KQ2"`); in the
> failure branch, `code` is an `ErrorCode` (e.g. `"ROOM_FULL"`). Check
> `res.ok` first — TypeScript narrows the union for you, never read
> `res.code` before that.

A generic usage example:

```ts
socket.emit("room:create", { nickname: "Alice" }, (res) => {
  if (!res.ok) {
    // Branch on `code`, show a localized string; log `error` for developers.
    if (res.code === "INVALID_NICKNAME") showNicknameFieldError();
    console.error(res.code, res.error);
    return;
  }
  console.log(res.code, res.playerId, res.view);
});
```

### Event table: client → server

| Event | Payload | Success ack | Notes |
|---|---|---|---|
| `identity:hello` | `{ token?: string }` | `{ playerId, token, wallet }` | Stable identity handshake — see "Identity (stable account)" below. May be called at any time, before or after joining a room; optional (the server automatically falls back to an anonymous identity if it is never called). |
| `room:create` | `{ nickname: string, mode?: "casual" \| "standard", maxPlayers?: number, isPublic?: boolean }` | `{ code, playerId, view: LobbyView }` | Create a new room; the caller becomes host. `mode` defaults to `"casual"`. `"standard"` is rejected when the chain is not configured on the server (see §4 "Chain Reader" and "Room mode & Loadout" below). `maxPlayers` (2-5, default 5) and `isPublic` (default `false` → private, code-only) — see "Quick Match & Room Browser" below. |
| `room:join` | `{ code: string, nickname: string }` | `{ code, playerId, view: LobbyView }` | Fails when the room does not exist, is past its `lobby` (drafting, playing or finished), or is full (that room's `maxPlayers`, default 5). |
| `room:leave` | `{}` | `{}` | In `lobby` and `draft` the seat is removed (a VS Bot room is deleted). Mid-match (`playing`) the leaver **forfeits**: a played loss for them, and the match goes on for everyone else; once one player is left, `match:ended` fires with them as `winnerId` and `reason: "forfeit"`. See "Clocks, disconnects and forfeits" below. |
| `room:list` | `{}` | `{ rooms: RoomSummary[] }` | The list of PUBLIC rooms still in the `lobby` phase that still have a free seat. Private rooms never show up. See "Quick Match & Room Browser" below. |
| `room:quick` | `{ nickname: string, size: number, mode?: "casual" \| "standard" }` | `{ code, playerId, view: LobbyView }` | Quick Match: join a matching public quick-match room of the same `mode` (default `"casual"`), or create a new one. `size` = target player count (2-5). `"standard"` is the Skills On queue, matched only with other standard rooms. See "Quick Match & Room Browser" below. |
| `room:createBot` | `{ nickname: string, level: number, mode?: "casual" \| "standard" }` | `{ code, playerId, view: LobbyView }` | VS Bot: a private 1v1 room against a bot, straight into the `draft` phase. `level` 1-10. `mode` defaults to `"casual"`; `"standard"` gives the bot starter skills (Lv4+) and lets you set a loadout. See "VS Bot" below. |
| `room:resume` | `{}` | `{ code, playerId, view: LobbyView }` | Takes back the `draft`/`playing` seat this account still holds after a reconnect or reload (call it after `identity:hello`); `room:state` and `match:state` follow. `NOT_IN_ROOM` when there is none. See "Clocks, disconnects and forfeits" below. |
| `room:rematch` | `{}` | `{ view: LobbyView }` | After a match in a code room (Create Room): the SAME room goes back to `lobby`, same code, keeping the seats that are still connected (the host role passes on if the host left). Any seated player may call it; the host then starts the next draft as usual, and everyone in the room gets `room:state`. `WRONG_PHASE` before the match has ended, and in Quick Match and VS Bot rooms (the client starts a fresh room of the same kind instead). `RESULT_PENDING` while the finished match is still being recorded (until `match:ended` has gone out): ask again in a moment. |
| `draft:start` | `{}` | `{ view: LobbyView }` | Host only, only from the `lobby` phase, at least 2 players. |
| `draft:submit` | `{ numbers: number[] }` | `{ view: LobbyView }` | `numbers` = a 5x5 board (25 numbers 1-25, row-major, no duplicates). The room moves to `playing` as soon as ALL players have submitted (including the bot, which already submitted automatically in `room:createBot`), or when the 60 s draft clock auto-arranges the missing boards. |
| `match:call` | `{ number: number }` | `{ view: MatchView }` | Only valid when it is the caller's turn (`match.currentTurnPlayerId`), the number 1-25 has not been called or locked yet, and it is not on an opponent's unplayed skill card (`MatchView.reservedNumbers`, else `NUMBER_RESERVED`). A call passes the turn. In a VS Bot room the bot's turn is played automatically by the server (see "VS Bot" below) — the client never sends `match:call` for the bot. |
| `wallet:nonce` | `{ address: string, purpose: "link" \| "login" }` | `{ nonce: string, message: string }` | Issue a single-use EIP-4361 (SIWE) challenge for `address`, bound to this socket and `purpose` (see "Wallet link" below). Needs an allowlisted `Origin` (`ORIGIN_NOT_ALLOWED` otherwise). |
| `wallet:link` | `{ message: string, signature: string }` | `{ address: string }` | Verify a signed `"link"` challenge, then link its address to this socket's account (see "Wallet link" below). |
| `wallet:login` | `{ message: string, signature: string }` | `{ playerId, token, wallet }` | Verify a signed `"login"` challenge and RECOVER the account already linked to its address; the acked `token` is freshly rotated and other sockets still on the old token are disconnected. Rejected with `WALLET_NO_ACCOUNT` when nothing is linked to that address, and with `WALLET_LOGIN_IN_ROOM` while this socket holds an unfinished seat; a finished room is let go (see "Wallet login (sessions)" below). |
| `loadout:set` | `{ skillIds: number[] }` | `{ view: LobbyView }` | Set the loadout (0-2 unique skill ids) — only in a `mode: "standard"` room, phase `lobby`/`draft`, requires `wallet:link` first (see "Room mode & Loadout" below). |
| `skill:use` | `{ effectType: string, args?: { cellIndex?: number } }` | `{ view: MatchView }` | Use 1 skill from your own loadout on your own turn, before your call (it never ends the turn). Only `CELL_SWAP` takes `args`. See "Skill in-match" below. |
| `skill:respond` | `{ nullify: boolean }` | `{ view: MatchView }` | Answer a Nullify window (`true` = cancel the opponent's skill, `false` = let it through). See "Skill in-match" below. |
| `plaza:send` | `{ nickname: string, text: string, skillId?: number, replyTo?: string, attachment?: PlazaAttachment }` | `{ message: PlazaMessage }` | Post to the Clubhouse (the GLOBAL chat, not per room; the event keeps its old Plaza name) — works without joining a room or linking a wallet (guest play), once the account has finished one match (`PLAY_FIRST` otherwise). `replyTo` optional = the parent message id being replied to (max depth 1 level). `attachment` optional = a structured attachment (skill card/match result/board) — the OLD `skillId` is still accepted too. See "Plaza chat" below. |
| `plaza:history` | `{}` | `{ messages: PlazaMessage[] }` | Fetch the Plaza history buffer (the last 300 messages at most, oldest→newest, posts AND replies mixed flat — the client is the one that groups them into threads). Also subscribes the socket to the Clubhouse broadcasts. See "Plaza chat" below. |

The Clubhouse feed and club events (`feed:history`, `feed:react`, `plaza:report`, `club:*`) and `referral:claim` have their own tables below: "Clubhouse feed and moderation", "Clubs" and "Socket `referral:claim`".

### Event table: server → client

| Event | Payload | When it is sent |
|---|---|---|
| `room:state` | `LobbyView` | Broadcast to every socket in the room whenever the lobby/draft state changes (join, start draft, submit board, wallet:link, loadout:set). A `room:quick`/`room:createBot` that CREATES a new room on its own does NOT trigger this broadcast (there is nobody else to notify, exactly like `room:create`) — only the side that really JOINS (including a `room:quick` that finds a matching room) triggers it, exactly like `room:join`. |
| `match:state` | `MatchView` | Broadcast **per viewer** (see below) on every successful `match:call`/`skill:use`/`skill:respond` (including a bot turn played automatically), and once when the room has just moved to `playing`. |
| `match:ended` | `{ winnerId: string \| null, reason?: MatchEndReason, tiedWith?: string[] }` | The match is over, and the server always fills `winnerId` in (the `null` in the type is never sent). Sent only after the players' played/won tally for this match is written, so a `plaza:send` right after it already passes `PLAY_FIRST` (when the match counts, see "Matches that don't count"). No `reason`: a BINGO, through a call, a skill effect or a bot's turn. When one action gives several boards their 5th line, the player who acted wins, then the next in turn order; `tiedWith` lists the other players who completed BINGO on that action (absent without a tie). `reason: "forfeit"`: every other seat forfeited (left, reconnect grace expired, or idle) and `winnerId` is the last player standing. `MatchEndReason` (`@thebingofi/protocol`) is a CLOSED union, today only `"forfeit"`, so a client maps each case to a localized sentence and the compiler catches one it forgot. |
| `quest:completed` | `{ questId: string, title: { en: string, ko: string } }` | Sent to **that player's own socket only** (not a room broadcast) whenever one of that player's quests has just completed — including quests of type `skill_used` and bot ladder quests (`minBotLevel`, see "Quest bot ladder" below). Targeted through the stable `accountId` (see "Identity" above) — transparent for the FE (the same socket still receives it), but it does mean progress is now consistent across matches/reconnects instead of resetting every match as it used to. `title` is a `LocalizedText` (`@thebingofi/i18n`, Phase 2 i18n) — an `{ en, ko }` object, NOT a single string; the client picks the language with `pickText(title, locale)`, the server never decides the language. |
| `skill:pending` | `{ playerId: string, effectType: string, awaiting: string[] }` | Broadcast to the room when a skill use opens a Nullify window (once, when the window opens — see "Skill in-match" below). |
| `skill:resolved` | `{ playerId: string, effectType: string, nullified: boolean, nullifiedBy?: string }` | Broadcast to the room when a pending skill finishes — either cancelled (`nullified: true`, `nullifiedBy` filled in) or successful (`nullified: false`), including when the 15-second window expires with no answer. |
| `plaza:message` | `PlazaMessage` | Broadcast to **every socket with the Clubhouse open** (not just one room) on every successful `plaza:send` — including back to the sender when it has the Clubhouse open. A socket opens the Clubhouse with its first `plaza:history` or `feed:history` and closes it by taking a seat; a reconnected socket is a new socket and asks again. Always exactly ONE message (post or reply, same shape — check `replyTo` to tell them apart), the client assembles the rest. See "Plaza chat" below. |
| `plaza:hidden`, `feed:event`, `feed:reaction` | see "Clubhouse feed and moderation" | Broadcast to every socket with the Clubhouse open, like `plaza:message`. |
| `session:notice` | `{ code: ErrorCode }` | To one socket, just before it loses its seat or session: `SEAT_MOVED` (another tab or device took the seat with `room:resume`), `BANNED` (dropped from a draft), `SIGNED_IN_ELSEWHERE` (the account's wallet signed in on another device; the socket is disconnected next). The client shows it like a failed ack's `code`. |

### `LobbyView`

```ts
interface LobbyView {
  code: string;
  phase: "lobby" | "draft" | "playing" | "finished";
  hostId: string;
  mode: "casual" | "standard";
  maxPlayers: number;        // room capacity, 2-5 — pair it with players.length to render "2/4"
  visibility: "public" | "private";
  autoStart: boolean;        // a Quick Match room: starts by itself once full (draft:start refused), rematches by queueing again
  players: {
    playerId: string;
    nickname: string;
    connected: boolean;
    hasSubmittedBoard: boolean;
    wallet?: string;          // linked address, lowercase — see "Wallet link" below
    loadout?: number[];       // on-chain verified skill ids — PUBLIC, see "Room mode & Loadout" below
    botSkills?: string[];     // a standard VS Bot seat's own skills (effectTypes); it holds no NFTs, so it has no `loadout`
    isBot: boolean;           // true for a VS Bot seat (see "VS Bot" below)
    botLevel?: number;        // ONLY filled in for a bot seat (1-10) — the FE uses it to render its own "Bot Lv{level}" label, without parsing the nickname
  }[];
  draftDeadline?: number;     // epoch ms when missing boards get auto-arranged; set during "draft"
}
```

`wallet`/`loadout` are public on purpose (everyone in the room sees the
opponents' picks) — the only thing that stays secret is the board contents
(`MatchView.board`, see below). A bot's board NEVER leaks either — a bot is
just an ordinary `MatchPlayer` in the engine's eyes, so the same board
redaction rule automatically applies to it too.

### Board redaction (important)

`MatchView.board` **only ever contains the viewer's own board**. An
opponent's board never appears in any payload — this is why `match:state` is
emitted per socket instead of once per room. Do not assume
`players[].board` exists; that field is simply not sent.

```ts
interface MatchView {
  code: string;
  status: "in_progress" | "finished";
  calledNumbers: number[];
  currentTurnPlayerId?: string;
  winnerId?: string;
  board?: number[];        // the VIEWER's own board only
  players: {
    playerId: string;
    nickname: string;
    connected: boolean;
    lineCount: number;      // number of completed lines (that VIEWER's own ghost+daub counted in), WITHOUT leaking their board
    isBot: boolean;          // same as LobbyView.players[].isBot
    botLevel?: number;       // same as LobbyView.players[].botLevel — ONLY filled in for a bot seat
    forfeited?: boolean;     // out of the match (left, grace expired, or idle); still listed for the result
  }[];

  // -- skill state, see "Skill in-match" below --

  loadout?: { effectType: string, chargesLeft: number, number?: number }[]; // the VIEWER's own loadout only, never another player's; `number` = the card's number
  daubedCells?: number[];   // cells the VIEWER themselves Wild-Daubed (index 0-24), never another player's
  ghostNumbers?: number[];  // numbers the VIEWER themselves Ghost-Called, never another player's
  pendingSkill?: { playerId: string, effectType: string, awaiting: string[] }; // public — the skill currently awaiting a Nullify decision, if any
  lockedNumbers?: number[]; // public — numbers taken by a Ghost Call; nobody can call them any more
  reservedNumbers?: number[]; // the VIEWER can't call these: they sit on an opponent's unplayed skill card
  turnDeadline?: number;    // epoch ms when the current turn auto-calls (absent on a bot's turn or during a Nullify window)
}
```

`loadout`/`daubedCells`/`ghostNumbers` follow the board redaction rule:
**ONLY** the viewer's own. `pendingSkill` is public (who used which skill,
who still has to answer) but NEVER includes that skill's `args` (e.g. Wild
Swap's `cellIndex`) — that is already enough to render an "opponent used
X, respond?" banner without leaking board details.

### Identity (stable account)

**The problem it solves**: previously the `playerId` returned by
`room:create`/`room:join`/etc. was a freshly generated `randomUUID()` EVERY
time — if quest progress or scores were keyed on that `playerId`, progress
effectively reset every match/reconnect. `identity:hello` gives every player
a **stable `accountId`** (also called `playerId` inside its own
`identity:hello` payload in this document — see the naming note below) that
survives across matches, across rooms, even across reconnects, as long as
the client stores its `token`.

```ts
socket.emit("identity:hello", { token: savedToken }, (res) => {
  if (!res.ok) return;
  const { playerId: accountId, token, wallet } = res;
  localStorage.setItem("thebingofi_token", token); // save it for the next session
  // `wallet` is the account's linked address (lowercase) or null — see
  // "Wallet login (sessions)" below for what a client owes a non-null one.
});
```

- **First time** (no stored `token`) → send `identity:hello({})`. The
  server creates a new account (`id = randomUUID()`), creates a random
  `token` (32 bytes, hex), stores **only its hash** (`sha256`), and replies
  `{ playerId, token, wallet: null }` — `playerId` here is the stable
  `accountId`, `token` is the raw credential (the only moment the client
  ever sees it in full — the server never stores/returns its plaintext
  again after this).
- **Subsequent visits** → store the `token` (e.g. in `localStorage`) and
  send `identity:hello({ token })` on connect. When its hash matches a
  stored one, the server replies with the SAME `playerId` + the SAME
  `token` (it is never rotated here — `wallet:login` is the one path that
  rotates) and updates `last_seen_at`.
- **`wallet`** (added in Phase 17, wallet-bound sessions) is the address
  linked to that account, lowercase, or `null` for a guest account. It is
  purely ADDITIVE: `playerId`/`token` are unchanged and a client that
  ignores the field behaves exactly as before. A client that does read it
  owes the rule in "Wallet login (sessions)" below — a wallet-bound
  session may only be PRESENTED while that wallet is connected.
- **An unknown/foreign token** (lost, wrong, or simply never issued in the
  first place) → NOT an error; the server just creates a new identity as on
  a first visit.
- **A guest who never calls `identity:hello` at all** — the old flow keeps
  working with no client-side change whatsoever: the server automatically
  creates an "ephemeral" anonymous identity the first time one is needed
  (on the first `room:create`/`room:join`/`room:quick`/`room:createBot` or
  `wallet:link` on that socket). "Ephemeral" here means the client is never
  told its token, so that identity cannot be resumed after a reconnect
  (every reconnect = another brand new anonymous account) — BUT for as long
  as that socket stays connected, quest progress etc. stay consistent
  against ONE single account for the whole session, instead of resetting on
  every room/match change as before.

**The confusing `playerId` naming (deliberate, follow it as-is)**: the
`playerId` field in the `identity:hello` ack (the accountId, stable across
matches/rooms) is NOT the same `playerId` field returned by
`room:create`/`room:join`/`room:quick`/`room:createBot` (unchanged: the
ephemeral per-room seat id, used for turn order & board redaction — see
`LobbyView`/`MatchView` above, its semantics have NOT changed). Both ids
live side by side; the FE has to store them separately — the `accountId`
from `identity:hello` for quests/leaderboards, the per-room `playerId` for
every in-match interaction as usual.

**Wallet link now saves the wallet onto the account**: `wallet:link` (see
below) now, ON TOP of the old behaviour (attaching the wallet to the
`RoomPlayer` when the socket is in a room), also stores the wallet on the
stable account row (`players.wallet`, unique). When that wallet is already
linked to a DIFFERENT account → `wallet:link` is rejected (`ok: false`, the
message mentions "wallet"/"account") — one wallet may only be linked to one
account. Linking the SAME wallet to the SAME account again still succeeds
(idempotent). `wallet:link` may be called before `identity:hello` — in that
case the server first creates an account (ephemeral, see above) for that
socket, then links its wallet.

### Full flow: create → join → draft → play → finish

```ts
// 1) The host creates a room
socket.emit("room:create", { nickname: "Host" }, (res) => {
  if (!res.ok) return;
  const { code, playerId } = res;

  // 2) Other players join with the code (each on their own socket)
  //    guestSocket.emit("room:join", { code, nickname: "Guest" }, ...)

  // 3) The host starts the draft (at least 2 players have joined)
  socket.emit("draft:start", {}, (res) => { /* ... */ });

  // 4) Every player submits their own board (5x5, 1-25, unique)
  socket.emit("draft:submit", { numbers: myBoard }, (res) => {
    // as soon as ALL players have submitted, the room moves to "playing" and
    // the first match:state is broadcast automatically (calledNumbers is still [])
  });

  // 5) Listen for turns & match state
  socket.on("match:state", (view) => {
    const myTurn = view.currentTurnPlayerId === playerId;
    // render your own board (view.board), the called numbers, whose turn it is
  });

  // 6) On your own turn, call a number
  socket.emit("match:call", { number: 7 }, (res) => { /* ... */ });

  // 7) The match is over
  socket.on("match:ended", ({ winnerId, reason }) => { /* ... */ });

  // Quests (optional, per player) — title: { en, ko } (LocalizedText), pick
  // the language on the client with pickText(title, locale).
  socket.on("quest:completed", ({ questId, title }) => { /* toast, etc. */ });
});
```

### Clocks, disconnects and forfeits

- **One live seat per account.** `room:create/join/quick/createBot` answer `ALREADY_IN_ROOM` while the account still
  holds an unfinished, non-forfeited seat (any socket, any tab). A finished room is released automatically.
- **Turn clock (25 s).** `MatchView.turnDeadline` (epoch ms) counts down the current human turn; at zero the server
  calls a random open number for that player (never one of their own unplayed card numbers while anything else is
  open). The first two timeouts in a row are auto-called; the third forfeits the seat without a call. Any call or
  skill resets the count. No clock on a bot's turn or while a Nullify window is open.
- **Draft clock (60 s).** `LobbyView.draftDeadline`; at zero every missing board is auto-arranged and the match starts.
- **Reconnect grace (60 s).** A dropped socket keeps its lobby/draft/playing seat (`connected: false`; a host stays
  host, so a lobby reload comes back as host, and only when the grace expires does host pass on to a player who is
  still there; `room:leave` hands it on at once). The client calls `room:resume` after `identity:hello` on the new socket to
  take it back (acks like `room:join`, then `room:state` and `match:state` follow); `room:resume({ code })` also
  reaches the player's seat in that room once its match has finished, to show the result. Grace expiry drops a
  lobby/draft seat or forfeits a playing one; a seat still away when the draft clock runs out (while someone else is
  still there) keeps its grace and gets an auto-arranged board like the others. A room whose only seats are away is
  not listed or matched. A Quick Match lobby or draft is the exception: a dropped seat there is freed at once (it
  would otherwise fill the room with someone who is gone, or hold a stranger in a dead draft), the others go back to
  the queue, and a player who comes back simply queues again. While seated,
  `identity:hello` cannot switch the socket to another account (`ALREADY_IN_ROOM`).
- **Room lifetime.** A finished room is deleted once nobody in it is connected, or 5 min later while a seat that was
  away at the end may still come back to its result; a lobby idle for 30 min once nobody in it is connected.
- **Forfeit.** `room:leave` mid-match, an expired grace, or a third timed-out turn in a row take the seat out
  (`MatchPlayerPublicView.forfeited`). The forfeiter gets a played loss; once one player is left they win and
  `match:ended` carries `reason: "forfeit"`. A match never ends without a result anymore.
- **Matches that don't count.** A match that ends with fewer calls than the points config's `minCalls` (default 8;
  Ghost Calls count) is recorded but credits nothing: no XP, `wins`/`matchesPlayed`, quest progress (so it can't
  pass `PLAY_FIRST`), referral qualification, club win or feed card. The last seat standing is credited the win
  even while it is away inside its grace. A forfeited seat gets no quest progress from calls made after it left. The
  draft clock starts no match while no human is connected.
- **Wins over throwaway accounts.** A win against humans counts (match won BP, `match_won` quests and XP, the win
  card, Club Battle) only when at least one other human at the table was *established* when the match started: an
  account at least 24h old AND with 3+ qualifying matches, i.e. counted, not forfeited, and against an established
  human or VS Bot Lv5+ (`identity/established.ts`, BIN-96; a linked wallet alone is not enough). Otherwise
  the match still finishes normally, `match:ended` names the winner and everyone gets the played match (XP, played
  BP, played quests); only the win credits nothing. VS Bot wins are unaffected.
- **Clubhouse stamps.** `feed:react` needs one finished match, like posting (`PLAY_FIRST`).
- **Ties.** When one call or skill gives several players 5 lines, the actor wins, then turn order;
  `match:ended.tiedWith` lists the others. Actions after the end ack `MATCH_FINISHED`.
- **Who starts.** The first turn is random.
- **Rate limit.** Every client event spends from a per-socket token bucket (30, refilling 10/s); past it the ack is
  `RATE_LIMITED`. New guest accounts (a token-less or unknown `identity:hello`, or the automatic fallback) spend from
  a per-network bucket (30, refilling one per 6 s; the last `X-Forwarded-For` hop, loopback exempt). A network is
  an IPv4 address or an IPv6 /64, so rotating addresses inside one /64 shares the bucket.
- Room codes are 8 characters.

### Quick Match & Room Browser (docs/gameplay.mdx)

Three ways into a match WITHOUT waiting around in an empty lobby, all built
on top of the existing `room:create`/`room:join` — no new mechanism at the
engine level, only a `Room` that now carries `maxPlayers` (2-5, default 5),
`visibility` (`"public"`/`"private"`, default `"private"`), and `autoStart`.

- **Create Room (manual, already existed, now more flexible)** —
  `room:create({ nickname, mode?, maxPlayers?, isPublic? })`. `maxPlayers`
  2-5 (default 5), `isPublic` (default `false`) decides whether this room
  shows up in `room:list`. A manual room does NOT `autoStart` — the host
  still has to call `draft:start` even once it is full.
- **Room Browser** — `room:list({})` → `{ rooms: RoomSummary[] }`, the list
  of PUBLIC rooms still in the `lobby` phase that still have a free seat:

  ```ts
  interface RoomSummary {
    code: string;
    hostNickname: string;
    playerCount: number;
    maxPlayers: number;
    mode: "casual" | "standard";
  }
  ```

  Private rooms NEVER show up here, and neither do rooms that are already
  full or past the `lobby` phase (already drafting/playing). Click one →
  `room:join({ code, nickname })` as usual.
- **Quick Match (VS Player)** — `room:quick({ nickname, size, mode? })`,
  `size` 2-5, `mode` `"casual"` (default) or `"standard"` (Skills On: a
  separate queue, matched only with other standard rooms; players link a
  wallet and `loadout:set` during the draft). The server looks for a public
  quick-match room of the same mode with `maxPlayers === size` that still
  has a free seat →
  joins it; when there is none → it creates a new public room with
  `autoStart: true`. As soon as that `autoStart` room is full
  (`players.length === maxPlayers`), the phase moves to `draft`
  automatically — WITHOUT `draft:start`, without any host action at all.
  The ack is exactly the same as `room:create`/`room:join`
  (`{ code, playerId, view: LobbyView }`), so the client does not need to
  know whether it just joined or just created the room.

```ts
// Two different players, two independent room:quick calls with the same size
// → both end up in the SAME room as soon as the second one arrives, and the
// draft starts right away without anyone calling draft:start.
socket.emit("room:quick", { nickname: "Alice", size: 2 }, (res) => {
  if (!res.ok) return;
  // res.view.phase === "lobby" when it is not full yet, "draft" when it filled up immediately
});
```

### VS Bot (docs/gameplay.mdx)

Play solo against a bot, 10 difficulty levels, the match starts INSTANTLY
(no lobby at all) — a good fit for onboarding new players before they play
other people.

- **`room:createBot({ nickname, level, mode? })`** — `level` is an integer
  1-10 (Lv1 is almost random, Lv10 always picks the optimal call — see
  `packages/engine/src/bot/bot.ts`). It creates a PRIVATE room with 2
  seats: the caller (host) + 1 bot (`playerId` shaped `bot:<uuid>`,
  `nickname: "Bot Lv<level>"`, `players[].isBot: true` in `LobbyView`).
  `mode` is `"casual"` (default, no skills) or `"standard"`: the bot then
  carries one random starter skill from Lv4 and a Nullify from Lv8
  (`players[].botSkills`), and the human may `loadout:set` during the
  draft. The room starts DIRECTLY in the `draft` phase — the bot has
  already "submitted" its own random board right there and then, so the
  moment the caller calls `draft:submit` the match starts as usual. The
  first turn is random, as in every room.
- **The bot's turn** — the server itself runs `match:call` for the bot
  automatically as soon as its turn arrives, after a short delay (700 ms
  ±40%, so it feels like an opponent "thinking" rather than something
  instant) — the client NEVER sends `match:call` on the bot's behalf. In
  standard mode the bot first plays a skill when its card's number
  finishes a line on the spot, and it answers a Nullify window itself
  (spending Nullify only against a rival with 3+ lines). Once the bot has
  called, `match:state` is broadcast exactly like a human call (quest
  events included), and when the bot wins, `match:ended` fires with the bot
  as `winnerId` as usual. The bot ONLY ever sees public information (its
  own board + `calledNumbers`) — the human's board is never passed to the
  bot logic (fair by construction), and per the board redaction rule the
  bot's own board never leaks into the human's `MatchView` either.
- **The bot ladder = quests** — beating a Lv1/3/5/7/10 bot each completes
  one seasonal quest (see "Quest bot ladder" below); beating a Lv5 bot, for
  example, automatically completes the Lv1+Lv3+Lv5 quests all at once.
- **When the human leaves or disconnects** — leaving during the `draft`
  deletes the room. Leaving mid-match is a forfeit like in any room: a
  played loss, and `match:ended` names the bot as `winnerId` with
  `reason: "forfeit"`. A disconnect keeps the seat for the 60 s reconnect
  grace (`room:resume` takes it back) while the bot keeps playing its own
  turns and the human's turns run on the normal 25 s clock; when the grace
  expires, the seat forfeits. A finished room with no human left is
  deleted.

```ts
socket.emit("room:createBot", { nickname: "Solo", level: 5 }, (res) => {
  if (!res.ok) return;
  const { code, playerId, view } = res;
  // view.phase is already "draft", view.players has 2 entries (you + the bot)

  socket.emit("draft:submit", { numbers: myBoard }, () => {
    // the match starts; the first turn is random
  });

  socket.on("match:state", (v) => {
    // when currentTurnPlayerId !== playerId it is the bot's turn - the server plays it automatically
  });
  socket.on("match:ended", ({ winnerId, reason }) => { /* winnerId can be you or the bot; reason "forfeit" if someone left */ });
});
```

### Wallet link (challenge → sign → link)

Guest play still works with no wallet at all (CLAUDE.md). A wallet only
needs to be linked when a player wants to use a skill NFT loadout in a
`mode: "standard"` room. Trust boundary: the server NEVER simply trusts an
`address` the client claims — it has to be proven by signing an
[EIP-4361](https://eips.ethereum.org/EIPS/eip-4361) (Sign-In with Ethereum)
message the server built itself.

1. **`wallet:nonce { address, purpose }`** — `purpose` is `"link"` or
   `"login"`. The server builds the whole SIWE message and replies
   `{ nonce, message }`:
   - `domain`/`URI`: the socket's handshake `Origin` (only an allowlisted
     one, see `ALLOWED_ORIGINS` in §3 — a phishing page never gets a
     message naming it, and the user's wallet flags a domain that is not
     the page it is on),
   - the claimed `address` (EIP-55), `Chain ID: 91342` (GIWA Sepolia),
   - a statement per purpose (`Link this wallet to your TheBingoFi
     account.` / `Sign in to TheBingoFi with this wallet.`),
   - a random nonce, `Issued At`, and `Expiration Time` (~5 minutes).

   The challenge is stored server-side keyed by its nonce, bound to this
   socket and purpose. A socket may hold a few at once (an automatic login
   and a lobby link never clobber each other).
2. The client **signs `message` verbatim** (wagmi `signMessage({ message })`)
   — it never builds or edits the message.
3. **`wallet:link { message, signature }`** — the server finds the
   challenge by the message's nonce (must be this socket's), consumes it
   (**single use**, whatever the outcome), and checks the message is
   byte-for-byte the one it issued, not expired, issued for `"link"`, and
   field by field (domain, URI, chain id, address, statement, expiry). The
   signature is then verified through a GIWA public client: EOA signatures
   locally, smart-contract wallets via ERC-1271/ERC-6492. On success →
   - the address is stored lowercase on the account (`players.wallet`),
     on the socket, and on the `RoomPlayer` when the socket is in a room,
   - ack `{ address }` (lowercase),
   - when the socket is in a room, `room:state` (LobbyView, with
     `players[].wallet` filled in) is re-broadcast to the whole room.

**Links are permanent.** An account that already has a wallet is never
re-bound to another one (`ACCOUNT_ALREADY_LINKED`), and a wallet belongs to
one account only (`WALLET_ALREADY_LINKED`) — a stolen token can neither
swap the owner's wallet out nor rotate one wallet through many accounts.

**The socket's wallet is always the account's.** `identity:hello` sets it
from the account row (a wallet-bound account gets its wallet back on
reconnect with no new signature; re-helloing as another account drops it),
and every room action re-reads it from the store before seating it.

`wallet:link` may be called at any time — before `room:create`/`room:join`
(the wallet is attached as soon as the room is created/joined), or once
already in a room (it updates the active `RoomPlayer` immediately +
broadcasts).

```ts
// FE-side sketch (see apps/web/src/lib/walletAuth.ts)
socket.emit("wallet:nonce", { address, purpose: "link" }, async (res) => {
  if (!res.ok) return;
  const signature = await signMessage({ message: res.message });
  socket.emit("wallet:link", { message: res.message, signature }, (linkRes) => {
    if (!linkRes.ok) return console.error(linkRes.code, linkRes.error);
    console.log("linked:", linkRes.address);
  });
});
```

### Wallet login (sessions)

**The gap it closes**: `wallet:link` makes the wallet an *attribute* of an
account. It is not a way IN. A player whose token was lost (new device,
new browser, cleared storage) could never reach their linked account again
— a fresh account trying to link that same wallet is answered
`WALLET_ALREADY_LINKED`, forever. `wallet:login` makes the wallet a real
**credential**: a signature is enough to get the account back.

Same challenge flow and verification as `wallet:link` above, with
`purpose: "login"` (a `"link"` challenge never logs in, and vice versa) —
the two differ only in what happens AFTER the signature checks out:

| | `wallet:link` | `wallet:login` |
|---|---|---|
| Direction | attaches an address to the account this socket already has | takes over the account that address is already linked to |
| Needs an existing link | no (it creates one) | **yes** — `WALLET_NO_ACCOUNT` otherwise |
| Token | untouched | **rotated** (a new one is acked) |
| Allowed in a room | yes | not while the match is unfinished — `WALLET_LOGIN_IN_ROOM` |

1. **`wallet:nonce { address, purpose: "login" }`** — as above.
2. The client **signs `message`** verbatim.
3. **`wallet:login { message, signature }`** — the server verifies the
   challenge and signature exactly as for `wallet:link`, then:
   - looks up the account whose `players.wallet` is that address
     (lowercased). None → `WALLET_NO_ACCOUNT` (nothing is created; the
     client stays a guest, and may offer `wallet:link` instead),
   - **rotates the account token**: a fresh 32-byte token is generated and
     its hash REPLACES `players.token_hash`,
   - **disconnects every other socket still bound to that account** (they
     hold the token just rotated away — another device, or a thief), each
     told `session:notice { code: "SIGNED_IN_ELSEWHERE" }` first,
   - attaches the account to this socket exactly like `identity:hello`
     does (the socket's previous, guest account is dropped),
   - acks `{ playerId, token, wallet }` — `playerId` is the stable
     accountId, `token` is the ROTATED credential, `wallet` the lowercase
     address.

**One live bearer token per account (deliberate)**: rotation kills whatever
token that account had before, on every login. A second device does not
share the first one's token — it re-enters with its own `wallet:login`
signature, which in turn kills the first device's token. That is the
intended revocation model, not a bug: a leaked token stops working the next
time the real owner signs in.

**Why it is refused in a room** (`WALLET_LOGIN_IN_ROOM`): quest,
progression and daily-streak events are attributed to the socket's
account. Swapping that mid-room would credit one account's match to
another. Leave the room first — this check runs before the challenge is
consumed, so the very same signature still works right after `room:leave`.

**The client-side session rule (presentation, not server-enforced)**: the
server cannot see whether a wallet is "connected" — that is a browser-side
concept. So the server keeps accepting a valid bearer token for a
wallet-bound account exactly as before, and the CLIENT owes the rule: an
account whose `identity:hello`/`wallet:login` ack reported a non-null
`wallet` may only be presented (nickname, level, XP, streak, quests) while
that wallet is actually connected. Disconnect the wallet → the UI falls
back to the guest state instantly; reconnect the same address → the stored
session is eligible again with no new signature. See
`apps/web/src/lib/session.ts` for the implementation of that rule.

```ts
// FE-side sketch (viem) — recovering an account on a fresh device
const { linked } = await fetch(`${API}/wallet/${address}`).then((r) => r.json()).then((e) => e.data);
if (!linked) return; // nothing to sign in to - stay a guest, offer wallet:link instead
socket.emit("wallet:nonce", { address, purpose: "login" }, async (res) => {
  if (!res.ok) return;
  const signature = await signMessage({ message: res.message });
  socket.emit("wallet:login", { message: res.message, signature }, (loginRes) => {
    if (!loginRes.ok) return console.error(loginRes.code, loginRes.error);
    saveSession(loginRes.wallet, { accountId: loginRes.playerId, token: loginRes.token });
  });
});
```

### Room mode & Loadout

- `room:create({ nickname, mode })` — `mode` defaults to `"casual"` (no
  skills, as it is today). `mode: "standard"` enables `loadout:set`, but is
  rejected (`ok: false`) when the server has no chain configured (see §4
  "Chain Reader" — it needs `REGISTRY_ADDRESS`+`COLLECTION_ADDRESS` or the
  deployment committed in `@thebingofi/chain`).
- **`loadout:set { skillIds }`** — `skillIds` = 0-2 unique integers ≥ 1.
  Requirements: the room has to be `mode: "standard"`, in phase `lobby` or
  `draft` (the loadout is **frozen** once the room moves to `playing` —
  setting it after that is rejected), and the socket has to have done
  `wallet:link` already. The server calls `chain/skillService.ts`'s
  `verifyLoadout(walletAddress, skillIds)` (registered + `active` + an
  effectType the engine implements + `maxPerLoadout` counted per
  effectType, then a fresh ownership read; an empty loadout needs no chain
  read at all) — when it is valid AND the room is still in `lobby`/`draft`
  once the chain has answered, the loadout is stored on the `RoomPlayer` and
  `room:state` is broadcast (a match that started meanwhile turns the ack
  into `WRONG_PHASE`); otherwise the ack is an
  error whose `code` AND `reason` BOTH come from the verifier itself:
  `code` is `LOADOUT_NOT_OWNED` (the wallet does not hold that skill) or
  `LOADOUT_INVALID` (any other rule: the skill is unregistered, not
  `active` or has an unsupported effectType, `maxPerLoadout` exceeded). An
  unreachable chain RPC is `CHAIN_UNAVAILABLE`. `reason` is the raw English
  diagnostic (e.g. "Skill 3 is not owned by this address"). As everywhere in
  this API, `reason`/`error` is NOT a stable API — clients always branch on
  `code`, and the server never parses the sentence.
- Players who do NOT set a loadout may still `draft:submit`/play as usual —
  free players stay competitive (CLAUDE.md), playing "plain" without
  skills.
- Once ALL players have submitted their board (the room moves to
  `playing`), the server resolves each stored on-chain `skillIds` into real
  charges for that match: `chargesLeft` is set from each skill's own
  registry entry, not from `loadout:set` (see "Skill in-match" below for
  the loadout shape used during a match). Ownership is re-checked right
  then against the seat's wallet (a fresh `balanceOfBatch`), together with
  the catalog's `active` flag: a skill transferred away or disabled since
  `loadout:set` is dropped. If the chain is unreachable at that moment the
  match still starts, without skills for that player. A player who set no
  loadout starts the match with no skills at all, exactly like a `casual`
  room.

```ts
// Condensed standard-room flow (assumes wallet:link is already done)
socket.emit("room:create", { nickname: "Host", mode: "standard" }, (res) => {
  if (!res.ok) return;
  const { code, playerId } = res;

  socket.emit("loadout:set", { skillIds: [1, 4] }, (res) => {
    if (!res.ok) return console.error(res.error); // e.g. the skill is not owned
    // res.view.players[].loadout is now public to everyone in the room
  });

  // draft:start / draft:submit / match:call as usual — other players may
  // join without a loadout and still play.
});
```

### Skill in-match

Once the match is `playing`, every player with a loadout (see "Room mode &
Loadout" above) can use their skills through `skill:use` — executed
entirely in the server engine (CLAUDE.md: "skill effects are executed on the
GAME SERVER, not on-chain"), never guessed by the client. 5 skills
(docs/skill-system.mdx).

Each skill acts on its card number N (the loadout instance's `number`, set from the back office's featured number; defaults 7/22/13/12/25). A skill whose N gives it nothing to do is refused with `SKILL_INVALID_TARGET` and keeps its charge.

| effectType | args | Effect | Opens a Nullify window? |
|---|---|---|---|
| `WILD_DAUB` | — | N is marked on your own board without being called. | Yes |
| `DOUBLE_CALL` | — | N is called for every board; it's still your turn. | Yes |
| `GHOST_CALL` | — | N is marked only on your own board (never enters `calledNumbers`) and joins `lockedNumbers`: nobody can call it again. | Yes |
| `CELL_SWAP` | `{ cellIndex }` (0-24) | N moves to `cellIndex` on your own board (the two numbers trade places). | **No** — it always resolves immediately. |
| `NULLIFY` | — | Not used through `skill:use` — only as a reaction via `skill:respond`; cancelling also marks N on your own board. | — |

**Flow: `skill:use` → (Nullify window, when an opponent holds NULLIFY) →
resolve.**

1. **`skill:use { effectType, args? }`** — only valid on the caller's own
   turn, before their call (a call passes the turn), while no other skill
   is waiting on a Nullify window, and while they still have a charge left
   for that `effectType`. Both cards of a loadout may be played in the same
   turn, and a skill never ends the turn (it restarts the turn clock). `args` is re-validated on the
   server according to `effectType` (see the table above) — whatever the
   client sends is never trusted raw. The charge is consumed the moment
   `skill:use` succeeds, regardless of the Nullify outcome later.
   - **CELL_SWAP**: resolves immediately, the ack `{ view }` already
     reflects the swapped board. `skill:resolved { nullified: false }` also
     fires immediately.
   - **WILD_DAUB/DOUBLE_CALL/GHOST_CALL**: when there IS an opponent
     holding a NULLIFY charge, a Nullify window opens —
     `MatchView.pendingSkill` is filled in and
     `skill:pending { playerId, effectType, awaiting }` is broadcast once
     to the whole room (`awaiting` = the ids of every opponent who can
     Nullify). When there is NO such opponent, it resolves immediately like
     CELL_SWAP.
2. **`skill:respond { nullify }`** — only valid from a player listed in
   `pendingSkill.awaiting`.
   - `nullify: true` — spends the responder's own NULLIFY charge, and the
     pending skill is CANCELLED (its effect never happens; the original
     user's charge is STILL spent, not refunded).
     `skill:resolved { nullified: true, nullifiedBy: <responder> }` is
     broadcast.
   - `nullify: false` ("let it through") — the responder is removed from
     `awaiting`. Once `awaiting` is empty (everyone has answered), the
     skill resolves normally — `skill:resolved { nullified: false }`.
3. **Window timeout (15 seconds)** — when an opponent in `awaiting` never
   sends `skill:respond`, the server automatically answers "let it through"
   (`nullify: false`) for ALL OF THEM once 15 seconds have passed since the
   window opened, so an AFK/silent opponent cannot lock the match forever.
   Same as a normal resolve — `skill:resolved { nullified: false }` still
   fires. (This value is configurable at server level through the internal
   `nullifyTimeoutMs` option — used by tests, not something the FE sets.)

**Reserved card numbers.** A card's number N belongs to its holder until
the card's last charge is spent: a `match:call` with an opponent's unplayed
card number is refused with `NUMBER_RESERVED`. `MatchView.reservedNumbers`
lists the numbers the viewer can't call (a forfeited seat's cards, Nullify
cards, numbers also on the viewer's own cards, and numbers already called or
locked are never in it). When honouring the reservations would leave the
caller nothing to call, the list is empty.

**Cell Swap and marks.** Called numbers and the caster's own Ghost Call
numbers stay marked wherever they move; a Wild Daub or Nullify mark belongs
to its cell (`daubedCells` are indices) and stays put.

Every time a skill really resolves (and is not Nullified): the quest event
`skill_used { playerId, effectType }` is recorded too (it can trigger
`quest:completed` when a quest matches), and a line/win produced by a skill
effect (e.g. Wild Daub completing the 5th line) triggers `match:ended`
exactly like a win through an ordinary `match:call`.

```ts
// Your own Wild Daub (it acts on the card's own number), wait for the Nullify window if there is one
socket.emit("skill:use", { effectType: "WILD_DAUB" }, (res) => {
  if (!res.ok) return console.error(res.error); // e.g. not your turn, no charge left
  // res.view.pendingSkill is filled in when an opponent can Nullify - wait for skill:resolved
});

socket.on("skill:pending", ({ playerId, effectType, awaiting }) => {
  // show an "opponent used X" banner to the players in `awaiting`
});

// As the opponent who is asked to answer:
socket.emit("skill:respond", { nullify: true }, (res) => {
  if (!res.ok) return console.error(res.error);
});

// Cell Swap: move the card's number to cell 12 of your own board (resolves at once)
socket.emit("skill:use", { effectType: "CELL_SWAP", args: { cellIndex: 12 } }, (res) => {
  if (!res.ok) return console.error(res.code); // e.g. SKILL_INVALID_TARGET when it's already there
});

socket.on("skill:resolved", ({ playerId, effectType, nullified, nullifiedBy }) => {
  // short history toast in the UI
});
```

### Plaza chat

The Clubhouse's **Posts** tab (formerly the Plaza; the events and routes keep
the `plaza` name): a **global** discussion/showcase space
(docs/social-growth.mdx) — not a per-match room chat. It needs no
`room:create`/`room:join`/`wallet:link` at all, full guest play (CLAUDE.md):
anyone with a connected socket can `plaza:history` right away, and
`plaza:send` once their account has finished one match (`PLAY_FIRST`).

```ts
interface PlazaMessage {
  id: string;
  nickname: string;
  text: string;
  skillId?: number;             // LEGACY — see "Structured attachments" below
  replyTo?: string;              // id of the parent message being replied to — absent means this is a top-level POST, see "Replies" below
  at: number;                    // Date.now() when the server stored the message
  attachment?: PlazaAttachment;  // structured attachment — see below
  wallet?: string;               // the author's linked wallet (lowercase) — their GET /profile/:address
}

type PlazaAttachment =
  | { kind: "skill"; skillId: number }
  | { kind: "result"; won: boolean; lines: number; calls: number; opponent?: string }
  | { kind: "board"; numbers: number[]; marked?: number[] };
```

- **`plaza:send { nickname, text, skillId?, replyTo?, attachment? }`** —
  the server fills in `id`/`at` (the client cannot forge them). Validation
  (in `apps/server/src/plaza/plaza.ts`, pure & unit-tested separately from the socket):
  - Requires one finished match (`PLAY_FIRST`); a banned account gets `BANNED`.
  - `nickname`: the game's nickname rule (see "Nicknames" below). When the
    account has taken a seat since the server started, the post carries
    THAT name and the payload's `nickname` is ignored, so one account can't
    post as another player.
  - `text`: 1-280 characters after tidying: control and invisible characters
    are dropped (newlines stay; an emoji's joiner stays), at most 4 combining
    marks per letter, at most one blank line in a row and 10 lines. Blocked
    words are masked with `*`. Text that tidies to nothing is `MESSAGE_EMPTY`.
  - `skillId` (optional, **LEGACY** — see "Structured attachments" below):
    an integer 1..2147483647. A skill card (this or `attachment.kind:
    "skill"`) needs a linked wallet that owns the skill: the server checks
    the catalog and a fresh ownership read, else `INVALID_ATTACHMENT` (and
    `CHAIN_UNAVAILABLE` when the chain can't answer).
  - `attachment` (optional — see "Structured attachments" below for the
    full rules per `kind`).
  - `replyTo` (optional, see "Replies" below): the id of a message that
    is still in the history window (the newest 300 messages) at that
    moment, and that message must not itself be a reply (max depth 1
    level). An older post that is still stored is `REPLY_TARGET_TOO_OLD`.
  - **Rate limit**: at least 2000ms between messages from the same socket
    AND from the same account on any socket (extra tabs or a reconnect
    don't reset it) — it applies EQUALLY to posts and replies, including
    a burst sent without waiting for acks (exactly one gets through). A
    message rejected for an invalid payload (including an invalid
    `replyTo`, `attachment` or skill ownership) does NOT consume a rate
    limit slot (you may retry immediately with a correct payload).
  - The ack and the broadcast carry the stored values: the tidied text and
    the parent's canonical (lower-case) `replyTo`.
  - A `result` or `board` card completes the daily "Share a result" quest
    only when it shows the sender's own last finished match (same
    `won`/`calls`, or the same board).
  - A validation failure OR hitting the rate limit → ack
    `{ ok: false, error }` with a clear message, e.g.:
    - `"You're sending messages too fast - wait a moment (1230ms left)"`
    - `"Parent message not found"` — `replyTo` points at an id that does
      not exist (it never existed, or it has already been pushed out of the
      in-memory ring buffer — see "Replies" below).
    - `"Cannot reply to a reply - max thread depth is 1"` — `replyTo`
      points at a message that itself already has a `replyTo`.
    - The `attachment` validation messages — see the full list under
      "Structured attachments" below, e.g. `"attachment.kind must be
      \"skill\", \"result\", or \"board\""`.
  - On success → ack `{ message: PlazaMessage }`, then `plaza:message` is
    broadcast (**not** to a single room) to every socket with the Clubhouse
    open (it sent `plaza:history` or `feed:history`), the sender included
    when it has. Always exactly one `PlazaMessage` (post or reply, identical
    shape).
- **`plaza:history {}`** — ack `{ messages: PlazaMessage[] }`, the buffer
  contents (the last 300 messages at most, oldest→newest) **flat and
  chronological** — posts and replies mixed, distinguished by `replyTo`.
  The client groups replies under their parent post into threads; the
  server never groups. Send it when the Clubhouse opens, and again after a
  reconnect: it also subscribes the socket to the Clubhouse broadcasts.

#### Structured attachments

`attachment` (optional, `PlazaAttachment` — see the type above) is the
richer successor to the plain `skillId`, for the three "showcase" cases of
docs/social-growth.mdx: showing off a skill card, showing off a match result, and
showing off a board. This is user input (a chat message) — it is validated
STRICTLY per `kind`, and it fails entirely (rather than being stored
half-valid) when a single field does not pass:

| `kind` | Field | Validation rule |
|---|---|---|
| `"skill"` | `skillId: number` | An integer 1..2147483647 that the sender's linked wallet owns (same as the legacy `skillId` above). |
| `"result"` | `won: boolean`<br>`lines: number`<br>`calls: number`<br>`opponent?: string` | `won` boolean, required. `lines` an integer 0-12 (the maximum number of lines that can be completed at once on a 5×5 board — 5 rows + 5 columns + 2 diagonals). `calls` an integer 1-25. A card whose `lines` need more marked cells than `calls` plus 2 (a Wild Daub or Nullify card marks one without a call) can't happen and is refused. `opponent` optional, tidied (control/invisible characters dropped) and word-filtered, 24 characters at most. |
| `"board"` | `numbers: number[]`<br>`marked?: number[]` | `numbers` MUST be a valid board — checked with the SAME `validateBoard` function used by `draft:submit` (25 unique numbers 1-25, row-major). `marked` optional: an array of integers 1-25, unique, **25 elements at most** (a longer array is rejected on its length alone, before its contents are ever validated — so a giant payload is never processed). |

A `kind` outside these three values (or an `attachment` that is not an
object) is rejected with a clear message (`'attachment.kind must be "skill",
"result", or "board"'` / `"attachment must be an object"`).

**Backward compatibility with the old `skillId`**: the top-level `skillId`
field is STILL accepted and stored as before (unchanged). But every time
the server RETURNS a message (`plaza:history`, and `plaza:message`/the
`plaza:send` ack — both come from the same `addMessage` return value) — when
that message has a `skillId` but NO `attachment`, the server automatically
injects the normalized `attachment: { kind: "skill", skillId }`. The effect:
a client ONLY ever has to render one field (`attachment`), it never needs a
separate render branch for the old `skillId` — this also holds for OLD
messages already in Postgres from before this feature existed (see
"Persistence" §5 below).

```ts
// send with a structured attachment
socket.emit(
  "plaza:send",
  { nickname: "Alice", text: "win streak!", attachment: { kind: "result", won: true, lines: 5, calls: 14, opponent: "Bob" } },
  (res) => {
    if (!res.ok) return console.error(res.error);
  },
);

// the old skillId still works — the attachment is normalized automatically on read-back
socket.emit("plaza:send", { nickname: "Alice", text: "my favourite card", skillId: 7 }, (res) => {
  if (!res.ok) return;
  // res.message.attachment === { kind: "skill", skillId: 7 } — already normalized
});
```

#### Replies (comments)

The Plaza supports ONE level of replies per message (not branching
threads) — CLAUDE.md: "Max thread depth is 1 level: a message that already
has a `replyTo` cannot be replied to again." The reason: deeply branching
threads are hard to render and were not part of the design.

```ts
// reply to the parent message with id "abc-123"
socket.emit(
  "plaza:send",
  { nickname: "Bob", text: "agreed!", replyTo: "abc-123" },
  (res) => {
    if (!res.ok) return console.error(res.error); // e.g. "Parent message not found"
  },
);
```

- The buffer capacity was raised from 100 → **300 messages** so old threads
  are not cut off too quickly (a post loses its replies when its parent
  gets pushed out of the ring buffer first). This is ONLY relevant for the
  in-memory mode (see below) — the Postgres mode never discards old rows,
  it only limits how many `plaza:history` returns.
- **When the parent of a reply is pushed out of the in-memory ring buffer**
  (a server restart or a full buffer), the reply that was ALREADY stored
  stays there and still shows up in `plaza:history` — the server never
  crashes over this. Its `replyTo` merely points at an id that is no longer
  in the `plaza:history` result; the client renders it as an ordinary post
  (not a thread). This differs from validation at SEND time: a
  `plaza:send` with a `replyTo` that is ALREADY gone at that moment is
  rejected (`"Parent message not found"`) — this rule is only about replies
  that were stored successfully and whose parent disappeared later.

```ts
socket.on("plaza:message", (msg) => {
  // render 1 chat line; when msg.attachment is set, render its card per
  // kind (skill/result/board) — msg.skillId is already normalized into
  // attachment when present, so checking attachment alone is enough, no
  // separate skillId check needed (see "Structured attachments" above);
  // when msg.replyTo is set, render it as a reply (or as an ordinary post
  // when its parent is not found in the client state)
});

socket.emit("plaza:history", {}, (res) => {
  if (res.ok) res.messages.forEach(renderPlazaMessage); // posts + replies, flat, the client groups them
});

socket.emit("plaza:send", { nickname: "Alice", text: "just pulled this one, GG all", skillId: 7 }, (res) => {
  if (!res.ok) return console.error(res.error); // e.g. rate limited, empty/too long text
});
```

Plaza messages live in Postgres (`plaza_messages`) when `DATABASE_URL` is set,
else in an in-memory buffer per server process (lost on restart). The rate
limit is always in memory, one per server (`createPlazaStore()`). Moderation:
the rate limit, the length cap and tidying, the word filter, `PLAY_FIRST`,
bans, reports and the client-side mute (see "Clubhouse feed and moderation" below).

---

### Clubhouse feed and moderation

The server writes **activity cards** on its own (`social/activityStore.ts`):

- `match_won`: a BINGO against players, or against a VS Bot Lv5 or higher. Forfeit wins and easier-bot wins make no card, and each player gets at most one win card per 10 minutes.
- `daily_played`: the first Daily play of the day.
- `quest_completed`: one card per call (or skill, shared result, referral) that finished weekly or season quests. Daily quests make no card.
- `level_up`: only for every 5th level (5, 10, 15, ...), once per level and at most once per 10 minutes per player.
- `streak`: Daily streaks of 3, 7, 14, 30, 50 or 100 days.
- `club_joined`: a player founded or joined a club.
- `club_goal`: the win that reached a club's weekly goal.

Cards carry the nickname and the linked `wallet` when there is one. They never carry the accountId.

| Event | Payload | Ack / data | Notes |
|---|---|---|---|
| `feed:history` | `{ before?: number, beforeId?: string }` | `{ events: ActivityEvent[] }` | Newest first, at most 30, older than `before` (epoch ms). For the next page send the last card's `at` and `id`: the id breaks ties, so cards from the same millisecond aren't skipped. `INVALID_PAYLOAD` for a `before` outside the Date range or a malformed `beforeId`. `mine` lists the caller's own stamps. Also subscribes the socket to the Clubhouse broadcasts below. |
| `feed:react` | `{ eventId, stamp }` | `{ eventId, reactions, mine }` | Toggles one stamp (`bingo`, `gg`, `fire` or `clap`); two quick toggles cancel out. Needs one finished match (`PLAY_FIRST`). `eventId` comes back (and is broadcast) as stored, lower-case. `NOT_FOUND` for an unknown card. |
| `plaza:report` | `{ messageId }` | `{ hidden: boolean }` | Once per player; needs `identity:hello` and one finished match (`PLAY_FIRST`), like posting. Three distinct established reporters (24h old and 3+ qualifying matches, see "Wins over throwaway accounts") hide the message (and its replies) for everyone; other reports are stored for the back office but hide nothing. `hidden` is true only for the report that hid it. |

Broadcasts go to every socket with the Clubhouse open (its first `feed:history` or `plaza:history` subscribes it; a reconnected socket asks again):

- `feed:event` (`ActivityEvent`): a new card.
- `feed:reaction` (`{ eventId, reactions }`): a card's stamp counts changed.
- `plaza:hidden` (`{ messageId }`): a reported message (and its replies) left the feed, or the back office deleted it (one event per message removed).

The server also guards free text:

- `plaza:send`, `plaza:report` and `feed:react` (stamps) need one finished match on the account, or they answer `PLAY_FIRST`.
- Blocked words in Plaza text and result-card opponents are replaced with asterisks (`social/moderation.ts`). Matching folds case, full-width and accented letters, look-alike Cyrillic/Greek letters, leetspeak (`1` and `|` read as i or l, `9`/`6` as g), `_ - .` and zero-width characters inside a word, spaced-out letters and glued words; a short allowlist keeps innocent compounds (출시발표, 시발점, Scunthorpe) intact.
- Nicknames and club names with a blocked word are refused.
- Muting a player happens in the client only.

#### Nicknames

Every event that takes a `nickname` (`room:create`, `room:join`, `room:quick`,
`room:createBot`, `plaza:send`, `club:create`, `club:join`) and `POST
/daily/play` apply one rule (`social/nickname.ts`), else `INVALID_NICKNAME`:

- Trimmed, runs of spaces collapsed, 1-24 characters (code points, so emoji count once).
- No control or invisible characters: NUL, newlines, zero-width and bidi
  characters, soft hyphen, word joiner, Hangul fillers, the blank Braille
  cell. Emoji sequences (a ZWJ between pictographs, VS16) are fine.
- At least one visible letter, number or symbol; at most 4 combining marks on a letter.
- No Latin mixed with Cyrillic or Greek letters (look-alikes).
- Reserved: a name posing as staff, the game or a bot, anywhere in the name
  and in any case, spacing or leetspeak (`social/moderation.ts` RESERVED_EN /
  RESERVED_KO): the whole words official, staff, mod team, support team and GM (so "GM Kim"
  but not "Gmail"); admin and moderator also inside a word (not in
  "badminton"); "Bot Lv" / "Bot Level" and the Korean bot label "봇 Lv" /
  "봇 레벨"; 관리자, 운영자, 운영팀, 운영진; and "BingoFi".
- No blocked words.

The back office rename (`POST /admin/players/:id/rename`) applies the same rule
minus the reserved names and blocked words. Club names are NFKC-folded first
(a full-width copy of a name is that name, so it's taken; Hangul only gets NFC,
so compatibility jamo like ㅋ stay intact) and refuse the same invisible,
look-alike and blocked characters and reserved names, plus a Cyrillic or Greek
name whose every letter has a Latin twin (`INVALID_CLUB_NAME`). Plaza
posts and club rosters use the name the account last took a seat under, when
the server knows it.

### Clubs

Clubs live in `social/clubStore.ts`. A club holds 30 players at most, and each player can be in one club.

- **Wins:** a newsworthy win counts for the winner's club. That means a BINGO against players or a VS Bot Lv5+, not a forfeit. Like match BP, a win over an opponent the pair already played 3 human matches with in the last 24h (`repeatPairLimit`), or over no established opponent (see "Wins over throwaway accounts"), doesn't count. At most 3 VS Bot wins per player and UTC day count.
- **Only current members count:** the score, the goal's progress and the roster sum the same people. A player who leaves takes their wins along; they come back if they rejoin the same week.
- **Weekly goal:** every member's wins count toward a shared target of 5 per member, between 10 and 100. The first win that meets it seals the week: it posts the one `club_goal` card of the week, `goal.reached` stays `true`, and `goal.target` stays the one it was met at, whoever joins or leaves later. A target that drops below the progress (a member left) is sealed by the next win.
- **Club Battle:** the weekly score is the sum of the top 10 members' wins. Weeks are ISO weeks in UTC.
- **Leaving:** when the owner leaves, the oldest remaining member takes over. When the last member leaves, the club closes. Joins, leaves and wins of one club are serialized, so the 30-member cap, the hand-over and the goal hold under simultaneous requests.
- **Club feed:** `events` are the club's own `club_joined` / `club_goal` cards, plus the current members' other cards since they joined. Cards about other clubs never show.
- **Cards:** founding or joining posts a `club_joined` card at most once per player every 10 minutes, and once per player and club a week, so a join/leave loop can't flood the feed.
- `clubId` is the club's uuid in any letter case.

| Event | Payload | Ack / data | Notes |
|---|---|---|---|
| `club:list` | `{}` | `{ clubs: ClubSummary[], mine?: string }` | This week's standings, best first (top 50). `mine` is the caller's club id. |
| `club:get` | `{ clubId }` | `{ club: ClubDetail, events: ActivityEvent[] }` | Goal, roster with this week's wins (`me` marks the caller) and the club feed. `NOT_FOUND` for an unknown club. |
| `club:create` | `{ name, tag, nickname }` | same as `club:get` | Requires one finished match (`PLAY_FIRST`). Can fail with `INVALID_CLUB_NAME`, `CLUB_NAME_TAKEN`, `CLUB_TAG_TAKEN` or `ALREADY_IN_CLUB`. Names are 3-24 letters (any script), digits, spaces, `_` or `-`. Tags are 2-4 characters, A-Z or 0-9, stored in upper case. |
| `club:join` | `{ clubId, nickname }` | same as `club:get` | Requires one finished match. Can fail with `ALREADY_IN_CLUB` (checked first), `CLUB_FULL` or `NOT_FOUND`. |
| `club:leave` | `{}` | `{}` | Fails with `NOT_IN_CLUB` when the caller has no club. |

## 2. HTTP JSON API

Every response uses one uniform JSON envelope:

```json
{ "ok": true, "data": ... }
{ "ok": false, "error": "diagnostic message", "code": "INVALID_NICKNAME" }
```

`code` follows exactly the same contract as the realtime ack's: `error` is
a mutable English diagnostic, `code` is the stable thing to branch on (see
[section 6, Error codes](#6-error-codes)). It is omitted entirely — not
sent as `null` — for the handful of failures with nothing a client would
branch on (unknown route, unregistered token id).

**Except** `GET /metadata/:id.json` (see below) — that endpoint replies with
raw ERC-1155 metadata, WITHOUT the envelope, because it is used directly as
`SkillCollection.uri()` by wallets/marketplaces that expect the standard
metadata format exactly as it is.

- CORS: `GET /metadata/:id.json` is public (`Access-Control-Allow-Origin: *`).
  Every other path reflects an allowlisted `Origin` (`ALLOWED_ORIGINS`, §3)
  with `Vary: Origin`, and answers any other `Origin` with `403`
  `ORIGIN_NOT_ALLOWED`; a request without an `Origin` (curl, server-to-server)
  is served normally. Preflight `OPTIONS` is handled for every path, and
  browsers may reuse the answer for 2 hours (`Access-Control-Max-Age: 7200`).
- A bad payload → `400`, including a request target that isn't a URL and a
  body the client stopped sending. An unknown path → `404`. `HEAD` answers
  like `GET` without a body. A plain request that also offers an `Upgrade`
  (`curl --http2`) gets a normal answer; only `/socket.io/` upgrades. The
  server never crashes over a bad request.

### `GET /health`

```bash
curl http://localhost:3001/health
```

```json
{ "ok": true, "data": { "status": "ok" } }
```

### Daily Challenge rules (anti-cheat)

- **The server's UTC day is the only day.** No daily route takes a date; a
  `?date=` query or a body `date` is ignored.
- **The call sequence never leaves the server.** It is a Fisher–Yates shuffle
  driven by HMAC-SHA256(`DAILY_SALT`, `"<date>:<counter>"`)
  (`api/dailySequence.ts`); no response carries it or any per-call data.
  `DAILY_SALT` is required in production (the server refuses to boot
  without it).
- **Writes are authenticated, one play per account per day.** See
  `POST /daily/play`.

### `GET /daily/today`

Today's challenge number and date — never the call sequence.

```bash
curl "http://localhost:3001/daily/today"
```

```json
{ "ok": true, "data": { "number": 1, "date": "2026-08-01" } }
```

### `POST /daily/play`

Headers: `Authorization: Bearer <token>` — the identity token from the
`identity:hello` / `wallet:login` ack (see "Identity (stable account)"). It
is resolved read-only: HTTP never creates an account, so a fresh guest gets
its token from `identity:hello` first. Missing or unknown token → **401
`UNAUTHORIZED`**. An `accountId` in the body is ignored.

Body:

```json
{ "nickname": "Alice", "board": [1,2,3,...25 unique numbers 1-25...] }
```

The board is simulated against today's call sequence, stopping as soon as 5
lines are complete, and recorded on today's leaderboard. **The first play of
the day is final**: a repeat from the same account is not scored again — it
gets the stored first result back with `alreadyPlayed: true` (its new
nickname and board are ignored).

The response carries only what the result and share cards need.
`markedAtBingo` marks the cells of the lines complete at BINGO, not every
called number: with the board, the other called cells would tell a throwaway
account which numbers come late that day. The share card itself (headline +
5x5 emoji grid) is rendered client-side from the active locale
(`apps/web/src/lib/dailyShare.ts`).

```bash
curl -X POST http://localhost:3001/daily/play \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"nickname":"Alice","board":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25]}'
```

```json
{
  "ok": true,
  "data": {
    "number": 1,
    "score": 800,
    "callsToBingo": 18,
    "markedAtBingo": [true,false,...25 bools...],
    "alreadyPlayed": false
  }
}
```

Nicknames are 1–24 characters after trimming, with no control or invisible
bidi/zero-width characters (`INVALID_NICKNAME`).

The day's first play pays `floor(score / 100)` Bingo Points, at most 10 (see
"Bingo Points" below); a repeat pays nothing. It also names an account that
has no name yet (the first name sticks, as with a match), and posts a
Clubhouse `daily_played` card only once the account has finished a match
(the Plaza's `PLAY_FIRST` gate) - playing itself needs no match. A banned account gets **403
`BANNED`** and nothing is recorded.

Guests (no linked wallet) play and get their result, but earn no BP and are
not listed on the leaderboard. One network (the last `X-Forwarded-For` hop:
an IPv4 address or an IPv6 /64; loopback exempt) gets 3 plays per UTC
day from accounts that aren't established (wallet-linked or not); the next
such account's first play answers **429 `DAILY_GUEST_LIMIT`**. A repeat play
(it only returns the stored result) and established accounts are never refused.

### `GET /daily/leaderboard`

Today's top 50 wallet-linked accounts, one row per account (two accounts may
share a nickname), sorted by `score` desc; on a tie the earlier submission
ranks first. Guest plays are left out (a guest who links a wallet appears with
the play it already made). `wallet` links the row to `/profile/:address`. With an
optional `Authorization: Bearer <token>`, the caller's own row carries
`"me": true` (nicknames are not unique); no token or a dead one is just an
anonymous read, never a 401. Not cached (`Cache-Control: no-store`). Banned
accounts are left out, and a back office rename shows on the account's entry.

```bash
curl "http://localhost:3001/daily/leaderboard"
```

```json
{ "ok": true, "data": [ { "nickname": "Alice", "score": 800, "callsToBingo": 18, "wallet": "0xabc…" } ] }
```

### `GET /daily/streak/:playerId`

That account's Daily Challenge streak — `{ playedToday, streak }` — derived
server-side from the days it actually played, so it survives a cleared
browser and follows the player across devices. `:playerId` is the
`accountId` from `identity:hello`, the same convention as
`/quests/progress/:playerId` and `/progression/:playerId`.

`streak` counts consecutive UTC days ending today, or ending yesterday when
today has not been played yet (a grace day — yesterday's play keeps a streak
alive; a full missed day resets it to 0). The rule lives in
`packages/engine/src/daily/streak.ts`. "Today" is always the server's day,
and every played day was recorded under the server's day too, so a streak
cannot be backdated.

An account that never played is **not** a 404 — it gets
`{ "playedToday": false, "streak": 0 }`.

```bash
curl "http://localhost:3001/daily/streak/<accountId>"
```

```json
{ "ok": true, "data": { "playedToday": true, "streak": 3 } }
```

### `GET /quests`

The catalog of active quests (`QuestDef[]`, see `packages/engine/src/quest/quest.ts`), in display order. The catalog lives in the `quests` table (migration 004) and is edited from the back office (`/admin/quests`); without a database it is the engine's `exampleQuests`. `title` (and the optional `description`) is a `LocalizedText` (`{ en, ko }`, `@thebingofi/i18n`) — the client picks the language with `pickText(title, locale)`, it is not a single string.

```bash
curl http://localhost:3001/quests
```

```json
{ "ok": true, "data": [ { "id": "daily_win_1_match", "title": { "en": "Win a match", "ko": "매치 1회 승리" }, "eventType": "match_won", "target": 1, "window": "daily", "reward": { "xp": 100, "seasonPoints": 20 } }, ... ] }
```

**Quest bot ladder** (docs/gameplay.mdx) — 5 extra seasonal quests
(`window: "season"`) in the catalog above:
`season_beat_bot_lv1`/`lv3`/`lv5`/`lv7`/`lv10` ("Beat Bot Lv1/3/5/7/10"),
each with `eventType: "match_won"` + `filter: { minBotLevel: N }`. A
`match_won` event coming from a VS Bot win (see "VS Bot" above) is filled in
by the server with `botLevel` = that bot's level BEFORE it is recorded as a
quest event — `minBotLevel` matches when `botLevel >= minBotLevel`, so
beating a high-level bot automatically completes every milestone below it at
the same time (beating Lv5 → Lv1 + Lv3 + Lv5 all complete together). A win
against a fellow human never carries a `botLevel`, so it never touches these
quests. The XP reward scales up per level; Lv10 additionally grants a
`cosmeticId` (a profile badge, "the highest level you have
beaten becomes a profile badge"). A quest's `cosmeticId` is granted for good
the moment it completes and listed in `GET /profile/:address`'s `cosmetics`.

Season quests key their period on the current season's id (the running
season, else the latest), so the ladder restarts with every new season.

### `GET /referral/me`

`Authorization: Bearer <identity token>`. The account's invite code (minted on first ask) and its counts: `ReferralView` `{ code, joined, qualified, referredBy }`. Share as `https://app.thebingofi.xyz/?ref=<code>`.

### `GET /faucet/me` and `POST /faucet/claim`

`Authorization: Bearer <identity token>`. The in-app test-ETH faucet sends GIWA Sepolia ETH from the server's faucet wallet (`FAUCET_PRIVATE_KEY`) to the account's own linked wallet, never to an address the caller names. `GET /faucet/me` returns `FaucetView` `{ status, amountWei, nextClaimAt }`; `status` is the first unmet requirement in this order: `disabled` (no faucet wallet), `linkWallet`, `playFirst` (no finished match), `cooldown` (the account or its wallet claimed within `FAUCET_COOLDOWN_HOURS`, default 24; `nextClaimAt` says when it ends), `empty` (faucet wallet low or `FAUCET_DAILY_LIMIT` claims, default 50, sent in the last 24h), `funded` (wallet already holds `FAUCET_MAX_BALANCE_ETH`, default 0.001), else `ready`. `POST /faucet/claim` sends `FAUCET_AMOUNT_ETH` (default 0.001) when ready and returns `FaucetClaimResponse` `{ txHash, amountWei, nextClaimAt }` as soon as the RPC accepts the transaction. Failures: `FAUCET_NOT_READY` (re-read `GET /faucet/me` for why), `FAUCET_UNAVAILABLE` (disabled, empty or the send failed), `CHAIN_UNAVAILABLE` (balance read failed), `BANNED`. Claims are serialized, so a double click sends once.

### Socket `referral:claim`

`{ code }` (1-16 characters after trimming) after `identity:hello`. Ack `{ result }`: `claimed`, `unknown_code`, `self` (own code, or a claim that would close a referral ring of any length), `already_referred`, or `too_old` (account older than 7 days, or it already finished a match: only a new account joins through a link). A banned account gets `BANNED`. Claims are serialized, so two accounts claiming each other's code at once can't both succeed. Every result is final. A referral qualifies the first time the referred account finishes a counted match while established (BIN-96) and isn't banned; that emits the `friend_referred` quest event for the referrer. When `wallet:login` leaves a guest behind, the guest's pending referral moves to the account signed in to if that account could still claim it, and is dropped otherwise.

### `GET /quests/progress/:playerId`

**Changed meaning (important for the FE)**: `:playerId` here NOW means
`accountId` — the `playerId` from the `identity:hello` ack (see "Identity
(stable account)" above), NOT the ephemeral `playerId` returned by
`room:create`/`room:join`/etc. The URL parameter name was deliberately left
unchanged (backward-compatible at the route level), but its value has to be
an `accountId` so the progress returned really is consistent across
matches — send the `accountId` from `identity:hello`, not the per-room
`playerId`.

That account's quest progress (`QuestProgress[]`) — the SAME store used by
the realtime layer (one source of truth, see `apps/server/src/api/questStore.ts`),
so progress gained through matches automatically shows up here. Only the
CURRENT period of each active quest comes back (the server's UTC day, its ISO
week, the current season), so there is at most one row per quest and
yesterday's daily never reads as done today. `count` stops at the quest's
`target`.

```bash
curl http://localhost:3001/quests/progress/<accountId>
```

```json
{ "ok": true, "data": [ { "questId": "daily_win_1_match", "playerId": "...", "periodKey": "2026-08-01", "count": 1, "completed": true } ] }
```

### `GET /progression/:playerId`

That account's lifetime progression (`ProgressionView`, `@thebingofi/protocol`):
XP, level, season points and W/L counters. `:playerId` is the `accountId`
from `identity:hello`, exactly the same convention as `/quests/progress/:playerId`
above.

Written by the SAME code path that records quest progress (see
`apps/server/src/api/progressionStore.ts`), so XP earned in a match shows up
here immediately: `match_played` grants 20 XP, `match_won` a further 60, and
every quest completed by an event adds that quest's `reward.xp` on top.
`seasonPoints` is the account's Bingo Points balance in the current season
(see "Bingo Points" below; the old `progression.season_points` column is no
longer written). Rewards are XP / season points / cosmetics only — never
money or tokens.

`level`/`xpIntoLevel`/`xpForNextLevel` are derived server-side from `xp`
(linear curve, 150 XP per level — see `packages/engine/src/progression/progression.ts`)
so every client renders the same curve rather than reimplementing it.

An account with nothing recorded yet is **not** a 404 — it gets the zeroed
level-1 view, since "no rows" and "a brand-new player" are the same thing.

```bash
curl http://localhost:3001/progression/<accountId>
```

```json
{ "ok": true, "data": { "xp": 80, "level": 1, "xpIntoLevel": 80, "xpForNextLevel": 150, "seasonPoints": 0, "wins": 1, "matchesPlayed": 1 } }
```

### Bingo Points (BP)

The season score: a ledger of awards, never money, never staked, pooled, won
from another player, or transferred. Rules and amounts are data in
`packages/engine/src/points/points.ts` (`POINTS_CONFIG`); the ledger, match
records and review flags live in `apps/server/src/points/`.

- **Eligibility.** Only an account with a linked wallet, and not banned,
  earns BP. Guests still get XP and levels.
- **Awards.** Match played +2; a win against humans +10; a win against a bot
  by level 1–10: 1, 1, 2, 2, 3, 3, 4, 4, 5, 5. A completed quest pays its
  `reward.seasonPoints` (once per quest period); quest BP finished as a guest
  are paid when the account links a wallet. The day's first daily
  challenge pays `floor(score / 100)`, at most 10 (the best possible score,
  1000, maps to 10).
- **Caps (UTC day).** 300 BP a day from all sources; at most 50 of them from
  bot matches. Admin adjustments don't count toward either cap. Quest BP
  count toward the 300 but are always paid in full, even past it: a quest pays
  once per period, and a capped-out quest could never pay again.
- **Anti-collusion.** No match BP for a match under 8 calls, for a forfeited
  seat, or — between humans — for a pair that already played 3 matches
  together in the last 24h. A win over no established opponent (see "Wins
  over throwaway accounts") earns the played BP only. Review flags are raised
  (one open flag per kind per account) for 30+ bot wins, 10+ forfeits, or a
  pair reaching 10 matches together, each within 24h, and `farmed_wins` when
  5+ human wins in a UTC day were over no established opponent and outnumber
  the day's counted human wins. Flags never ban.
- **Recording.** Every finished match (BINGO or forfeit) is recorded once, in
  one transaction: `match_results`, `match_participants` (human seats only),
  ledger rows (`source_id` `match:<matchId>:<kind>:<accountId>`, so a replay
  is a no-op), balances and flags. Awards go to the running season (no
  `ends_at`); none while it is frozen (`snapshot_at`) or none runs.
- **Bans.** A banned account still completes `identity:hello`, but
  `room:create`/`join`/`quick`/`createBot`/`resume`, `plaza:send`,
  `referral:claim` and `POST /daily/play` answer `BANNED`, and it drops off
  the Daily board. The ban lookup is cached for 30s, but the back office's
  ban and unban replace the cached answer at once.
- **Review flags after a review.** Once an admin resolves a pair's
  `repeat_opponent` flag, that pair raises no new one for 24h; another
  opponent is new evidence.

### `GET /points/me`

Headers: `Authorization: Bearer <token>` (as for `POST /daily/play`; 401
`UNAUTHORIZED` without one). The caller's `PointsSummaryResponse` for the
current season; `rank` (competition ranking among wallet-linked, unbanned
accounts) is present only while `balance > 0`. `Cache-Control: no-store`.

```json
{ "ok": true, "data": { "seasonId": "S1", "seasonName": "Season 1", "balance": 42, "rank": 7, "eligible": true, "earnedToday": 12, "dailyCap": 300 } }
```

### `GET /points/leaderboard`

The current season's top 50 positive balances of wallet-linked, unbanned
accounts (`PointsLeaderboardResponse`). `nickname` is the last one the
account played a match under (or the back office's rename, which then
sticks), or a shortened wallet before that.

```json
{ "ok": true, "data": { "seasonId": "S1", "seasonName": "Season 1", "entries": [ { "rank": 1, "nickname": "Alice", "wallet": "0xabc...", "balance": 120 } ] } }
```

### `GET /plaza/recent?limit=N`

The newest top-level plaza posts (no replies), for summary surfaces like the
web app's right rail. Returns a read-only projection of each message as
`PlazaRecentItem` (id, nickname, text, at, hasAttachment) — attachments are
summarized as a boolean, summary surfaces render text snippets only.

`limit` (optional, default 3) is the number of items returned, clamped 1–10.
The response array is ordered newest first — most recent posts appear at index 0.

```bash
curl "http://localhost:3001/plaza/recent?limit=5"
```

```json
{
  "ok": true,
  "data": [
    { "id": "uuid", "nickname": "Alice", "text": "Hello plaza", "at": 1700000000000, "hasAttachment": false },
    { "id": "uuid", "nickname": "Bob", "text": "Winning streak!", "at": 1699999999000, "hasAttachment": true }
  ]
}
```

### `GET /wallet/:address`

Whether ANY account is linked to that address — the probe a client uses to
decide whether to offer `wallet:login` (and prompt for a signature) at all.
Deliberately boolean-only: an accountId here would let anyone enumerate
accounts from public addresses. `:address` must be a 0x-prefixed 20-byte
hex address (any case; it is lowercased before the lookup) — anything else
is a `400 INVALID_PAYLOAD`. Never cached (`Cache-Control: no-store`): the
answer flips the moment a wallet is linked, and a stale `false` would deny
someone their own account.

```bash
curl "http://localhost:3001/wallet/0xabcdefabcdefabcdefabcdefabcdefabcdefabcd"
```

```json
{ "ok": true, "data": { "linked": true } }
```

### `GET /profile/:address`

Another player's public card, looked up by the wallet they linked (guests have
no public profile). Progression (`xp`, `level`, `wins`, `matchesPlayed`, ...
same fields as `/progression`), the season's Bingo Points and rank, the Daily
Challenge streak, the name they last played under, and the `cosmetics` their
quests granted (ids, oldest first). The accountId never
appears. `404 NOT_FOUND` when no player is linked to that address; `400
INVALID_PAYLOAD` for a malformed address. `Cache-Control: no-store`.

```json
{ "ok": true, "data": { "nickname": "kiel", "xp": 1240, "level": 9, "xpIntoLevel": 40, "xpForNextLevel": 150,
  "seasonPoints": 320, "seasonRank": 4, "wins": 21, "matchesPlayed": 30, "dailyStreak": 3,
  "cosmetics": ["badge_bot_lv10_slayer"] } }
```

### `GET /metadata/:id.json`

Standard ERC-1155 metadata for one skill/skin. A back office override
(`skill_meta`, `/admin/skills/:id/meta`) replaces the name, description, image
and featured number field by field and applies at once. Used directly as the
on-chain `SkillCollection.uri()` (docs/skill-system.mdx "premium identity"). `:id`
accepts TWO formats, both resolving to the same skillId:

- **Plain decimal**: `/metadata/7.json`
- **64-digit lowercase zero-padded hex**, as in the ERC-1155 `{id}`
  substitution:
  `/metadata/0000000000000000000000000000000000000000000000000000000000000007.json`

Data source: the shared SkillRegistry catalog cache (`chain/catalogCache.ts`,
the same one `loadout:set` and match start use); the registry address is
resolved the SAME way as for `loadout:set` (see §4 below — an env var or
the deployment committed in `@thebingofi/chain`). An unknown id is answered
`404` from a catalog snapshot younger than 10 s, so random ids cannot drive
RPC traffic; an unreachable chain RPC is `503` `CHAIN_UNAVAILABLE`.
The built metadata is also cached in memory per skillId, TTL 5 minutes
(`Cache-Control: public, max-age=300` is sent to the client/CDN too).

**The response is NOT the `{ok,data}` envelope** — raw metadata JSON
directly:

```bash
curl http://localhost:3001/metadata/1.json
```

Note: `animation_url` appears only when a video asset exists (there are none yet, so the server omits the field today), and the host below is illustrative — the real one follows `ASSET_BASE_URL` (§3).

```json
{
  "name": "Wild Daub",
  "description": "Marks one cell on your own board without that number being called.",
  "image": "https://api.thebingofi.xyz/assets/skills/wild-daub.png",
  "animation_url": "https://api.thebingofi.xyz/assets/skills/wild-daub.webm",
  "attributes": [
    { "trait_type": "Effect", "value": "WILD_DAUB" },
    { "trait_type": "Rarity", "value": 10 },
    { "trait_type": "Charges", "value": 1 },
    { "trait_type": "Cooldown", "value": 0 },
    { "trait_type": "Max Per Loadout", "value": 1 }
  ]
}
```

`name` is derived generically from `effectType` (`WILD_DAUB` →
`"Wild Daub"`, which works for future skills too without a lookup table);
`description` is one English sentence per effect (the 5 starter skills,
CLAUDE.md/docs/skill-system.mdx). `image`/`animation_url` ARE placeholders — URL
slots for the visual team to drop the real assets into later (docs/skill-system.mdx), without having to change the contract/server.

Errors (still the ordinary `{ok:false,error}` envelope, not raw):
- An invalid id (neither decimal nor 64-digit hex) → `400`.
- A skill that is not registered in the registry → `404`.
- The chain is not configured (see §3/§4 below) → `503`.

```bash
curl http://localhost:3001/metadata/999.json    # -> 404 { "ok": false, "error": "Skill 999 not found" }
```

---

## 3. Environment Variables

| Var | Used by | Default |
|---|---|---|
| `PORT` | `apps/server/src/index.ts` | `3001` |
| `RPC_URL` | chain reader (`apps/server/src/chain/config.ts`) | the public GIWA Sepolia RPC (`https://sepolia-rpc.giwa.io/`) |
| `REGISTRY_ADDRESS` | chain reader | zero address, falling back to the deployment committed in `@thebingofi/chain` (`packages/chain/deployments/91342.ts`, generated from `contracts/deployments/91342.json`) |
| `COLLECTION_ADDRESS` | chain reader | zero address, falling back to the deployment committed in `@thebingofi/chain` (`packages/chain/deployments/91342.ts`, generated from `contracts/deployments/91342.json`) |
| `MARKETPLACE_ADDRESS` | chain reader | zero address |
| `DATABASE_URL` | `apps/server/src/db/pool.ts` | empty → in-memory mode (see §5 "Persistence" below) |
| `ASSET_BASE_URL` | `GET /metadata/:id.json` (`apps/server/src/api/http.ts`) | `https://thebingofi.vercel.app/assets/skills` |
| `ALLOWED_ORIGINS` | Socket.IO handshake, HTTP CORS, SIWE domain (`apps/server/src/origins.ts`) | `http://localhost:3000` outside production; none when `NODE_ENV=production` (`deploy/compose.yml` sets `https://app.thebingofi.xyz,https://admin.thebingofi.xyz`) |

`REGISTRY_ADDRESS` and `COLLECTION_ADDRESS` are an all-or-nothing pair: the
env override is only used when BOTH are set. Setting just one of them =
both are ignored and resolution falls back to the deployment committed in
`@thebingofi/chain`.

The realtime + HTTP API server needs NO env var at all to run (guest play,
no wallet, `mode: "casual"` rooms, Plaza chat). The chain env vars only
become relevant once a `mode: "standard"` room OR `GET /metadata/:id.json`
is used (see section 4 & "Room mode & Loadout" above). Because the contracts
are ALREADY live on GIWA Sepolia (the deployment committed in
`@thebingofi/chain` — see CLAUDE.md),
`"standard"` mode and the metadata endpoint work even without a single env
var in any fresh checkout; env vars only need to be filled in to override
(e.g. targeting another chain / new addresses). `DATABASE_URL` is the same:
the server runs fully without it (in-memory mode, behaviour identical to
before this persistence task) — fill it in only when you want
progress/leaderboard/plaza to really survive across restarts, see §5.

---

## 4. Chain Reader (read-only, `apps/server/src/chain/`)

Verifies skill ownership at matchmaking time (CLAUDE.md: "verify skill
ownership at matchmaking via a read-only RPC/indexer") + reads the catalog
for NFT metadata. It is wired into `loadout:set`, match start and
`GET /metadata/:id.json` through dependency injection — neither the realtime
layer (`apps/server/src/realtime/`) nor the HTTP layer
(`apps/server/src/api/http.ts`) ever builds a viem client itself; each only
receives functions through
`createRealtimeServer(httpServer, { verifyLoadout, resolveLoadout })` /
`createHttpHandler({ resolveSkill })`, so they can be tested without a real
chain.

- `config.ts` — `giwaSepolia` (chain id `91342`), `loadChainConfig(env)`,
  `createChainClient(cfg)` (a viem `PublicClient` with `batch.multicall`:
  concurrent reads such as the catalog's N `getSkill` calls go out as one
  Multicall3 `eth_call`; 5 s timeout, 2 retries, so a down RPC fails fast).
- ABIs: imported from `@thebingofi/chain` (`abi/*.ts`, generated as-const
  modules produced by `contracts/export-artifacts.sh`) — `reader.ts` uses
  `skillRegistryAbi` (`getSkill`/`nextSkillId`) and
  `skillCollectionAbi` (`balanceOfBatch`). There is no hand-written ABI
  module in the server any more.
- `reader.ts` (raw reads + pure rules):
  - `getCatalog(client, registryAddress)` → every registered `SkillDef`
    (effectType kept as the raw bytes32).
  - `getOwnedSkillIds(client, collectionAddress, owner, skillIds)` → the
    subset with `balance > 0`.
  - `verifyCatalogRules(catalogById, loadout)` / `verifyLoadoutPure(catalogById,
    ownedIds, loadout)` → `{ valid: true }` or `{ valid: false, code, reason }`
    (`code` = `LOADOUT_NOT_OWNED` | `LOADOUT_INVALID`): 2 skills at most, all
    registered and `active`, effectType in `IMPLEMENTED_EFFECT_TYPES` (the
    engine's five constants), `maxPerLoadout` counted per effectType, and
    (pure only) all owned. No network.
- `catalogCache.ts` — `createCatalogCache({ fetchCatalog, ttlMs?,
  unknownIdTtlMs?, now?, log? })` → `{ lookup(ids) }`, the ONE catalog cache
  per process: 60 s TTL, single-flight, failures never cached (the last good
  snapshot keeps being served; with none, `CHAIN_UNAVAILABLE`), a lookup
  that misses refreshes once the snapshot is older than 10 s. Snapshots hold
  the decoded effectType.
- `skillService.ts` — `createSkillService({ client, addresses, catalog?, log? })`
  → `{ verifyLoadout, resolveLoadout, getSkill }`, all over that cache:
  - `verifyLoadout(owner, skillIds)` — `loadout:set`. Empty → valid with no
    reads; catalog rules first, then a fresh `balanceOfBatch`; RPC failure →
    throws `CHAIN_UNAVAILABLE`.
  - `resolveLoadout(wallet, skillIds)` → `SkillInstance[]` — match start.
    Fresh `balanceOfBatch` (never cached) plus the catalog's `active` flag;
    keeps only skills still owned, active and implemented. Never throws:
    unreachable chain → `[]` (logged).
  - `getSkill(skillId)` — `GET /metadata/:id.json`.
- `defaultVerifier.ts` — the ONLY place in `apps/server/` that builds a real
  viem client (`realtime/`/`api/` never import it themselves):
  - `resolveChainAddresses(env?, deployment?)` → `{ registryAddress,
    collectionAddress } | undefined`. The second parameter is typed
    `Deployment | null` (default `DEFAULT_DEPLOYMENT`, i.e. the deployment
    committed in `@thebingofi/chain`); tests pass `null` to simulate
    "no deployment". Resolution order: (1) `REGISTRY_ADDRESS` +
    `COLLECTION_ADDRESS` from the env when BOTH are present, then (2) fall
    back to `deployment` when there is one, then (3) `undefined` when there
    is neither.
  - `createDefaultSkillService(env?, deployment?)` — the production
    `SkillService` that `apps/server/src/index.ts` wires into
    `createRealtimeServer` (`verifyLoadout`, `resolveLoadout`) and
    `createHttpHandler` (`resolveSkill`). `undefined` → `room:create` with
    `mode: "standard"` is rejected with "Chain not configured" and the
    metadata endpoint replies `503`.
- `activity.ts` — the back office Metrics page's on-chain scan (§7
  "Metrics"), with its own batched viem client: `createActivityScanner(opts)`
  → `{ read() }` (never throws) over the user events of the committed
  deployment, and `createDefaultActivityScanner(env?, deployment?)`, which
  `admin/handler.ts` builds once per process. Gameplay never reads it.

The `client` in every `reader.ts`/`skillService.ts` function is a thin
interface (`ChainReadClient`, it only needs `readContract`) — a real viem
`PublicClient` (`createChainClient`) satisfies it, and so does a mock in a
unit test. The same goes for `realtime/server.ts`'s `LoadoutVerifier`
(`(owner, skillIds) => Promise<{ valid: true } | { valid: false, code, reason }>`)
and `LoadoutResolver` (`(wallet, skillIds) => Promise<SkillInstance[]>`),
so both can be fully mocked in tests without touching a chain at all (see
`realtime.test.ts`/`http.test.ts`).

Tests: `apps/server/src/chain/reader.test.ts`, `catalogCache.test.ts`,
`skillService.test.ts`, `activity.test.ts` (unit, plain `node --test`, fake clients) +
`apps/server/src/chain/defaultVerifier.test.ts` (unit, env/deployment
resolution without a real RPC) + `apps/server/src/chain/chain.integration.test.ts`
(optional, really spawns anvil + forge — run it with `pnpm test:chain`,
skipped unless `RUN_CHAIN_TESTS` is `1`).

---

## 5. Persistence (Postgres, optional)

Principle: identity first, persistence second (see "Identity (stable
account)" in §1) — without a stable `accountId`, writing progress/scores to
a database only moves the garbage from RAM to disk. This layer is purely
additive: the server runs 100% without Postgres at all (in-memory mode,
behaviour identical to before this task — every old test passes without
`DATABASE_URL`).

### What PERSISTS (when `DATABASE_URL` is set) vs what does NOT

| Data | Persisted? | Table/place |
|---|---|---|
| Account (identity, wallet link) | Yes | `players` |
| Quest progress | Yes | `quest_progress` |
| Daily Challenge scores | Yes | `daily_scores` |
| Plaza chat history | Yes | `plaza_messages` |
| Bingo Points, match records, review flags, activity days | Yes | `points_ledger`, `points_balances`, `match_results`, `match_participants`, `account_flags`, `activity_days` (migration 003) |
| Rooms & matches in progress | **NO** | in-memory only, see below |
| Plaza rate limit (per socket) | **NO** | in-memory only, deliberately (see `plaza/plaza.ts`) |
| Wallet challenge (`wallet:nonce`) | **NO** | in-memory, bound to its socket or account, it only lives ~5 minutes |

**Rooms/matches stay in memory, deliberately** (see the `// ponytail:`
comment in `apps/server/src/realtime/rooms.ts`): one match lasts minutes and
is tied to a live socket connection — there is no such thing as "resuming" a
Socket.IO room after a server restart, because every client has to
reconnect+re-auth from scratch anyway. The consequence: **restarting the
server while a match is running = that match is gone** (a plain disconnect
is different: the seat is kept for the 60 s reconnect grace, see `rooms.ts`'s
`exitRoom`). What does stay safe across a
restart: every player's `accountId`, their quest progress, their daily
leaderboard entries, and the Plaza history — only in-match state is lost.

### How it works: pick the backend automatically, no ORM

- `apps/server/src/db/pool.ts` — reads `DATABASE_URL` once when the module is
  imported; empty/absent → `pool` is `undefined` (in-memory mode). SSL: it
  is detected simply from the hostname — `localhost`/`127.0.0.1`/
  a dotless Compose service name (`postgres`) → no SSL; any other host
  (e.g. a managed Postgres public endpoint) → `ssl: { rejectUnauthorized:
  false }`.
- `apps/server/src/db/migrate.ts` — versioned `migrations/NNN_name.sql`,
  each applied once (tracked in `schema_migrations`, one transaction per
  file, advisory-locked) at boot (`index.ts`, when `pool` exists).
- Four stores (`identity/identity.ts`, `api/questStore.ts`,
  `api/dailyLeaderboard.ts`, `plaza/plaza.ts`) each have TWO async
  implementations behind one interface (`create*Store(pool?)`), picked
  automatically from whether `pool` exists — in-memory when it does not
  (behaviour exactly as before this task), Postgres when it does.
  The Plaza rate limit STAYS in memory in both modes (see the table above).
- Dependency: ONLY [`pg`](https://node-postgres.com/) (node-postgres) —
  with no ORM/query builder (Prisma/Drizzle/Knex).

### Table schema

```sql
players (id uuid PK, token_hash text UNIQUE NOT NULL, nickname text,
         wallet text UNIQUE, created_at, last_seen_at)
quest_progress (player_id uuid REFERENCES players(id), quest_id text,
                 period_key text, count int, completed bool,
                 PRIMARY KEY (player_id, quest_id, period_key))
daily_scores (date text, player_id uuid, nickname text, score int,
              calls_to_bingo int, board int[] NULL, submitted_at timestamptz,
              PRIMARY KEY (date, player_id))
plaza_messages (id uuid PK, player_id uuid NULL, nickname text, text text,
                 skill_id int NULL, reply_to uuid NULL, attachment jsonb NULL,
                 created_at timestamptz, index (created_at DESC))
```

The full detail + comments live in `apps/server/src/db/migrations/`.
Important notes per table:

- `quest_progress.player_id` **references** `players(id)` — progress is only
  ever recorded for an account that really exists (see "Identity" in §1:
  even an automatic anonymous identity still creates a real `players` row,
  its token is just never sent to the client — so this FK is always valid).
- `daily_scores` holds one row per (server day, account): the
  bearer-authenticated `POST /daily/play` inserts with `ON CONFLICT DO
  NOTHING`, so the first play is final. `board` lets a repeat get the stored
  result back (NULL on rows from before migration 002); `submitted_at` breaks
  leaderboard ties. `player_id` has no FK to `players` only because rows
  written before 002 may hold anonymous ids. `GET /daily/streak/:playerId`
  reads `SELECT DISTINCT date ... WHERE player_id = $1`.
- `plaza_messages.player_id` is nullable, with NO FK — the Plaza never
  forces an identity to be created just for chatting (full guest play,
  CLAUDE.md); `player_id` is only filled in when that socket HAPPENS to
  already have an `accountId` when sending (from `identity:hello` or from
  having joined a room earlier in the same session).
- `plaza_messages.reply_to` is nullable, with NO FK — the parent message id
  for the reply feature (see "Replies" in §1's "Plaza chat"). It was added
  through `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (now part of `migrations/001_baseline.sql`) (not as
  part of the original `CREATE TABLE`) so that it is idempotent AND safe to
  run against a database that already holds real data — it never
  drops/recreates any table, you just reboot the server and the migration
  runs automatically (see `migrate.ts`). No FK, because the parent's
  existence + the max depth 1 level rule are validated in application code
  (`plaza/plaza.ts`'s `addMessage`), not by a database constraint.
- `plaza_messages.attachment` (`jsonb`, nullable) — the structured
  attachment (see "Structured attachments" in §1's "Plaza chat"), with the
  same pattern as `reply_to`: added through `ALTER TABLE ... ADD COLUMN
  IF NOT EXISTS` (idempotent, safe for a production database that already
  holds data — it never drops/recreates). It is stored AS IS (the
  already-validated `PlazaAttachment` object; `pg` serializes/parses it
  to/from jsonb automatically, with no manual
  `JSON.stringify`/`JSON.parse`). OLD rows (from before this column
  existed) have `attachment` NULL — they still display correctly because
  `plaza/plaza.ts`'s `withNormalizedAttachment` synthesizes
  `{ kind: "skill", skillId }` from the legacy `skill_id` column on read.

### Postgres tests (opt-in)

Every old test (`pnpm test`, `node --test`) passes WITHOUT `DATABASE_URL` —
that is mandatory, not optional. The tests that really touch Postgres live
in `apps/server/src/db/db.test.ts`, are skipped by default, and only run
when `RUN_DB_TESTS=1` AND `DATABASE_URL` points at an empty/scratch database
(its tables are `TRUNCATE`d in every test — do not point it at a production
database):

```bash
RUN_DB_TESTS=1 DATABASE_URL=postgres://user@localhost:5432/thebingofi_test \
  pnpm test:db
```

---

## 6. Error codes

Every failing ack (`{ ok: false, ... }`) and every failing HTTP envelope
carries a stable `code` alongside its English `error`. `code` is the
contract; `error` is a diagnostic whose wording can change without notice.
The union lives in `packages/protocol/src/errors.ts` (`ErrorCode`) and is
shared verbatim by server and clients; the engine's own codes
(`EngineErrorCode`) are part of it, so an engine rule violation reaches the
wire with exactly the code the engine threw.

### Match / engine rules

| Code | Meaning |
| --- | --- |
| `INVALID_BOARD` | Board isn't 25 unique numbers 1-25 (draft, daily play, board attachment). |
| `INVALID_PLAYER_COUNT` | Match built with a player count outside 2-5. |
| `UNKNOWN_PLAYER` | That player id isn't in this room/match/account store. |
| `NOT_YOUR_TURN` | It's someone else's turn. |
| `INVALID_NUMBER` | Called number is outside 1-25. |
| `NUMBER_ALREADY_CALLED` | That number was already called this match. |
| `NUMBER_RESERVED` | That number is on an opponent's unplayed skill card (see `reservedNumbers`). Nullify reserves nothing, and your own card's number is never reserved from you. |
| `MATCH_FINISHED` | The match is over; no further actions accepted. |
| `MATCH_NOT_STARTED` | The room has no match in progress yet. |
| `SKILL_PENDING` | A Nullify window is still open; wait for it to resolve. |
| `SKILL_NOT_AVAILABLE` | Not in your loadout, or no charge left. |
| `SKILL_INVALID_TARGET` | The skill has nothing to do (e.g. its number is already marked), or Cell Swap's `cellIndex` is missing, out of range, or already holds the card's number. The charge is kept. |
| `NOT_AWAITING_RESPONSE` | `skill:respond` from someone not in the pending skill's `awaiting`. |
| `INTERNAL` | Unexpected server-side failure. `error` is always the generic "Internal server error"; the real one is server-side only. |

### Room lifecycle

| Code | Meaning |
| --- | --- |
| `ROOM_NOT_FOUND` | No room with that code (or it was deleted). |
| `ROOM_FULL` | The room is already at `maxPlayers`. |
| `ROOM_ALREADY_STARTED` | Can't join: the match is already in progress. |
| `ROOM_MODE_UNAVAILABLE` | Action needs a `"standard"` room (e.g. `loadout:set` in a casual room). |
| `NOT_IN_ROOM` | This socket never joined a room, or `room:resume` found no seat to take back. |
| `ALREADY_IN_ROOM` | The account still holds an unfinished seat; resume or leave it first. |
| `NOT_HOST` | Host-only action (`draft:start`) attempted by a non-host. |
| `NOT_ENOUGH_PLAYERS` | Draft needs at least 2 players. |
| `WRONG_PHASE` | Action isn't legal in the room's current phase. |
| `RESULT_PENDING` | `room:rematch` before the finished match was recorded and `match:ended` sent; retry shortly. |

### Payload / form validation

| Code | Meaning |
| --- | --- |
| `INVALID_NICKNAME` | Nickname missing, empty, not a string, or over 24 chars (daily play also rejects control/invisible characters). |
| `INVALID_ROOM_CODE` | Room code missing, not a string, or malformed. |
| `INVALID_BOT_LEVEL` | Bot level outside 1-10. |
| `INVALID_PAYLOAD` | Any other shape/type violation (`maxPlayers`, `size`, `mode`, `args.*`, `skillIds`, body size, malformed JSON, ...). |

### HTTP auth

| Code | Meaning |
| --- | --- |
| `UNAUTHORIZED` | HTTP call without a valid `Authorization: Bearer <identity token>` (`POST /daily/play`, `GET /points/me`). HTTP 401. |
| `BANNED` | The account is banned: room actions, `plaza:send` and `POST /daily/play` (HTTP 403). `identity:hello` still succeeds. |
| `DAILY_GUEST_LIMIT` | `POST /daily/play` from an account that is not established, whose network already used its 3 such plays today (HTTP 429). |

### Wallet link

| Code | Meaning |
| --- | --- |
| `WALLET_NOT_LINKED` | Action needs `wallet:link` first. |
| `WALLET_NONCE_MISSING` | The message's nonce is not an open challenge of this socket (never issued, issued to another socket, or already consumed) — call `wallet:nonce`. |
| `WALLET_NONCE_EXPIRED` | Challenge older than ~5 minutes — request a new one. |
| `WALLET_SIGNATURE_INVALID` | The message differs from the issued challenge (any field, or the other purpose), or the signature doesn't verify for its address (malformed signatures land here too). |
| `WALLET_ALREADY_LINKED` | That address already belongs to a different account ("one wallet = one account"). |
| `ACCOUNT_ALREADY_LINKED` | This account is already linked to a different wallet — links are permanent. |

### Wallet login (sessions)

| Code | Meaning |
| --- | --- |
| `WALLET_NO_ACCOUNT` | `wallet:login` for an address no account is linked to — nothing is created; link it instead. |
| `WALLET_LOGIN_IN_ROOM` | `wallet:login` while the socket is in a room — leave first, or quest/progression events would be misattributed. |

### Loadout

| Code | Meaning |
| --- | --- |
| `LOADOUT_NOT_OWNED` | The wallet doesn't own one of the requested skills. |
| `LOADOUT_INVALID` | On-chain verification rejected the loadout for another reason (unknown/inactive skill, unsupported effectType, `maxPerLoadout` exceeded). |

### Plaza chat

| Code | Meaning |
| --- | --- |
| `RATE_LIMITED` | Faster than 1 message per 2s from this socket. |
| `MESSAGE_EMPTY` | `text` is empty/whitespace-only. |
| `MESSAGE_TOO_LONG` | `text` is over 280 chars. |
| `INVALID_ATTACHMENT` | `skillId`/`attachment` failed shape validation for its `kind`. |
| `REPLY_TARGET_NOT_FOUND` | `replyTo` points at a message that doesn't exist. |
| `PLAY_FIRST` | Posting, reporting or stamping in the Clubhouse, or founding/joining a club, needs one finished match on the account (`plazaMinMatches`). |
| `INVALID_CLUB_NAME` | Club name or tag breaks the naming rules, contains a blocked word, or (a name) is reserved. |
| `NOT_IN_CLUB` | The caller has no club. |
| `ALREADY_IN_CLUB` | The caller is in a club; leave it first. |
| `CLUB_FULL` | The club already has 30 members. |
| `CLUB_NAME_TAKEN` | A club with that name (any case) exists. |
| `CLUB_TAG_TAKEN` | A club with that tag exists. |
| `REPLY_DEPTH_EXCEEDED` | Can't reply to a reply — max thread depth is 1. |
| `REPLY_TARGET_TOO_OLD` | `replyTo` points at a post older than the newest 300 messages (the history window). |

### Infrastructure

| Code | Meaning |
| --- | --- |
| `CHAIN_UNAVAILABLE` | The server has no chain configured, or the chain RPC is unreachable right now, so `"standard"` mode / `loadout:set` / skill metadata are unavailable. |
| `ORIGIN_NOT_ALLOWED` | The request's `Origin` is not in `ALLOWED_ORIGINS` (HTTP `403`), or `wallet:nonce` came from a socket without an allowlisted one. |

---

## 7. Back office (`/admin`)

The HTTP API behind `apps/admin` (`https://admin.thebingofi.xyz`). The
contract is `packages/protocol/src/admin.ts`; the code is
`apps/server/src/admin/`. Same envelope as §2, every `/admin` response is
`Cache-Control: no-store`, and CORS is §2's allowlist (the admin origin is
in the production default; preflight allows `GET, POST, DELETE` with
`Authorization`). A path that exists under other methods answers `405` with
`Allow`; `HEAD` reads like `GET`.

**Postgres is required.** Without `DATABASE_URL` every `/admin` route
answers `503` `{ code: "INTERNAL", error: "The back office needs Postgres" }`
and `GET /announcement` returns `{ announcement: null }`.

### Roles

| Role | Can |
| --- | --- |
| `viewer` | Every `GET`. |
| `admin` | + ban/unban, points adjust, rename, flag resolve, plaza delete/unhide, club rename/close, announcement set/clear, quest save, metrics exclusion add/remove. |
| `owner` | + add/remove admins, create/close seasons, BP settings. |

Owners are the wallets in `ADMIN_WALLETS` (comma-separated, any case) and are
always `owner`; they can't be removed from the back office. Owners add
`admin`s and `viewer`s, stored in the `admins` table. A role is read on every
request, so a change applies at once; removing an admin also ends their
sessions.

### Sign-in

1. `POST /admin/auth/nonce` `{ address }` → `{ message }`: an EIP-4361 message
   for the request's `Origin` (must be in `ALLOWED_ORIGINS`, else `403
   ORIGIN_NOT_ALLOWED`), GIWA Sepolia (`91342`), statement `Sign in to the
   TheBingoFi back office.`, a 5-minute expiry and a single-use nonce kept
   in server memory. Any address gets a message; access is decided at login.
   One client (the last `X-Forwarded-For` hop, else the socket address) may
   ask 20 times a minute (`429 RATE_LIMITED`). Challenges for wallets that
   hold a role are kept apart from everyone else's, so a flood for other
   addresses can't evict an admin's sign-in in progress.
2. Sign `message` verbatim (`personal_sign`).
3. `POST /admin/auth/login` `{ message, signature }` →
   `AdminSessionResponse { token, wallet, role, expiresAt }`. Every field
   must match the issued message and the signature must verify (EOA, or
   ERC-1271/6492 through the RPC). The nonce is spent by the first attempt.
   A 12-hour session: the token is 32 random bytes (base64url); only its
   sha256 is stored (`admin_sessions`). Logins are audited (`auth.login`).
4. Send `Authorization: Bearer <token>` on every other `/admin` route.
5. `POST /admin/auth/logout` (with the bearer) ends that session at once
   (audited `auth.logout`) → `null`.

| Failure | Status | Code |
| --- | --- | --- |
| Nonce unknown, already used, or a non-SIWE message | 401 | `WALLET_NONCE_MISSING` |
| Message older than 5 minutes | 401 | `WALLET_NONCE_EXPIRED` |
| Message altered, or the signature doesn't verify | 401 | `WALLET_SIGNATURE_INVALID` |
| Wallet is neither an owner nor in `admins` | 403 | `FORBIDDEN` |
| No, unknown or expired session (or the admin was removed) | 401 | `UNAUTHORIZED` |
| Role too low for the route | 403 | `FORBIDDEN` |

### Routes

Bodies are JSON. Path ids are validated (`uuid` for players/messages, a
positive integer for flags, `[A-Za-z0-9_-]{1,16}` for seasons, a 20-byte hex
address for admins) → `400 INVALID_PAYLOAD`; an unknown id → `404
NOT_FOUND`.

| Method & path | Role | Body / query | `data` |
| --- | --- | --- | --- |
| `GET /admin/me` | viewer | | `AdminMeResponse` |
| `GET /admin/overview` | viewer | | `AdminOverviewResponse` |
| `GET /admin/players` | viewer | `?q=&cursor=` | `AdminPlayerListResponse` |
| `GET /admin/players/:id` | viewer | | `AdminPlayerDetailResponse` |
| `POST /admin/players/:id/ban` | admin | `{ reason }` | `AdminPlayerRow` |
| `POST /admin/players/:id/unban` | admin | | `AdminPlayerRow` |
| `POST /admin/players/:id/points` | admin | `{ delta, reason }` | `AdminPlayerRow` |
| `POST /admin/players/:id/rename` | admin | `{ nickname }` pins the name; `{ nickname: null }` unpins it (audited as `player.unpin`) | `AdminPlayerRow`; the account's earlier Plaza posts and feed cards take a pinned name |
| `GET /admin/matches` | viewer | `?account=&cursor=` | `AdminMatchListResponse` |
| `GET /admin/flags` | viewer | `?status=&cursor=` | `AdminFlagListResponse` |
| `POST /admin/flags/:id` | admin | `{ status: "dismissed" \| "actioned" }` | `AdminFlagRow` |
| `GET /admin/plaza` | viewer | `?cursor=` | `AdminPlazaListResponse` |
| `DELETE /admin/plaza/:id` | admin | | `{ deleted }` (the message plus its replies and their reports); open Plaza screens get `plaza:hidden` for each |
| `POST /admin/plaza/:id/unhide` | admin | | `{ reportsCleared }`: a report-hidden message is shown again and its reports cleared |
| `GET /admin/clubs` | viewer | | `AdminClubListResponse` (newest first, at most 500) |
| `POST /admin/clubs/:id/rename` | admin | `{ name, tag }` (the game's club rules, `INVALID_CLUB_NAME`; taken → `409 CLUB_NAME_TAKEN` / `CLUB_TAG_TAKEN`) | `AdminClubRow`; the club's feed cards take the new name |
| `DELETE /admin/clubs/:id` | admin | | `{ members }`: closes the club, removes its members, wins and feed cards |
| `GET /admin/seasons` | viewer | | `AdminSeasonListResponse` |
| `POST /admin/seasons` | owner | `{ id, name }` | `AdminSeasonRow` |
| `POST /admin/seasons/:id/close` | owner | | `AdminSeasonRow` |
| `GET /admin/audit` | viewer | `?cursor=` | `AdminAuditListResponse` |
| `GET /admin/admins` | viewer | | `AdminAdminListResponse` |
| `POST /admin/admins` | owner | `{ wallet, role: "admin" \| "viewer" }` | `AdminAdminRow` |
| `DELETE /admin/admins/:wallet` | owner | | `null` |
| `POST /admin/announcement` | admin | `{ textEn, textKo }` | `AnnouncementView` |
| `DELETE /admin/announcement` | admin | | `null` |
| `GET /admin/quests` | viewer | | `AdminQuestListResponse` (every quest, live or not) |
| `POST /admin/quests` | admin | `AdminQuestSaveRequest` `{ quest, active, sort }` (create or replace by `quest.id`) | `AdminQuestRow` |
| `GET /admin/settings` | viewer | | `AdminSettingsResponse` (BP values in force, defaults, overridden keys) |
| `POST /admin/settings/points` | owner | full `PointsConfig` | `AdminSettingsResponse` |
| `GET /admin/referrals` | viewer | | `AdminReferralsResponse` (totals, top 50 referrers, latest 100) |
| `GET /admin/skills/meta` | viewer | | `AdminSkillMetaListResponse` |
| `POST /admin/skills/:id/meta` | admin | `AdminSkillMetaSaveRequest` (all null clears; otherwise a token id the on-chain catalog doesn't know is `404`) | `AdminSkillMetaRow` or `null` |
| `GET /admin/points` | viewer | | `AdminPointsOverviewResponse` (season issued, today by source, top 100) |
| `GET /admin/metrics` | viewer | `?days=1\|7\|30` (default 7; anything else `400`) | `AdminMetricsResponse` (see **Metrics** below) |
| `GET /admin/metrics/exclusions` | viewer | | `AdminExclusionListResponse` (newest first, each with the account it matches now) |
| `POST /admin/metrics/exclusions` | admin | `{ entries: [{ wallet?, accountId?, label }] }`, 1-500 entries, body up to 128 KiB; every key given is its own row, `label` 1-64 chars | `{ added, skipped }` (keys already listed are skipped) |
| `DELETE /admin/metrics/exclusions/:id` | admin | | `null` |

- **Lists** return 50 rows, newest first, and `nextCursor` (opaque; pass it
  back as `?cursor=`, `null` on the last page). A malformed cursor is `400`.
- **Search** (`q`, at most 64 chars): nickname substring (case-insensitive),
  wallet prefix (any case), or an exact account id. `%` and `_` are literal.
  A NUL character is `400`. Players appear under the first name they used in
  a room, a club or the Daily, even before their first finished match.
- **Overview**: `dau`/`wau`/`mau` are distinct accounts in `activity_days`
  over today / the last 7 / the last 30 UTC days; `*24h` count the last 24
  hours; `botMatches24h` are matches with a `bot_level`; `liveRooms` /
  `livePlayers` are the in-memory rooms in lobby/draft/playing and their
  connected human seats; `bpIssuedSeason` sums the running season's positive
  ledger deltas; `d1Retention` is the share of accounts created yesterday
  (UTC) active today, `d7Retention` the share of those created 7 days ago
  active today (`null` for an empty cohort). `seasonId` is `""` while no
  season runs.
- **Metrics** (the Monday report): the last `days` UTC days ending today,
  newest first, plus totals. Every number leaves out the accounts the
  exclusion list (`metrics_exclusions`, migration 015) matches now: by account
  id, or by the wallet linked to the account. `excluded` says how many.
  - `newPlayers`: accounts created that day (every new browser that reached
    the game server, guest or wallet); `newWalletLinked`: those of them with a
    wallet linked now.
  - `activePlayers`: accounts that finished a match (any mode, VS Bot
    included, forfeits too) or played the Daily that day. The window total is
    distinct accounts, not a sum. (Overview's DAU counts any connection,
    `activity_days`; this one counts play.)
  - `d1` / `d7`: of the accounts created that day, how many were active on day
    +1 / +7; `null` until that day has ended. `retention.d1` / `.d7` pool the
    latest `days` sign-up days whose return day has ended (`fromDay`..`toDay`),
    so a 7-day window still has a D7 figure.
  - `matchesVsBot` / `matchesHuman`: finished matches with / without a
    `bot_level`, counted when at least one participant is a counted account.
    Quick Match and private rooms are not told apart: `match_results` has no
    room kind.
  - `dailyPlays`: Daily Challenge plays (`daily_scores`) by counted accounts.
  - `activeClubs`: clubs with a current member who was active that day, on or
    after the day they joined; the window total is distinct clubs.
  - `plazaPosts` / `plazaReplies`: Clubhouse (Plaza) messages, report-hidden
    and guests' ones included; replies are also in `plazaPosts`.
  - `referralsJoined`: referral sign-ups (`referrals.created_at`);
    `referralsQualified`: referrals that counted that day (`qualified_at`).
    The referred account decides exclusion.
  - `overall`: all time, exclusions applied.
  - `onchain` (`AdminOnchainMetrics`, `null` without a committed
    deployment): user transactions with the live contracts on GIWA Sepolia
    (`chain/activity.ts` scans them, `admin/onchainMetrics.ts` counts them),
    per UTC day by block time, the same days as `rows`, plus `totals` (the
    window) and `overall` (since the deploy block). Counted events and the
    wallet each is attributed to:

    | Contract | Event | Wallet |
    | --- | --- | --- |
    | Marketplace | `Purchased` | `buyer` (called `buy`, paid `total`) |
    | Marketplace | `VoucherRedeemed` | `to` (the player; anyone may submit a voucher) |
    | SkillCollection | `TransferSingle` / `TransferBatch` from a holder (not a mint; a burn counts) | `operator` (called the transfer) |
    | SkillCollection | `ApprovalForAll` | `account` |
    | SkillFactory, SkillRegistry | none: every function needs a platform role | |

    `wallets` / `transactions` are distinct wallets / transaction hashes
    (distinct over the window in `totals`); `purchases` counts `Purchased`
    events; `volumeWei` sums `Purchased.total` (wei, decimal string): the
    price paid, so a refunded excess is not in it. Reverted transactions emit
    nothing and never count. Every number leaves out `defaultExcluded` (the
    deployer `DEPLOYER` and the deployment's treasury, listed in
    `chain/activity.ts`, plus each contract's `owner()` and the Marketplace's
    `treasury()`, read at every scan) and the exclusion list's wallets
    (wallet keys and the wallet linked to each excluded account id;
    `scan.listExcludedWallets` counts them).
    - Scan: `eth_getLogs` from `DEPLOY_BLOCK` (contracts v2, block
      37,886,006) to the chain's `safe` head, 10,000 blocks per call (the
      public RPC's cap), 6 calls per batched request; block times from each
      log's `blockTimestamp` (one `eth_getBlockByNumber` per block when a
      provider leaves it out). Events and block times stay in memory; a
      refresh scans only the new blocks, and a completed scan is served for
      2 minutes without touching the RPC.
    - Failure: the endpoint never fails or waits more than 8 s on the chain's
      account. `scan: null` + `error`: no scan has completed (RPC down, or
      the first scan still running, with its progress). `scan` + `error`:
      the latest refresh failed and the numbers are the last completed
      scan's. After a failure the RPC is left alone for 30 s.
    - Earlier test deployments (before contracts v2) are not counted.
  - Not recorded server-side, so not reported: visits through Daily
    challenge links (`?vs=` is read by the web app only).
- **Player detail**: `progression.seasonPoints` is the running season's
  balance; `ledger` is that season's last 50 rows; `matches` the last 20.
- **Text rules**: `reason` 1-200 chars; season `name` 1-48; announcement
  texts 1-280 each, both languages required; `nickname` follows the game's
  rule (1-24 chars, no control or invisible characters → `INVALID_NICKNAME`).
  Everything is trimmed; control and bidi/zero-width characters are refused.
- **Ban** keeps the first `banned_at` and replaces the reason. Enforcement
  lives in the gameplay paths, not here; ban and unban apply to the next
  request (the process's ban cache is cleared for the account).
- **Rename** pins the name: rooms, the Plaza, club rosters and the Daily
  board show it from then on, whatever name the client sends.
- **Plaza rows** add who really wrote each message (`accountId`,
  `accountNickname`, `accountWallet`; the post's `nickname` is free text),
  and `hidden` / `reports` for report-hidden messages, which stay listed.
- **Points adjust** (`delta` a non-zero integer, at most ±1,000,000):
  wallet-linked accounts only (`409 WALLET_NOT_LINKED`); the balance can't go
  below 0 or above 2,147,483,647 (`409 INVALID_PAYLOAD`); needs a running season (`409
  INVALID_PAYLOAD`). Writes a `points_ledger` row (`kind: admin_adjust`,
  `source_id: admin:<uuid>`, the reason) and the balance in one transaction.
- **Seasons**: `POST /admin/seasons` closes the running season
  (`ends_at = snapshot_at = now`) and opens the new one in one transaction;
  a taken id is `409 INVALID_PAYLOAD`. Closing a season that already ended
  is `409`; closing the running one leaves no season running until the next
  create.
- **Admins**: adding an existing admin changes their role; adding an
  `ADMIN_WALLETS` owner is `409`, removing one `403 FORBIDDEN`. Env owners are
  listed with `fromEnv: true` (their `createdAt` is the server start).
- **Announcement**: setting one deactivates the previous; at most one is
  active.

### Audit log

Every write, sign-ins included, adds exactly one `admin_audit` row in the
same transaction: `auth.login`, `auth.logout`, `player.ban`, `player.unban`,
`player.points`, `player.rename`, `flag.resolve`, `plaza.delete`,
`plaza.unhide`, `club.rename`, `club.delete`,
`season.create`, `season.close`, `admin.add`, `admin.remove`,
`announcement.set`, `announcement.clear`, `quests.save`, `settings.points`,
`skills.meta`, `exclusion.add`, `exclusion.remove`.
`target` is the player id, flag id, message id, club id, season id, wallet,
announcement id, quest id, exclusion id (an `exclusion.add` of one key names
the key, an import none) or `points`; `detail` holds the
inputs and what changed (e.g. `{ from, to }` for a rename, `sourceId` and
the new balance for a points adjust). A refused write leaves no row.

### `GET /announcement` (public)

The one active announcement for the game, or `null`. No auth;
`Cache-Control: public, max-age=60`.

```json
{ "ok": true, "data": { "announcement": { "id": "3", "text": { "en": "...", "ko": "..." }, "createdAt": "2026-10-06T12:00:00.000Z" } } }
```

### Environment

| Var | Default |
| --- | --- |
| `ADMIN_WALLETS` | empty: nobody can sign in until an owner is listed. A malformed entry stops the boot. |
| `ALLOWED_ORIGINS` | must include the back office origin (`deploy/compose.yml` does). |
| `RPC_URL` | the public GIWA Sepolia RPC; also what the Metrics page's on-chain scan reads (the committed deployment's addresses). |

### Tests

`apps/server/src/admin/*.test.ts` run without a database (validation, sign-in
helpers, the role table, the 503 mount, the on-chain aggregation in
`onchainMetrics.test.ts`; the scanner itself is `chain/activity.test.ts`, over
a stubbed JSON-RPC transport). `admin.db.test.ts` and
`metrics.db.test.ts` are opt-in and run in their own `admin_test` /
`metrics_test` schemas:

```bash
RUN_DB_TESTS=1 DATABASE_URL=postgres://user:pass@localhost:5432/scratch \
  node --test --test-concurrency=1 src/admin/admin.db.test.ts src/admin/metrics.db.test.ts
```
