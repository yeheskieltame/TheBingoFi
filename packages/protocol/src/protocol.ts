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

/** room:resume: `code` names the room this client was in, so a match that finished while it was away still shows its result. */
export interface RoomResumePayload {
  readonly code?: string;
}

/**
 * Quick Match (docs/gameplay.mdx): join (or, if none is open, create) a
 * public room of the same mode targeting `size` players - auto-starts the
 * draft the instant it fills, no host action needed. See server/API.md's "Quick
 * Match & Room Browser" section.
 */
export interface RoomQuickPayload {
  readonly nickname: string;
  /** Target room size, 2-5. */
  readonly size: number;
  /** "standard" queues with skills on (matched only with other standard rooms). Defaults to "casual". */
  readonly mode?: "casual" | "standard";
}

/**
 * VS Bot (docs/gameplay.mdx): creates a private 2-seat room (casual, or
 * standard with skills on) against a bot of the given difficulty and jumps straight to the draft phase - see
 * server/API.md's "VS Bot" section.
 */
export interface RoomCreateBotPayload {
  readonly nickname: string;
  /** Bot difficulty, 1 (near-random) to 10 (always locally-optimal) - see bot/bot.ts. */
  readonly level: number;
  /** "standard" turns skills on: a loadout for you, starter skills for the bot (Lv4+). Defaults to "casual". */
  readonly mode?: "casual" | "standard";
  readonly tutorial?: boolean;
}

export interface DraftSubmitPayload {
  readonly numbers: readonly number[];
}

export interface MatchCallPayload {
  readonly number: number;
}

/** Which wallet event a `wallet:nonce` challenge is for - it only verifies on that event. */
export type WalletPurpose = "link" | "login";

/** `address` is the wallet that will sign; the server bakes it into the EIP-4361 message. */
export interface WalletNoncePayload {
  readonly address: string;
  readonly purpose: WalletPurpose;
}

/**
 * The exact `message` a prior `wallet:nonce` returned plus its signature
 * (`personal_sign`, e.g. wagmi `signMessage({ message })`). See
 * server/API.md's "Wallet link" section.
 */
export interface WalletLinkPayload {
  readonly message: string;
  readonly signature: string;
}

/**
 * Same shape as WalletLinkPayload, opposite direction: `wallet:link`
 * ATTACHES a wallet to this socket's account, `wallet:login` RECOVERS the
 * account already linked to it. See server/API.md's "Wallet login (sessions)".
 */
export type WalletLoginPayload = WalletLinkPayload;

/**
 * `skillIds` = 0-2 unique positive integers, the skill token ids the player
 * wants to load out with. Only valid in a "standard" mode room, lobby/draft
 * phase, after `wallet:link`. Verified against on-chain ownership before
 * being stored - see server/API.md's "Room mode & Loadout" section.
 */
export interface LoadoutSetPayload {
  readonly skillIds: readonly number[];
}

/**
 * Uses one skill from the caller's own loadout - see server/API.md's "Skill
 * in-match" section. `effectType` must match one of the caller's loadout
 * entries with an available charge (WILD_DAUB/DOUBLE_CALL/GHOST_CALL/
 * CELL_SWAP - NULLIFY is reaction-only, see SkillRespondPayload). Every skill
 * acts on its card's own number; only CELL_SWAP takes `args` (`cellIndex`,
 * where that number moves to) - see engine/skills.ts's validateSkill for the
 * authoritative rules, re-validated server-side regardless of what the
 * client sends.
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

/** `message` is an EIP-4361 (SIWE) message, valid ~5 minutes and once - sign it verbatim. */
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

export interface ReferralClaimPayload {
  readonly code: string;
}

