/**
 * Typed HTTP client for the TheBingoFi server JSON API (apps/server/API.md
 * section 2). Every endpoint here is HTTP-only (daily challenge, quests) -
 * the realtime room/match flow lives in socket.ts + hooks/useRoom.ts
 * instead.
 *
 * All response shapes are imported from "@thebingofi/protocol" -
 * the same contract module the server compiles against - so FE and server
 * cannot drift silently.
 *
 * On a failure the envelope carries two fields that are NOT interchangeable
 * (see @thebingofi/protocol's errors.ts): `code` is the stable machine
 * reason, which callers pass to i18n/errors.ts's `errorMessage` to get
 * player copy; `error` is an English developer diagnostic, only ever shown
 * as a last-resort fallback. Callers keep BOTH - see hooks/useQuests.ts and
 * hooks/useDailyChallenge.ts. `code` is absent exactly when the request
 * never reached the server (see `request`'s catch).
 */

import type {
  AnnouncementResponse,
  ApiEnvelope,
  DailyLeaderboardResponse,
  DailyPlayResponse,
  DailyStreakResponse,
  DailyTodayResponse,
  FaucetClaimResponse,
  FaucetView,
  LeaderboardEntry,
  PlazaRecentItem,
  PointsLeaderboardResponse,
  PointsSummaryResponse,
  ReferralView,
  ProgressionView,
  PublicProfileResponse,
  QuestDef,
  QuestProgress,
  WalletLinkedResponse,
} from "@thebingofi/protocol";

export type ApiResult<T> = ApiEnvelope<T>;
export type {
  DailyPlayResponse,
  DailyStreakResponse,
  DailyTodayResponse,
  LeaderboardEntry,
  PlazaRecentItem,
  ProgressionView,
  PublicProfileResponse,
  QuestDef,
  QuestProgress,
};

// Old aliases already used by components/hooks — kept exported so
// consumers only need to know one name per concept.
export type DailyToday = DailyTodayResponse;
export type DailyPlayResult = DailyPlayResponse;
export type DailyLeaderboardEntry = LeaderboardEntry;

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:3001";

