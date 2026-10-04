/**
 * Typed Socket.IO contract shared between apps/server and every client
 * (import from "@thebingofi/protocol"). This is the ONE place the wire
 * shape of every realtime event is declared - realtime/server.ts is
 * instantiated as
 * `new Server<ClientToServerEvents, ServerToClientEvents>(...)`, so any
 * drift between what the handlers actually send/expect and what's declared
 * here becomes a compile error there, not a runtime surprise for FE.
 *
 * Every client->server event uses the ack-callback pattern: the server
 * always calls back with a definite `{ ok: true, ...data } | { ok: false,
 * error }` instead of the client having to infer success from side effects
 * (see realtime/server.ts's safeHandler).
 *
 * View/payload shapes (LobbyView, MatchView, ...) live in ./views.ts - the
 * ONE place that decides what's safe to send to a client (no opponent
 * boards, no unrevealed daily-challenge call sequence) - and are never
 * redefined here, so there's a single source of truth.
 */

import type { SkillArgs } from "@thebingofi/engine";
// "./text" subpath, not the package root - see engine/src/quest/quest.ts's
// doc on the same import for why (root pulls in a "dom"-lib-only file that
// this package's node.json tsconfig can't typecheck).
import type { LocalizedText } from "@thebingofi/i18n/text";
import type { ErrorCode } from "./errors.ts";
import type { LobbyView, MatchView, RoomSummary } from "./views.ts";
import type { PlazaAttachment, PlazaMessage } from "./plaza.ts";
import type { MatchEndReason } from "./room.ts";

/**
 * Every client->server event acks with this shape: a definite
 * success-with-data or failure-with-reason, never silence.
 *
 * On failure, `error` is an English diagnostic (for logs/devs, NOT a stable
 * API - its wording can change at any time) and `code` is the stable,
 * machine-readable reason a client branches/localizes on (see ErrorCode).
 * `code` is optional only because it is additive: every failure the server
 * currently produces sets it - see realtime/server.ts's safeHandler, which
 * falls back to "INTERNAL" for anything unexpected.
 */
export type Ack<T> = (
  response: ({ readonly ok: true } & T) | { readonly ok: false; readonly error: string; readonly code?: ErrorCode },
) => void;

/** Ack success payload carrying no extra fields (e.g. room:leave). */
export type EmptyAckData = Record<never, never>;

// -- client -> server payloads ---------------------------------------------

/**
 * Identity handshake (see server/API.md's "Identity" section): `token`,
 * if the client has one saved from a previous `identity:hello`, proves it
 * still owns that account - omit it (or pass an unrecognized one) to start
 * a brand-new anonymous account. Safe to call at any point, any number of
 * times, before or after joining a room.
 */
export interface IdentityHelloPayload {
  readonly token?: string;
}

export interface RoomCreatePayload {
  readonly nickname: string;
  /**
   * "casual" (default) has no skill loadout. "standard" enables `loadout:set`
   * but requires the server to have a chain configured (see
   * realtime/server.ts's LoadoutVerifier) - creating a "standard" room
   * without one is rejected. Mirrors realtime/rooms.ts's `RoomMode`.
   */
  readonly mode?: "casual" | "standard";
  /** Room capacity, 2-5 (docs/gameplay.mdx's "Create Room: set the player target 2–5"). Defaults to 5. */
  readonly maxPlayers?: number;
  /** Whether this room is discoverable via room:list/room:quick. Defaults to false (private, code-only). */
  readonly isPublic?: boolean;
}

export interface RoomJoinPayload {
  readonly code: string;
  readonly nickname: string;
}

/**
 * Quick Match (docs/gameplay.mdx): join (or, if none is open, create) a
 * public casual room targeting `size` players - auto-starts the draft the
 * instant it fills, no host action needed. See server/API.md's "Quick
 * Match & Room Browser" section.
 */
export interface RoomQuickPayload {
  readonly nickname: string;
  /** Target room size, 2-5. */
  readonly size: number;
}

/**
 * VS Bot (docs/gameplay.mdx): creates a private, casual, 2-seat room against a
 * bot of the given difficulty and jumps straight to the draft phase - see
 * server/API.md's "VS Bot" section.
 */
