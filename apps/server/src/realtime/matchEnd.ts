import type { MatchEndReason, PlazaAttachment } from "@thebingofi/protocol";
import { callCount, countCompletedLinesForPlayer, playersWithBingo, type MatchState } from "@thebingofi/engine";
import { periodKeyFor } from "@thebingofi/engine/quest";
import { setBounded } from "../boundedMap.ts";
import { ESTABLISHED_BOT_LEVEL } from "../identity/established.ts";
import type { MatchRecord } from "../points/pointsStore.ts";
import type { ClubStore } from "../social/clubStore.ts";
import {
  activityByServer,
  establishedAtStart,
  matchCountsFor,
  newsworthyWinner,
  pointsByServer,
  postWinCard,
  today,
  winCounts,
} from "./progress.ts";
import type { Room } from "./rooms.ts";
import { roomChannel } from "./sockets.ts";
import type { RealtimeServer } from "./types.ts";

// -- match end ------------------------------------------------------------
//
// Every way a match can finish - a winning call (human or bot), a resolved
// skill, a forfeit - ends in finishMatch, which records the match (history,
// Bingo Points, review flags) exactly once and then announces match:ended.
//
// Only the transition that finished the match announces it, after its own
// processQuestEvents (the played/won tally) has been written. Each handler
// keeps the match state its own transition produced, read before any await:
// a slower handler for an earlier call wakes up to a match a later call has
// finished, and must neither announce it (match:ended would beat that
// call's tally, so a first-match Plaza post got PLAY_FIRST) nor derive quest
// events from it (they would be counted twice).

export const clubsByServer = new WeakMap<RealtimeServer, ClubStore>();
/** Per server: qualify a finisher's pending referral (needs the server's identity + referral stores). */
export const referralQualifiersByServer = new WeakMap<RealtimeServer, (accountId: string) => Promise<void>>();
/** Per server: count one qualifying match toward an account's established status (identity's addEstablishedMatch). */
export const establishedMatchCountersByServer = new WeakMap<RealtimeServer, (accountId: string) => Promise<void>>();

/**
 * What the points store records for a finished match; bot seats have no
 * account and are left out. `winCounted` false marks a win over no
 * established opponent (winCounts): history, but no match_won BP.
 */
function matchRecordFor(
  room: Room,
  reason: MatchEndReason | undefined,
  endedAt: Date,
  winCounted: boolean,
): MatchRecord | undefined {
  const match = room.match;
  if (!match || !room.matchId) return undefined;
  const participants: MatchRecord["participants"][number][] = [];
  for (const player of match.players) {
    const seat = room.players.find((p) => p.playerId === player.id);
    if (!seat?.accountId || participants.some((p) => p.accountId === seat.accountId)) continue;
    const won = match.winnerId === player.id;
    participants.push({
      accountId: seat.accountId,
      nickname: seat.nickname,
      won,
      forfeited: player.forfeited === true,
      ...(won && !winCounted ? { winCounted: false } : {}),
    });
  }
  return {
    matchId: room.matchId,
    roomCode: room.code,
    mode: room.mode,
    botLevel: room.bot?.level ?? null,
    calls: callCount(match),
    endReason: reason === "forfeit" ? "forfeit" : "bingo",
    startedAt: new Date(room.matchStartedAt ?? endedAt.getTime()),
    endedAt,
    participants,
  };
}

/** What a Plaza result/board card must match to count as a real share (the daily "Share a result" quest). */
interface LastMatch {
  readonly won: boolean;
  readonly calls: number;
  /** Their completed lines, as the match view's lineCount showed them. */
  readonly lines: number;
  readonly board: readonly number[];
}
// ponytail: process-wide map like lastWinCardAt; after a restart a share counts again once the account finishes a match.
const lastMatches = new Map<string, LastMatch>();

function rememberLastMatch(room: Room): void {
  const match = room.match!;
  const called = new Set(match.calledNumbers);
  for (const player of match.players) {
    const accountId = room.players.find((p) => p.playerId === player.id)?.accountId;
    if (!accountId) continue;
    const lines = countCompletedLinesForPlayer(
      player.board,
      called,
      new Set(player.ghostNumbers ?? []),
      player.daubedCells ?? [],
    );
    setBounded(lastMatches, accountId, {
      won: match.winnerId === player.id,
      calls: callCount(match),
      lines,
      board: player.board,
    });
  }
}

