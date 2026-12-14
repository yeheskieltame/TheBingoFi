/**
 * The Daily challenge routes. Anti-cheat: the server's UTC date is the only
 * date, writes need the caller's identity token, and the call sequence
 * (./dailySequence.ts) never leaves this process.
 */

import { challengeNumber, playChallenge, streakFromDates } from "@thebingofi/engine/daily";
import { BOARD_SIZE, EngineError, type Board } from "@thebingofi/engine";
import type {
  DailyLeaderboardResponse,
  DailyPlayResponse,
  DailyStreakResponse,
  DailyTodayResponse,
  ErrorCode,
} from "@thebingofi/protocol";
import { IP_HEADER, clientNetwork } from "../clientIp.ts";
import { accountEstablished } from "../identity/established.ts";
import type { ActivityStore } from "../social/activityStore.ts";
import { validateNickname } from "../social/nickname.ts";
import type { DailyPlay, LeaderboardStore } from "./dailyLeaderboard.ts";
import { dailyCallSequence } from "./dailySequence.ts";
import {
  type DailyDeps,
  HttpError,
  ok,
  optionalAccount,
  readJsonBody,
  requireAccount,
  requirePlayerId,
  type RouteContext,
} from "./httpCommon.ts";
import { getProgression } from "./progressionStore.ts";

/** Daily plays per network (an IPv4 address or IPv6 /64) and UTC day by accounts that aren't established; established ones are never capped. */
export const DAILY_GUEST_PLAYS_PER_NETWORK = 3;

/**
 * BIN-68: a network's free guests are free Daily probes (callsToBingo shows
 * how good a board was). A play is held before it is recorded, so a burst of
 * parallel requests can't slip past the cap; a repeat play (it only reads
 * back the stored result) is never refused. Loopback is never capped.
 * // ponytail: per process and in memory; a restart resets the day's counts.
 */
export function createGuestPlayCap(limit: number, store: LeaderboardStore): DailyDeps["reserveGuestPlay"] {
  let day = "";
  const plays = new Map<string, number>();
  return async (req, accountId, date) => {
    const network = clientNetwork(req.headers[IP_HEADER], req.socket.remoteAddress);
    if (limit <= 0 || network === undefined) return undefined;
    if ((plays.get(network) ?? 0) >= limit && day === date) {
      if ((await store.getPlayedDates(accountId)).includes(date)) return undefined;
      throw new HttpError(429, "Too many guest Daily plays from this network today", "DAILY_GUEST_LIMIT");
    }
    if (day !== date) {
      day = date;
      plays.clear();
    }
    plays.set(network, (plays.get(network) ?? 0) + 1);
    return () => {
      if (day === date) plays.set(network, Math.max(0, (plays.get(network) ?? 0) - 1));
    };
  };
}

/** A repeat play's response: rebuilt from the stored first play, never from the new board. */
function storedResult(play: DailyPlay, date: string, sequence: readonly number[]) {
  if (play.board !== null) return playChallenge(play.board, date, sequence);
  // Pre-002 rows carry no board, so the grid can't be rebuilt.
  return {
    number: challengeNumber(date),
    score: play.score,
    callsToBingo: play.callsToBingo,
    markedAtBingo: new Array<boolean>(BOARD_SIZE).fill(false),
  };
}

function validateBoardNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) throw new HttpError(400, "board must be an array", "INVALID_BOARD");
  const numbers: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number") throw new HttpError(400, "board must contain only numbers", "INVALID_BOARD");
    numbers.push(entry);
  }
  return numbers;
}

/** Daily-streak lengths worth a feed card. */
const STREAK_MILESTONES = new Set([3, 7, 14, 30, 50, 100]);

/** The Daily score card, plus a streak card when today's play reached a milestone. */
async function postDailyCards(
  activity: ActivityStore,
  daily: DailyDeps,
  accountId: string,
  nickname: string,
  result: { readonly number: number; readonly score: number; readonly callsToBingo: number },
  date: string,
): Promise<void> {
  // Anyone may play, but only an account past the Plaza's PLAY_FIRST gate reaches the
  // shared feed: guests are free to mint, so a script could flood it otherwise.
  if ((await getProgression(accountId)).matchesPlayed < daily.feedMinMatches) return;
  const actor = { accountId, nickname };
  await activity.add({
    ...actor,
    data: { kind: "daily_played", number: result.number, score: result.score, callsToBingo: result.callsToBingo },
  });
  const { streak } = streakFromDates(await daily.store.getPlayedDates(accountId), date);
  if (STREAK_MILESTONES.has(streak)) await activity.add({ ...actor, data: { kind: "streak", days: streak } });
}