export interface RoomCreateBotPayload {
  readonly nickname: string;
  /** Bot difficulty, 1 (near-random) to 10 (always locally-optimal) - see bot/bot.ts. */
  readonly level: number;
}

export interface DraftSubmitPayload {
  readonly numbers: readonly number[];
}

export interface MatchCallPayload {
  readonly number: number;
}

/**
 * `address` + `signature` from signing the `message` returned by a prior
 * `wallet:nonce` call (viem `account.signMessage({ message })` on the
 * client). See server/API.md's "Wallet link" section for the full flow.
 */
export interface WalletLinkPayload {
  readonly address: string;
  readonly signature: string;
}

/**
 * Same shape and same nonce flow as WalletLinkPayload (`wallet:nonce` ->
 * sign the returned `message` -> send it back), but the opposite direction:
 * `wallet:link` ATTACHES a wallet to the account this socket already has,
 * while `wallet:login` proves ownership of a wallet in order to RECOVER the
 * account already linked to it - on a new device, or after the local token
 * was lost. See server/API.md's "Wallet login (sessions)" section.
 */
export interface WalletLoginPayload {
  readonly address: string;
  readonly signature: string;
}

/**
 * `skillIds` = 0-2 unique positive integers, the skill token ids the player
 * wants to load out with. Only valid in a "standard" mode room, lobby/draft
 * phase, after `wallet:link`. Verified against on-chain ownership before
 * being stored - see server/API.md's "Loadout" section.
 *
 * NOTE: this only gets a verified loadout attached to the player's match
 * state. Actually *executing* skill effects in-match (Wild Daub, Double
 * Call, ...) is not implemented yet - that's the engine's skill system,
 * CLAUDE.md step 5, still to come.
 */
export interface LoadoutSetPayload {
  readonly skillIds: readonly number[];
}

/**
 * Uses one skill from the caller's own loadout - see server/API.md's "Skill
 * in-match" section. `effectType` must match one of the caller's loadout
 * entries with an available charge (WILD_DAUB/DOUBLE_CALL/GHOST_CALL/
 * CELL_SWAP - NULLIFY is reaction-only, see SkillRespondPayload). `args`
 * shape depends on effectType (WILD_DAUB needs `cellIndex`, CELL_SWAP needs
 * `a`/`b`, DOUBLE_CALL/GHOST_CALL need neither) - see engine/skills.ts's
 * validateSkillArgs for the authoritative rules, re-validated server-side
 * regardless of what the client sends.
 */
export interface SkillUsePayload {
  readonly effectType: string;
  readonly args?: SkillArgs;
}

/**
 * Answers an open Nullify window for a pending skill (see
 * SkillPendingPayload) - only valid from a player listed in that skill's
 * `awaiting`. `nullify: true` spends the responder's own NULLIFY charge and
 * cancels the pending skill outright; `false` just lets it through (once
 * everyone in `awaiting` has done so, the skill resolves).
 */
export interface SkillRespondPayload {
  readonly nullify: boolean;
}

/**
 * Sends a message to the global Plaza chat - docs/social-growth.mdx, not scoped
 * to any room (works for guests too, no room/wallet required). `skillId`
 * optionally attaches a skill the sender owns so FE can render it as a
 * card ("Show off your skills") - ownership itself is never checked here, only
 * shape (see plaza/plaza.ts's validateSkillId). `skillId` is a LEGACY
 * field, still fully accepted - `attachment` is the richer successor
 * (skill card / match result card / board snapshot, see PlazaAttachment),
 * strictly shape-validated per `kind` (see plaza/plaza.ts's
 * validateAttachment). `replyTo` optionally marks this message as a reply
 * to an existing message's id - max depth 1 (a reply itself cannot be
 * replied to) and the parent must currently exist in the store, or the ack
 * comes back `{ ok: false }` (see plaza/plaza.ts's addMessage). See
 * server/API.md's "Plaza chat" section for validation rules, rate limit,
 * and the reply rules.
 */
export interface PlazaSendPayload {
  readonly nickname: string;
  readonly text: string;
  readonly skillId?: number;
  readonly replyTo?: string;
  readonly attachment?: PlazaAttachment;
}

// -- client -> server ack data ----------------------------------------------

