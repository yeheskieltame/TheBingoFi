import { streakFromDates } from "@thebingofi/engine/daily";
import { levelForXp } from "@thebingofi/engine/progression";
import type {
  FaucetView,
  PlazaRecentItem,
  PointsLeaderboardResponse,
  PointsSummaryResponse,
  ProgressionView,
  PublicProfileResponse,
  ReferralView,
  WalletLinkedResponse,
} from "@thebingofi/protocol";
import { getActiveQuests } from "../liveops/liveOps.ts";
import { listCosmetics } from "./cosmeticStore.ts";
import {
  HttpError,
  ok,
  requireAccount,
  requirePlayerId,
  requireWalletAddress,
  type RouteContext,
} from "./httpCommon.ts";
import { getProgression } from "./progressionStore.ts";
import { getProgress } from "./questStore.ts";

/** Per-player and public reads: quests, progression, profile, points, referral, faucet, Plaza preview and wallet probe. Returns false when the request is not one of these routes. */
export async function playerRoutes(ctx: RouteContext): Promise<boolean> {
  const {
    req,
    res,
    url,
    method,
    pathname,
    identityStore,
    daily,
    points,
    referrals,
    plazaStore,
    faucet,
    limitFaucetView,
  } = ctx;
  if (method === "GET" && pathname === "/quests") {
    ok(res, getActiveQuests());
    return true;
  }

  if (method === "GET" && pathname.startsWith("/quests/progress/")) {
    // `:playerId` here means the stable accountId from identity:hello
    // (see server/API.md's "Identity" section) - kept in the URL/param
    // name for backward compatibility, but it is NOT realtime/rooms.ts's
    // ephemeral per-room playerId. Only the current day / ISO week /
    // season's rows come back, so a client can match rows by questId alone.
    const playerId = requirePlayerId(pathname, "/quests/progress/");
    ok(res, await getProgress(playerId, daily.today(), await points.currentSeasonId()));
    return true;
  }

  if (method === "GET" && pathname.startsWith("/progression/")) {
    // `:playerId` = the stable accountId, same convention as
    // /quests/progress/ above. An account with nothing recorded yet is
    // NOT a 404 - it gets the zeroed level-1 view, since "no progression
    // rows" and "a brand-new player" are the same thing here.
    const playerId = requirePlayerId(pathname, "/progression/");
    const [state, seasonPoints] = await Promise.all([getProgression(playerId), points.seasonBalance(playerId)]);
    // Level fields are derived here, server-side, so every client renders
    // the same curve (see engine progression's levelForXp). Season points
    // are the account's Bingo Points balance in the current season.
    const view: ProgressionView = { ...state, ...levelForXp(state.xp), seasonPoints };
    ok(res, view);
    return true;
  }

  if (method === "GET" && pathname.startsWith("/profile/")) {
    const address = requireWalletAddress(pathname, "/profile/");
    const account = await identityStore.accountByWallet(address);
    if (!account) throw new HttpError(404, `No player is linked to ${address}`, "NOT_FOUND");
    const [state, summary, dates, cosmetics] = await Promise.all([
      getProgression(account.playerId),
      points.summary(account.playerId, daily.now()),
      daily.store.getPlayedDates(account.playerId),
      listCosmetics(account.playerId),
    ]);
    const view: PublicProfileResponse = {
      ...state,
      ...levelForXp(state.xp),
      seasonPoints: summary.balance,
      nickname: account.nickname,
      ...(summary.rank === undefined ? {} : { seasonRank: summary.rank }),
      dailyStreak: streakFromDates(dates, daily.today()).streak,
      cosmetics,
    };
    ok(res, view, "no-store");
    return true;
  }

  if (method === "GET" && pathname === "/points/me") {
    const accountId = await requireAccount(req, identityStore);
    ok(res, (await points.summary(accountId, daily.now())) satisfies PointsSummaryResponse, "no-store");
    return true;
  }

  if (method === "GET" && pathname === "/referral/me") {
    const accountId = await requireAccount(req, identityStore);
    ok(res, (await referrals.view(accountId)) satisfies ReferralView, "no-store");
    return true;
  }

  // The test-ETH drip goes only to the account's own linked wallet, never to an address the caller names.
  if (method === "GET" && pathname === "/faucet/me") {
    limitFaucetView(req); // each read asks the chain for two balances
    const accountId = await requireAccount(req, identityStore);
    const view: FaucetView = faucet
      ? await faucet.view(accountId, await identityStore.walletOf(accountId))
      : { status: "disabled", amountWei: "0", nextClaimAt: null };
    ok(res, view, "no-store");
    return true;
  }

  if (method === "POST" && pathname === "/faucet/claim") {
    const accountId = await requireAccount(req, identityStore);
    if (await identityStore.isBanned(accountId)) throw new HttpError(403, "This account is suspended", "BANNED");
    if (!faucet) throw new HttpError(503, "The faucet is not configured", "FAUCET_UNAVAILABLE");
    ok(res, await faucet.claim(accountId, await identityStore.walletOf(accountId)), "no-store");
    return true;
  }

  if (method === "GET" && pathname === "/points/leaderboard") {
    ok(res, (await points.leaderboard()) satisfies PointsLeaderboardResponse);
    return true;
  }

  if (method === "GET" && pathname === "/plaza/recent") {
    const rawLimit = url.searchParams.get("limit");
    const parsed = rawLimit === null ? NaN : Number.parseInt(rawLimit, 10);
    const limit = Number.isNaN(parsed) ? 3 : Math.min(10, Math.max(1, parsed));
    const history = await plazaStore.getHistory();
    const items: PlazaRecentItem[] = history
      .filter((message) => message.replyTo === undefined)
      .slice(-limit)
      .reverse()
      .map((message) => ({
        id: message.id,
        nickname: message.nickname,
        text: message.text,
        at: message.at,
        hasAttachment: message.attachment !== undefined,
      }));
    ok(res, items);
    return true;
  }

  if (method === "GET" && pathname.startsWith("/wallet/")) {
    // Whether ANY account is linked to this address, and nothing else -
    // it exists so a client can decide whether to offer `wallet:login`
    // WITHOUT prompting for a signature first (see server/API.md's
    // "Wallet login (sessions)"). Boolean-only on purpose: an accountId
    // here would let anyone enumerate accounts from public addresses.
    const address = requireWalletAddress(pathname, "/wallet/");
    const linked = await identityStore.isWalletLinked(address);
    // no-store: the answer flips the moment that wallet links or a fresh
    // account claims it, and a stale "false" would silently deny someone
    // their own account.
    ok(res, { linked } satisfies WalletLinkedResponse, "no-store");
    return true;
  }

  return false;
}