/** GET /daily/today, POST /daily/play, GET /daily/leaderboard and GET /daily/streak/:playerId. Returns false when the request is not one of these routes. */
export async function dailyRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, method, pathname, identityStore, daily, points, activity } = ctx;
  // Every daily route reads the server's own UTC day; a client `date` (query or body) is ignored.
  if (method === "GET" && pathname === "/daily/today") {
    const date = daily.today();
    ok(res, { number: challengeNumber(date), date } satisfies DailyTodayResponse);
    return true;
  }

  if (method === "POST" && pathname === "/daily/play") {
    const accountId = await requireAccount(req, identityStore);
    if (await identityStore.isBanned(accountId)) throw new HttpError(403, "This account is suspended", "BANNED");
    const body = await readJsonBody(req);
    if (typeof body !== "object" || body === null) {
      throw new HttpError(400, "Body must be a JSON object", "INVALID_PAYLOAD");
    }
    const record = body as Record<string, unknown>;

    // A back office rename pins the name the board and the feed card show.
    const nickname = await identityStore.nicknameFor(accountId, validateNickname(record.nickname));
    const board = validateBoardNumbers(record.board) as Board;
    const date = daily.today();
    const sequence = dailyCallSequence(daily.salt, date);

    let result;
    try {
      result = playChallenge(board, date, sequence);
    } catch (err) {
      // The code is the ENGINE's to choose, not ours to hardcode: it
      // throws INVALID_BOARD today, but a future validation split (say,
      // "board has duplicates" vs "board is the wrong size") must reach
      // the client unchanged. `code` is typed `string` on EngineError so
      // the server's wider union can reuse the class - narrowing back to
      // ErrorCode here mirrors realtime/sockets.ts's safeHandler.
      const code: ErrorCode = err instanceof EngineError ? (err.code as ErrorCode) : "INVALID_BOARD";
      throw new HttpError(400, err instanceof Error ? err.message : "Invalid board", code);
    }

    const wallet = (await identityStore.walletOf(accountId)) ?? undefined;
    // BIN-96: the cap is for accounts anyone can mint, and a linked wallet is free to mint too.
    const release = (await accountEstablished(identityStore, accountId))
      ? undefined
      : await daily.reserveGuestPlay(req, accountId, date);
    let submitted;
    try {
      submitted = await daily.store.submitScore(date, {
        accountId,
        nickname,
        score: result.score,
        callsToBingo: result.callsToBingo,
        board,
        ...(wallet ? { wallet } : {}),
      });
    } catch (err) {
      release?.();
      throw err;
    }
    const { inserted, play } = submitted;
    if (!inserted) release?.();
    // The first play of the day is final: a repeat gets that play's result back.
    const counted = inserted ? result : storedResult(play, date, sequence);
    if (inserted) {
      // The play already counts; a ledger hiccup must not turn it into an error.
      await points
        .awardDaily({ accountId, date, score: result.score, nickname, at: daily.now() })
        .catch((err: unknown) => console.error(`[http] daily BP for ${accountId} failed:`, err));
      if (activity) {
        await postDailyCards(activity, daily, accountId, nickname, result, date).catch((err: unknown) =>
          console.error(`[http] daily feed card for ${accountId} failed:`, err),
        );
      }
    }

    // Fields picked one by one so nothing order-revealing can ride along, and markedAtBingo
    // holds only the complete lines' cells (engine daily/challenge.ts).
    // ponytail: callsToBingo itself still leaks. N throwaway guests are N tries at today's
    // board and the real account replays the best one (sim: ~19 calls after 10-30 probes vs
    // ~21-22 for one honest play; the line cells add about one call more). Bounded since
    // BIN-68: only wallet-linked plays are ranked and earn BP, and a network gets
    // DAILY_GUEST_PLAYS_PER_NETWORK plays a day from accounts that aren't established (BIN-96). Next step if it is still farmed: hold
    // scores back until the UTC day ends.
    const response: DailyPlayResponse = {
      number: counted.number,
      score: counted.score,
      callsToBingo: counted.callsToBingo,
      markedAtBingo: counted.markedAtBingo,
      alreadyPlayed: !inserted,
    };
    ok(res, response);
    return true;
  }

  if (method === "GET" && pathname === "/daily/leaderboard") {
    // Nicknames aren't unique, so the viewer's own row is tagged here, from their token.
    const viewer = await optionalAccount(req, identityStore);
    const entries: DailyLeaderboardResponse = await daily.store.getLeaderboard(daily.today(), viewer);
    ok(res, entries, "no-store");
    return true;
  }

  if (method === "GET" && pathname.startsWith("/daily/streak/")) {
    // `:playerId` = the stable accountId, same convention as
    // /quests/progress/ and /progression/ below. An account that never
    // played is NOT a 404 - "no played dates" and "a brand-new player"
    // are the same thing, and both mean a zero streak.
    const playerId = requirePlayerId(pathname, "/daily/streak/");
    const dates = await daily.store.getPlayedDates(playerId);
    ok(res, streakFromDates(dates, daily.today()) satisfies DailyStreakResponse);
    return true;
  }

  return false;
}