/**
 * `playerId` here is the STABLE accountId (../identity/identity.ts) - NOT
 * the ephemeral per-room seat id `room:create`/`room:join` return under the
 * same field name (realtime/rooms.ts's RoomPlayer.playerId). Save `token`
 * (e.g. localStorage) and pass it back on the next `identity:hello` to
 * resume the same account - see server/API.md's "Identity" section. The
 * server never rotates a token that's still valid: reusing it always
 * returns the same `playerId` and the same `token` back (`wallet:login` is
 * the one path that DOES rotate it - see WalletLoginAckData).
 */
export interface IdentityHelloAckData {
  readonly playerId: string;
  readonly token: string;
  /**
   * The wallet linked to this account (lowercase, see `wallet:link`), or
   * `null` for a guest account. Added in Phase 17 (wallet-bound sessions):
   * the client needs it to tell a guest session from a wallet-bound one
   * WITHOUT asking for a signature - a wallet-bound session may only be
   * presented while that wallet is actually connected, which is a
   * client-side concept the server can't see (see server/API.md's "Wallet
   * login (sessions)" section).
   */
  readonly wallet: string | null;
}

/**
 * Success ack for room:create/join/quick/createBot. `code` here is the ROOM
 * CODE, NOT an `ErrorCode` - the failure branch of the same `Ack` uses the
 * same field name for the error reason (see errors.ts). Branch on `ok`
 * first and let the union narrow; never read `code` before that.
 */
export interface RoomJoinedAckData {
  readonly code: string;
  readonly playerId: string;
  readonly view: LobbyView;
}

/** Ack for room:list - see server/API.md's "Quick Match & Room Browser" section. Never includes a private room. */
export interface RoomListAckData {
  readonly rooms: readonly RoomSummary[];
}

export interface LobbyAckData {
  readonly view: LobbyView;
}

export interface MatchCallAckData {
  readonly view: MatchView;
}

/** `message` is exactly what must be signed - see WalletLinkPayload. */
export interface WalletNonceAckData {
  readonly nonce: string;
  readonly message: string;
}

export interface WalletLinkAckData {
  /** The linked address, lowercased. */
  readonly address: string;
}

/**
 * Ack for `wallet:login` - the SAME credential pair `identity:hello`
 * returns, for the account linked to the signed address, except that
 * `token` here is always a FRESHLY ROTATED one: signing in with a wallet
 * replaces the account's stored token hash, so any token issued earlier is
 * dead (one live bearer token per account - see server/API.md's "Wallet
 * login (sessions)" section). The client must persist this `token` under
 * `wallet`, exactly like it persists the `identity:hello` one.
 */
export interface WalletLoginAckData {
  readonly playerId: string;
  readonly token: string;
  /** The address that was signed, lowercased - the same one now on the account. */
  readonly wallet: string;
}

/** Ack for plaza:send - the message as actually stored (server-assigned `id`/`at`). */
export interface PlazaSendAckData {
  readonly message: PlazaMessage;
}

/** Ack for plaza:history - the current buffer, oldest -> newest, at most PLAZA_HISTORY_LIMIT (300) messages, posts and replies interleaved. */
export interface PlazaHistoryAckData {
  readonly messages: readonly PlazaMessage[];
}