/** A shared result or board card that shows the sender's own last finished match, not a made-up one. */
export function sharesLastMatch(accountId: string, card: PlazaAttachment): boolean {
  const last = lastMatches.get(accountId);
  if (!last) return false;
  if (card.kind === "result") return card.won === last.won && card.calls === last.calls && card.lines === last.lines;
  if (card.kind === "board") {
    return card.numbers.length === last.board.length && card.numbers.every((n, i) => n === last.board[i]);
  }
  return false;
}

/**
 * Records a just-finished match once, then emits match:ended. `after` is the
 * state the caller's own transition produced (read before its awaits). A
 * no-op when that transition did not finish the match, or the match was
 * already announced. See "match end" above.
 *
 * Until it returns the room refuses Play Again (rooms.ts rematchRoom): a
 * rematch clears room.match, which every step below reads.
 */
export async function finishMatch(
  io: RealtimeServer,
  room: Room,
  after: MatchState,
  reason?: MatchEndReason,
): Promise<void> {
  if (after.status !== "finished" || room.match !== after || room.matchEnding) return;
  room.matchEnding = true;
  try {
    await recordMatchEnd(io, room, after, reason);
  } finally {
    room.matchEnded = true;
  }
}

async function recordMatchEnd(
  io: RealtimeServer,
  room: Room,
  match: MatchState,
  reason?: MatchEndReason,
): Promise<void> {
  rememberLastMatch(room);
  const winCounted = match.winnerId ? await winCounts(io, room, match.winnerId) : true;
  const record = matchRecordFor(room, reason, new Date(), winCounted);
  const points = pointsByServer.get(io);
  let repeatPair: readonly string[] = [];
  if (record && points) {
    try {
      ({ repeatPair } = await points.recordMatch(record));
    } catch (err) {
      // A store failure costs this match's record, never its match:ended.
      console.error(`[realtime] recording match ${record.matchId} failed:`, err);
    }
  }
  const qualify = referralQualifiersByServer.get(io);
  const countEstablishedMatch = establishedMatchCountersByServer.get(io);
  const counts = matchCountsFor(match);
  // Only a human room reads its opponents' standing (cached from match start, like winCounts).
  const established = counts && !room.bot ? await establishedAtStart(io, room) : new Set<string>();
  for (const { accountId, forfeited } of counts ? (record?.participants ?? []) : []) {
    if (forfeited) continue;
    // BIN-96: a counted match against an established human or Bot Lv5+ is a step toward established
    // (before the referral check, which asks for an established account).
    const qualifying = room.bot
      ? room.bot.level >= ESTABLISHED_BOT_LEVEL
      : [...established].some((id) => id !== accountId);
    if (qualifying && countEstablishedMatch) {
      await countEstablishedMatch(accountId).catch((err: unknown) =>
        console.error(`[realtime] established match for ${accountId} failed:`, err),
      );
    }
    await qualify?.(accountId).catch((err: unknown) =>
      console.error(`[realtime] referral qualify for ${accountId} failed:`, err),
    );
  }
  // Same-call BINGOs the turn order broke, so the result can say why they lost.
  const tiedWith = playersWithBingo(match).filter((id) => id !== match.winnerId);
  io.to(roomChannel(room.code)).emit("match:ended", {
    winnerId: match.winnerId ?? null,
    reason,
    ...(tiedWith.length > 0 ? { tiedWith } : {}),
  });
  const activity = activityByServer.get(io);
  const winner = await newsworthyWinner(io, room, reason);
  if (activity && winner) await postWinCard(activity, room, winner);
  const clubs = clubsByServer.get(io);
  // Like match BP, a win over an opponent the pair already played repeatPairLimit times today doesn't count.
  if (clubs && winner && !repeatPair.includes(winner.accountId)) {
    try {
      // VS Bot wins count for at most CLUB_BOT_WINS_PER_DAY per account and UTC day (social/clubStore.ts).
      const credited = await clubs.recordWin(
        winner.accountId,
        periodKeyFor("weekly", today()),
        room.bot ? today() : undefined,
      );
      if (credited?.reachedGoal && activity) {
        await activity.add({
          accountId: winner.accountId,
          nickname: winner.nickname,
          wallet: winner.wallet,
          data: { kind: "club_goal", club: credited.name, tag: credited.tag, target: credited.target },
        });
      }
    } catch (err) {
      console.error(`[realtime] club win for ${winner.accountId} failed:`, err);
    }
  }
}
