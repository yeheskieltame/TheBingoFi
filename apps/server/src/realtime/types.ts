/**
 * Shared realtime types: the server's options, the typed Socket.IO server and
 * socket, and the per-server context every handler group (handlers/*.ts) gets.
 */

import type { Server, Socket } from "socket.io";
import type { Address } from "viem";

import type { ClientToServerEvents, LoadoutFailureCode, ServerToClientEvents } from "@thebingofi/protocol";
import type { SkillInstance } from "@thebingofi/engine";
import type { ActivityStore } from "../social/activityStore.ts";
import type { ClubStore } from "../social/clubStore.ts";
import type { IdentityStore } from "../identity/identity.ts";
import type { SignatureVerifier, SiweChallenges } from "../identity/siwe.ts";
import type { PlazaStore } from "../plaza/plaza.ts";
import type { PointsStore } from "../points/pointsStore.ts";
import type { ReferralStore } from "../referral/referralStore.ts";
import type { RoomLifecycle } from "./lifecycle.ts";
import type { SubmitBoardOptions } from "./rooms.ts";

/**
 * A thin, injectable stand-in for chain/skillService.ts's `verifyLoadout` -
 * deliberately NOT importing viem's PublicClient or anything chain-specific
 * here so the realtime layer never hard-wires a real chain connection (unit
 * tests inject a mock; production wiring - reading env/deployments and
 * building a real viem client - lives in chain/defaultVerifier.ts and is
 * wired in from index.ts). Structurally compatible with chain/skillService.ts's
 * `verifyLoadout`, so the real one can be passed in as-is - which
 * is also why the failure branch carries the ack's `code` itself: the
 * verifier, not its caller, knows whether a loadout was rejected for
 * ownership or for another rule. An unreachable chain is a thrown
 * CHAIN_UNAVAILABLE, which safeHandler forwards as-is.
 */
export type LoadoutVerifier = (
  owner: string,
  skillIds: readonly number[],
) => Promise<
  { readonly valid: true } | { readonly valid: false; readonly code: LoadoutFailureCode; readonly reason: string }
>;

/**
 * Resolves a seat's loadout into fresh SkillInstance[] at match start (see
 * rooms.ts's submitBoard). The production one (chain/skillService.ts)
 * re-checks ownership against `wallet` and never throws: an unreachable
 * chain means the player starts without skills.
 */
export type LoadoutResolver = (wallet: Address | undefined, skillIds: readonly number[]) => Promise<SkillInstance[]>;

export interface RealtimeServerOptions {
  /**
   * Verifies a candidate loadout against on-chain ownership. When absent,
   * "standard" mode rooms (which require it) are rejected at room:create
   * with a clear CHAIN_UNAVAILABLE error - see index.ts for the
   * production default (chain/defaultVerifier.ts).
   */
  readonly verifyLoadout?: LoadoutVerifier;
  /**
   * See LoadoutResolver. Absent (or a player who never set a loadout) means
   * that player simply starts with no skills - see index.ts for the
   * production default.
   */
  readonly resolveLoadout?: LoadoutResolver;
  /**
   * How long a Nullify window (see skill:pending) stays open before every
   * still-`awaiting` opponent auto-passes - default DEFAULT_NULLIFY_TIMEOUT_MS
   * (15s). Override for tests that need to observe a timeout without
   * actually waiting 15 real seconds.
   */
  readonly nullifyTimeoutMs?: number;
  /**
   * How long the server waits after it becomes a VS Bot's turn before it
   * actually plays (docs/gameplay.mdx) - default DEFAULT_BOT_DELAY_MS (700ms).
   * Override to 0 for tests that need a bot match to run to completion
   * without waiting in real time.
   */
  readonly botDelayMs?: number;
  /** Turn clock; default DEFAULT_TURN_TIMEOUT_MS. */
  readonly turnTimeoutMs?: number;
  /** Draft clock; default DEFAULT_DRAFT_TIMEOUT_MS. */
  readonly draftTimeoutMs?: number;
  /** Reconnect grace; default DEFAULT_RECONNECT_GRACE_MS. */
  readonly reconnectGraceMs?: number;
  /** Who calls first and auto-arranged boards; default Math.random (tests pin it). */
  readonly rng?: () => number;
  /** Per-socket token bucket over every client event; `false` disables it (tests). */
  readonly rateLimit?: { readonly burst: number; readonly perSecond: number } | false;
  /** Per-network bucket over new guest accounts (loopback is never limited); `false` disables it. */
  readonly mintLimit?: { readonly burst: number; readonly refillMs: number } | false;
  /**
   * Stable player identity store (see ../identity/identity.ts) backing
   * `identity:hello` and every place a persisted, cross-match identity is
   * needed (room:create/join/quick/createBot, wallet:link, wallet:login -
   * see server/API.md's "Identity" section). Defaults to
   * `createIdentityStore()` (in-memory, or Postgres if `DATABASE_URL` is
   * set - see ../db/pool.ts) when absent - unlike `verifyLoadout`, this is
   * never "disabled", just picks its backend automatically. Overridable for
   * tests that need a specific store instance shared across assertions.
   */
  readonly identity?: IdentityStore;
  /**
   * Plaza store instance for plaza:send/plaza:history and the HTTP layer's
   * GET /plaza/recent. When absent (default), a fresh PlazaStore is created
   * for this server instance, keeping rate-limit state isolated (no cross-
   * instance bleeding). For production (index.ts), pass the same store
   * instance to both createRealtimeServer and createHttpHandler so the
   * realtime and HTTP layers share one backend and see the same messages.
   * Overridable for tests needing isolated or shared store configurations.
   */
  readonly plazaStore?: PlazaStore;
  /**
   * Verifies wallet:link/wallet:login signatures (EOA locally, ERC-1271/6492
   * via eth_call). Defaults to a GIWA Sepolia public client from
   * chain/config.ts; tests inject one that never touches an RPC.
   */
  readonly signatureVerifier?: SignatureVerifier;
  /** Browser origins allowed to connect (and to be a SIWE domain). Defaults to ALLOWED_ORIGINS - see ../origins.ts. */
  readonly allowedOrigins?: readonly string[];
  /**
   * Bingo Points ledger and match records (../points/pointsStore.ts). Defaults
   * to one backed by `identity`; production passes the instance the HTTP layer
   * also reads, so in-memory dev sees one ledger.
   */
  readonly pointsStore?: PointsStore;
  /** Referral codes and claims (referral/referralStore.ts); share one with the HTTP layer's GET /referral. */
  readonly referralStore?: ReferralStore;
  /** The Clubhouse activity feed (social/activityStore.ts); share one with the HTTP layer, which writes Daily cards. */
  readonly activityStore?: ActivityStore;
  /** Finished matches an account needs before it may post in the Plaza or found/join a club (spam/abuse gate). Default 1. */
  readonly plazaMinMatches?: number;
  /** Clubs and the weekly Club Battle (social/clubStore.ts). */
  readonly clubStore?: ClubStore;
  /**
   * Whether an account is established (../identity/established.ts): who a
   * human win must be over to count, and whose Plaza reports count toward
   * hiding a post, which friends count for invites and referrals. Default: read from `identity`; tests
   * that don't exercise the rule pass `async () => true`.
   */
  readonly isEstablished?: (accountId: string) => Promise<boolean>;
}