async function request<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${SERVER_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
    const body = (await res.json()) as ApiResult<T>;
    return body;
  } catch (err) {
    // Never reached the server (DNS, offline, CORS, malformed JSON), so there
    // is no wire `code` to carry - the UI falls back to this message.
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

// The daily routes take no date: the server's own UTC day is the only one (server/API.md).

// -- GET /daily/today ---------------------------------------------------

export function getDailyToday(): Promise<ApiResult<DailyTodayResponse>> {
  return request<DailyTodayResponse>("/daily/today");
}

// -- POST /daily/play ----------------------------------------------------

export interface DailyPlayPayload {
  readonly nickname: string;
  readonly board: readonly number[];
}

/**
 * Submits the day's board as the account `token` belongs to (the identity token from
 * lib/identity.ts's `ensureIdentity`). The first play of the day is final; a repeat
 * gets that result back with `alreadyPlayed: true`. No token: 401 UNAUTHORIZED.
 */
export function postDailyPlay(
  payload: DailyPlayPayload,
  token: string | undefined,
): Promise<ApiResult<DailyPlayResponse>> {
  return request<DailyPlayResponse>("/daily/play", {
    method: "POST",
    headers: token === undefined ? undefined : { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

// -- GET /daily/leaderboard ----------------------------------------------

/** With the viewer's identity `token`, their own row comes back tagged `me` (nicknames aren't unique). */
export function getDailyLeaderboard(token?: string): Promise<ApiResult<DailyLeaderboardResponse>> {
  return request<DailyLeaderboardResponse>(
    "/daily/leaderboard",
    token === undefined ? undefined : { headers: { Authorization: `Bearer ${token}` } },
  );
}

// -- GET /daily/streak/:playerId -----------------------------------------

/**
 * This account's server-side daily streak (server/API.md's "GET
 * /daily/streak/:playerId" - Phase 13 §1). `playerId` here is the stable
 * accountId, same naming quirk as /quests/progress/:playerId and
 * /progression/:playerId below. An account that never played comes back as
 * a genuine `{ playedToday: false, streak: 0 }`, never a 404 - see
 * lib/dailyStreakSource.ts's `resolveStreak` for why that zero still beats
 * a local guess.
 */
export function getDailyStreak(playerId: string): Promise<ApiResult<DailyStreakResponse>> {
  return request<DailyStreakResponse>(`/daily/streak/${encodeURIComponent(playerId)}`);
}

// -- GET /quests -----------------------------------------------------

export function getQuests(): Promise<ApiResult<readonly QuestDef[]>> {
  return request<readonly QuestDef[]>("/quests");
}

// -- GET /quests/progress/:playerId -----------------------------------

export function getQuestProgress(playerId: string): Promise<ApiResult<readonly QuestProgress[]>> {
  return request<readonly QuestProgress[]>(`/quests/progress/${encodeURIComponent(playerId)}`);
}

// -- GET /progression/:playerId ---------------------------------------

/**
 * One account's XP / level / season points / W-L counters (server/API.md
 * section 2). Same `:playerId` naming quirk as /quests/progress: the segment
 * carries the stable accountId, not the ephemeral per-room seat id.
 */
export function getProgression(playerId: string): Promise<ApiResult<ProgressionView>> {
  return request<ProgressionView>(`/progression/${encodeURIComponent(playerId)}`);
}

// -- GET /wallet/:address ----------------------------------------------

/**
 * Whether ANY account is linked to `address` (server/API.md "GET
 * /wallet/:address") - deliberately boolean-only, so the client can decide
 * whether to offer/attempt `wallet:login` WITHOUT prompting for a signature
 * first (components/SessionProvider.tsx's sign-in flow), and without the
 * server leaking anything about the account behind the address.
 */
export function getWalletLinked(address: string): Promise<ApiResult<WalletLinkedResponse>> {
  return request<WalletLinkedResponse>(`/wallet/${encodeURIComponent(address)}`);
}

// -- GET /profile/:address --------------------------------------------

/** Another player's public stats, by the wallet they linked (server/API.md "GET /profile/:address"). NOT_FOUND = that wallet never played. */
export function getPublicProfile(address: string): Promise<ApiResult<PublicProfileResponse>> {
  return request<PublicProfileResponse>(`/profile/${encodeURIComponent(address)}`);
}

// -- GET /plaza/recent -------------------------------------------------

/**
 * The newest top-level Clubhouse posts, newest first (server/API.md "GET /plaza/recent") -
 * the read-only projection the shell's right rail peeks at, NOT the live feed
 * (that stays the `plaza:*` socket flow in hooks/usePlaza.ts). `limit` is
 * clamped 1-10 by the server, which also picks the default, so it is passed
 * through untouched rather than second-guessed here.
 */
export function getPlazaRecent(limit?: number): Promise<ApiResult<readonly PlazaRecentItem[]>> {
  const qs = limit === undefined ? "" : `?limit=${encodeURIComponent(String(limit))}`;
  return request<readonly PlazaRecentItem[]>(`/plaza/recent${qs}`);
}

// -- Bingo Points ----------------------------------------------------------

/** GET /points/me: the session's season balance, rank and daily progress. */
export function getPointsMe(token: string): Promise<ApiResult<PointsSummaryResponse>> {
  return request<PointsSummaryResponse>("/points/me", { headers: { Authorization: `Bearer ${token}` } });
}

/** GET /referral/me: the session's invite code and how many friends it brought. */
export function getReferralMe(token: string): Promise<ApiResult<ReferralView>> {
  return request<ReferralView>("/referral/me", { headers: { Authorization: `Bearer ${token}` } });
}

// -- test-ETH faucet --------------------------------------------------------

/** GET /faucet/me: whether the session's account can claim test ETH, and if not, why. */
export function getFaucetMe(token: string): Promise<ApiResult<FaucetView>> {
  return request<FaucetView>("/faucet/me", { headers: { Authorization: `Bearer ${token}` } });
}

/** POST /faucet/claim: sends the drip to the account's own linked wallet. */
export function postFaucetClaim(token: string): Promise<ApiResult<FaucetClaimResponse>> {
  return request<FaucetClaimResponse>("/faucet/claim", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}

/** GET /points/leaderboard: the running season's top balances. */
export function getPointsLeaderboard(): Promise<ApiResult<PointsLeaderboardResponse>> {
  return request<PointsLeaderboardResponse>("/points/leaderboard");
}

/** GET /announcement: the one active game announcement, if any. */
export function getAnnouncement(): Promise<ApiResult<AnnouncementResponse>> {
  return request<AnnouncementResponse>("/announcement");
}