export interface ClientToServerEvents {
  /** Identity handshake - resume a saved account via `token`, or start a fresh anonymous one. See IdentityHelloPayload/IdentityHelloAckData and server/API.md's "Identity" section. */
  "identity:hello": (payload: IdentityHelloPayload, ack: Ack<IdentityHelloAckData>) => void;
  "room:create": (payload: RoomCreatePayload, ack: Ack<RoomJoinedAckData>) => void;
  "room:join": (payload: RoomJoinPayload, ack: Ack<RoomJoinedAckData>) => void;
  "room:leave": (payload: EmptyAckData, ack: Ack<EmptyAckData>) => void;
  /** Lists public, still-open, "lobby"-phase rooms (Room Browser, docs/gameplay.mdx). Never leaks a private room. */
  /** Re-attaches this account to the draft/playing seat it still holds (after a reconnect or reload). NOT_IN_ROOM when there is none. */
  "room:resume": (payload: EmptyAckData, ack: Ack<RoomJoinedAckData>) => void;
  "room:list": (payload: EmptyAckData, ack: Ack<RoomListAckData>) => void;
  /** Quick Match: join a matching public room or create one, auto-starting the draft once it's full. */
  "room:quick": (payload: RoomQuickPayload, ack: Ack<RoomJoinedAckData>) => void;
  /** VS Bot: create a private casual room against a bot and jump straight to the draft phase. */
  "room:createBot": (payload: RoomCreateBotPayload, ack: Ack<RoomJoinedAckData>) => void;
  "draft:start": (payload: EmptyAckData, ack: Ack<LobbyAckData>) => void;
  "draft:submit": (payload: DraftSubmitPayload, ack: Ack<LobbyAckData>) => void;
  "match:call": (payload: MatchCallPayload, ack: Ack<MatchCallAckData>) => void;
  /** Issues a fresh single-use nonce (~5min expiry) for this socket to sign for wallet:link. */
  "wallet:nonce": (payload: EmptyAckData, ack: Ack<WalletNonceAckData>) => void;
  /** Verifies the signature against the last-issued nonce for this socket, then links the address. */
  "wallet:link": (payload: WalletLinkPayload, ack: Ack<WalletLinkAckData>) => void;
  /**
   * Signs IN to the account already linked to `address` (same `wallet:nonce`
   * flow and same signature verification as `wallet:link`) and takes over
   * this socket's identity. Acks a ROTATED token, killing whatever token
   * that account had before. Fails with `WALLET_NO_ACCOUNT` when no account
   * is linked to that address (the client stays a guest, and may offer
   * `wallet:link` instead), and with `WALLET_LOGIN_IN_ROOM` when this socket
   * is in a room - switching accounts mid-room would misattribute quest and
   * progression events. See server/API.md's "Wallet login (sessions)".
   */
  "wallet:login": (payload: WalletLoginPayload, ack: Ack<WalletLoginAckData>) => void;
  /** Sets (or clears, with []) the caller's loadout - "standard" mode, lobby/draft phase, wallet-linked only. */
  "loadout:set": (payload: LoadoutSetPayload, ack: Ack<LobbyAckData>) => void;
  /** Uses a skill from the caller's own loadout - see server/API.md's "Skill in-match" section. */
  "skill:use": (payload: SkillUsePayload, ack: Ack<MatchCallAckData>) => void;
  /** Answers an open Nullify window for a pending skill - true to Nullify (cancel it), false to pass. */
  "skill:respond": (payload: SkillRespondPayload, ack: Ack<MatchCallAckData>) => void;
  /** Sends a message to the global Plaza chat - see PlazaSendPayload. Rate limited to 1 per 2s per socket. */
  "plaza:send": (payload: PlazaSendPayload, ack: Ack<PlazaSendAckData>) => void;
  /** Fetches the current Plaza history buffer (oldest -> newest, at most 300 messages, posts and replies interleaved). */
  "plaza:history": (payload: EmptyAckData, ack: Ack<PlazaHistoryAckData>) => void;
}

// -- server -> client events -------------------------------------------------

export interface MatchEndedPayload {
  readonly winnerId: string | null;
  /** Present when the match ended by forfeit rather than a BINGO - see MatchEndReason. */
  readonly reason?: MatchEndReason;
}

export interface QuestCompletedPayload {
  readonly questId: string;
  readonly title: LocalizedText;
}

/**
 * A skill use just opened a Nullify window - broadcast to the whole room
 * once, when the window opens (see server/API.md's "Skill in-match"
 * section). `awaiting` narrows over time as opponents respond, but that
 * narrowing itself is only observable via `match:state`'s
 * `MatchView.pendingSkill` (per-viewer broadcasts already cover it), not a
 * repeat of this event.
 */
export interface SkillPendingPayload {
  readonly playerId: string;
  readonly effectType: string;
  readonly awaiting: readonly string[];
}

/**
 * A pending skill has resolved - either Nullified by an opponent
 * (`nullified: true`, `nullifiedBy` set) or gone through, either because no
 * Nullify-capable opponent existed, CELL_SWAP (never opens a window), every
 * `awaiting` opponent passed, or the 15s window timed out (see
 * server/API.md's "Skill in-match" section).
 */