// -- wire types ---------------------------------------------------------
//
// ClientToServerEvents/ServerToClientEvents come from @thebingofi/protocol -
// the ONE typed contract shared with FE, which imports the same package.
// `new Server<ClientToServerEvents, ServerToClientEvents>(...)` in server.ts means
// any mismatch between what a handler actually sends/expects and what the
// protocol package declares is a compile error here, not a runtime surprise
// for FE.

export interface SocketData {
  roomCode?: string;
  playerId?: string;
  /** The wallet linked to `accountId` (lowercased), mirrored from the identity store - never trusted on its own. */
  walletAddress?: string;
  /**
   * Stable account id (../identity/identity.ts) - set on the FIRST
   * identity:hello call, REPLACED wholesale by a successful wallet:login,
   * OR set lazily by ensureAccountId the first time some other handler
   * needs one (room:create/join/quick/createBot, wallet:link)
   * for a socket that never called identity:hello explicitly ("a guest who
   * never calls identity:hello at all" - see server/API.md's "Identity"
   * section). Unlike roomCode/playerId, this is NOT cleared on
   * room:leave/disconnect from a room - it's tied to the socket's connection
   * lifetime, not room membership.
   */
  accountId?: string;
}

export type RealtimeServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type RealtimeSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

/** What every handler group needs from its server; createRealtimeServer builds one per server. */
export interface RealtimeContext {
  readonly io: RealtimeServer;
  readonly identity: IdentityStore;
  readonly plaza: PlazaStore;
  readonly points: PointsStore;
  readonly referrals: ReferralStore;
  readonly activity: ActivityStore;
  readonly clubs: ClubStore;
  readonly challenges: SiweChallenges;
  readonly allowedOrigins: readonly string[];
  readonly verifyLoadout: LoadoutVerifier | undefined;
  readonly startOpts: SubmitBoardOptions;
  readonly nullifyTimeoutMs: number;
  readonly botDelayMs: number;
  readonly plazaMinMatches: number;
  /** The name each account last took a seat under - see server.ts. */
  readonly seatNames: Map<string, string>;
  readonly lifecycle: RoomLifecycle;
  /** RealtimeServerOptions.isEstablished, or the default read from identity and progression. */
  readonly established: (accountId: string) => Promise<boolean>;
  /** A banned account keeps its session (hello still works) but can't take a seat or chat. */
  readonly assertNotBanned: (accountId: string) => Promise<void>;
  /** Claims a referral code for a new account: one that already finished a match wasn't brought in by the link. */
  readonly claimReferral: (accountId: string, code: string) => ReturnType<ReferralStore["claim"]>;
}