/** Every outcome is final for that code: the client stops retrying on any of them. */
export interface ReferralClaimAckData {
  readonly result: "claimed" | "unknown_code" | "self" | "already_referred" | "too_old";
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
  /** Re-attaches this account to the lobby/draft/playing seat it still holds (after a reconnect or reload), or to its seat in the finished room `code` names. NOT_IN_ROOM when there is none. */
  "room:resume": (payload: RoomResumePayload, ack: Ack<RoomJoinedAckData>) => void;
  /** Lists public, still-open, "lobby"-phase rooms (Room Browser, docs/gameplay.mdx). Never leaks a private room. */
  "room:list": (payload: EmptyAckData, ack: Ack<RoomListAckData>) => void;
  /** Quick Match: join a matching public room or create one, auto-starting the draft once it's full. */
  "room:quick": (payload: RoomQuickPayload, ack: Ack<RoomJoinedAckData>) => void;
  /** VS Bot: create a private room against a bot (casual, or standard with skills on) and jump straight to the draft phase. */
  "room:createBot": (payload: RoomCreateBotPayload, ack: Ack<RoomJoinedAckData>) => void;
  /** After a match in a code room: the same room returns to its lobby (same code, same seats). Any seated player may call it. */
  "room:rematch": (payload: EmptyAckData, ack: Ack<LobbyAckData>) => void;
  "draft:start": (payload: EmptyAckData, ack: Ack<LobbyAckData>) => void;
  "draft:submit": (payload: DraftSubmitPayload, ack: Ack<LobbyAckData>) => void;
  "match:call": (payload: MatchCallPayload, ack: Ack<MatchCallAckData>) => void;
  /** Issues a single-use SIWE challenge (~5min) for `address` and `purpose`, bound to this socket. Needs an allowlisted Origin. */
  "wallet:nonce": (payload: WalletNoncePayload, ack: Ack<WalletNonceAckData>) => void;
  /** Verifies a signed "link" challenge, then links its address to this socket's account. */
  "wallet:link": (payload: WalletLinkPayload, ack: Ack<WalletLinkAckData>) => void;
  /**
   * Verifies a signed "login" challenge and takes over the account already
   * linked to its address. Acks a ROTATED token (the old one dies, and other
   * sockets still bound to it are disconnected). Fails with
   * `WALLET_NO_ACCOUNT` when nothing is linked to that address, and with
   * `WALLET_LOGIN_IN_ROOM` while this socket is in a room. See
   * server/API.md's "Wallet login (sessions)".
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
  /** A new account that arrived through `?ref=CODE` claims it once; needs identity:hello first. */
  "referral:claim": (payload: ReferralClaimPayload, ack: Ack<ReferralClaimAckData>) => void;
  /** The Clubhouse activity feed, newest first, with the caller's own stamps marked. */
  "feed:history": (payload: FeedHistoryPayload, ack: Ack<FeedHistoryAckData>) => void;
  /** Toggles one stamp on a feed card; needs identity:hello first. */
  "feed:react": (payload: FeedReactPayload, ack: Ack<FeedReactAckData>) => void;
  /** Reports a Plaza message; enough distinct reports hide it for everyone (plaza:hidden). */
  "plaza:report": (payload: PlazaReportPayload, ack: Ack<PlazaReportAckData>) => void;
  /** This week's Club Battle standings, and the caller's club. */
  "club:list": (payload: EmptyAckData, ack: Ack<ClubListAckData>) => void;
  /** One club: goal, roster with this week's wins, and its members' feed cards. */
  "club:get": (payload: ClubGetPayload, ack: Ack<ClubGetAckData>) => void;
  /** Founds a club with the caller as owner; needs one finished match. */
  "club:create": (payload: ClubCreatePayload, ack: Ack<ClubGetAckData>) => void;
  /** Joins a club with room (30 at most); needs one finished match and no current club. */
  "club:join": (payload: ClubJoinPayload, ack: Ack<ClubGetAckData>) => void;
  /** Leaves the caller's club; the oldest member takes over an owner's club, and an empty club closes. */
  "club:leave": (payload: EmptyAckData, ack: Ack<EmptyAckData>) => void;
}

// -- server -> client events -------------------------------------------------

export interface MatchEndedPayload {
  readonly winnerId: string | null;
  /** Present when the match ended by forfeit rather than a BINGO - see MatchEndReason. */
  readonly reason?: MatchEndReason;
  /** Players who also completed BINGO on the winning call: ties go to whoever acted, then the next in turn order. Absent without a tie. */
  readonly tiedWith?: readonly string[];
}

/** Why this socket lost its seat or its session; the client shows it like a failed ack's code. */
export interface SessionNoticePayload {
  readonly code: ErrorCode;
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
  /** Sent just before this socket loses its seat (SEAT_MOVED, BANNED) or is disconnected (SIGNED_IN_ELSEWHERE). */
  "session:notice": (payload: SessionNoticePayload) => void;
  /** Broadcast to every socket with the Clubhouse open (it sent plaza:history or feed:history; not room-scoped, see CLUBHOUSE_CHANNEL in realtime/server.ts) whenever any Plaza message is sent. */
  "plaza:message": (message: PlazaMessage) => void;
  /** A Plaza message was hidden by reports - drop it from the feed. Broadcast to every socket with the Clubhouse open. */
  "plaza:hidden": (payload: PlazaReportPayload) => void;
  /** A new activity card. Broadcast to every socket with the Clubhouse open. */
  "feed:event": (event: ActivityEvent) => void;
  /** A card's stamp counts changed. Broadcast to every socket with the Clubhouse open. */
  "feed:reaction": (payload: FeedReactionPayload) => void;
}

// -- HTTP JSON API (server/API.md section 2) ---------------------------------
// Response shapes for the HTTP endpoints, derived directly from the internal
// server types (not hand-rewritten) so FE and server can't silently drift apart.

import type { ChallengeResult } from "@thebingofi/engine/daily";
import type { LeaderboardEntry } from "./leaderboard.ts";
import type {
  ActivityEvent,
  ClubCreatePayload,
  ClubGetAckData,
  ClubGetPayload,
  ClubJoinPayload,
  ClubListAckData,
  FeedHistoryAckData,
  FeedHistoryPayload,
  FeedReactAckData,
  FeedReactPayload,
  FeedReactionPayload,
  PlazaReportAckData,
  PlazaReportPayload,
} from "./social.ts";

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