export interface SkillResolvedPayload {
  readonly playerId: string;
  readonly effectType: string;
  readonly nullified: boolean;
  readonly nullifiedBy?: string;
}

export interface ServerToClientEvents {
  "room:state": (view: LobbyView) => void;
  "match:state": (view: MatchView) => void;
  "match:ended": (payload: MatchEndedPayload) => void;
  "quest:completed": (payload: QuestCompletedPayload) => void;
  "skill:pending": (payload: SkillPendingPayload) => void;
  "skill:resolved": (payload: SkillResolvedPayload) => void;
  /** Broadcast to EVERY connected socket (not room-scoped, see io.emit in realtime/server.ts) whenever any Plaza message is sent. */
  "plaza:message": (message: PlazaMessage) => void;
}

// -- HTTP JSON API (server/API.md section 2) ---------------------------------
// Response shapes for the HTTP endpoints, derived directly from the internal
// server types (not hand-rewritten) so FE and server can't silently drift apart.

import type { ChallengeResult } from "@thebingofi/engine/daily";
import type { LeaderboardEntry } from "./leaderboard.ts";

// LeaderboardEntry is deliberately NOT re-exported here: index.ts already
// exports it from ./leaderboard.ts, and re-exporting the same name twice
// from the package entry is a lint error (import-x/export).
export type { ChallengeResult };
export type { QuestDef, QuestFilter, QuestProgress, QuestReward, QuestWindow } from "@thebingofi/engine/quest";

/**
 * Envelope for every HTTP response: { ok: true, data } | { ok: false, error, code? }.
 * `error`/`code` follow exactly the same contract as `Ack<T>`'s failure
 * branch above - `error` is a mutable English diagnostic, `code` is the
 * stable one to branch on.
 */
export type ApiEnvelope<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: string; readonly code?: ErrorCode };

/** GET /daily/today */
export interface DailyTodayResponse {
  readonly number: number;
  readonly date: string;
}

/**
 * POST /daily/play — only what the result and share cards need, never the call
 * order or per-call data (today's sequence stays secret). The first play of the
 * day is final: `alreadyPlayed` marks a repeat that got the stored result back.
 * The share card itself is rendered client-side from the active locale (see
 * apps/web/src/lib/dailyShare.ts).
 */
export interface DailyPlayResponse extends Pick<
  ChallengeResult,
  "number" | "score" | "callsToBingo" | "markedAtBingo"
> {
  readonly alreadyPlayed: boolean;
}

/** GET /daily/streak — server-side source of truth for account daily streaks (spec 2026-09-04 §1). */
export interface DailyStreakResponse {
  readonly playedToday: boolean;
  readonly streak: number;
}

/** GET /daily/leaderboard */
export type DailyLeaderboardResponse = readonly LeaderboardEntry[];

/**
 * GET /wallet/:address - whether ANY account is linked to that address.
 * Deliberately boolean-only: it lets a client decide whether to offer
 * `wallet:login` (and prompt for a signature) at all, without leaking the
 * accountId, nickname, or anything else about the account behind it.
 */
export interface WalletLinkedResponse {
  readonly linked: boolean;
}

/** One ERC-1155/OpenSea-style metadata attribute entry - see SkillMetadataResponse. */
export interface SkillMetadataAttribute {
  readonly trait_type: string;
  readonly value: string | number;
}

/**
 * GET /metadata/:id.json — standard ERC-1155 token metadata, returned
 * DIRECTLY (no `{ ok, data }` envelope, unlike every other HTTP endpoint
 * here) since this is what `SkillCollection.uri()` points wallets/
 * marketplaces at (docs/skill-system.mdx's "A premium identity per skill" metadata slots).
 * `image` points at the web app's /public/assets/skills (override the host
 * with ASSET_BASE_URL). `animation_url` is optional and currently omitted:
 * there are no video assets yet, and pointing wallets at a 404 is worse
 * than leaving the field out.
 */
export interface SkillMetadataResponse {
  readonly name: string;
  readonly description: string;
  readonly image: string;
  readonly animation_url?: string;
  readonly attributes: readonly SkillMetadataAttribute[];
}
