import type { MatchEndReason } from "@thebingofi/protocol";
import { applyProgression, EMPTY_PROGRESSION } from "@thebingofi/engine/progression";
import { callCount, type MatchState } from "@thebingofi/engine";
import { matchCounts } from "@thebingofi/engine/points";
import { eventsFromCall, type GameEvent, periodKeyFor, type QuestDef } from "@thebingofi/engine/quest";
import { getProgress, recordEvent } from "../api/questStore.ts";
import { recordProgressionEvent } from "../api/progressionStore.ts";
import { grantCosmetic } from "../api/cosmeticStore.ts";
import { setBounded } from "../boundedMap.ts";
import { getActiveQuests, getPointsConfig } from "../liveops/liveOps.ts";
import type { PointsStore } from "../points/pointsStore.ts";
import type { ActivityInput, ActivityStore } from "../social/activityStore.ts";
import { createLevelCardGate, mergeOutcomes, type ProgressOutcome, progressCards } from "../social/progressCards.ts";
import type { Room, RoomPlayer } from "./rooms.ts";
import { accountChannel } from "./sockets.ts";
import type { RealtimeServer } from "./types.ts";

// -- quest progress -----------------------------------------------------
//
// Progress itself lives in ../api/questStore.ts, shared with the HTTP API's
// GET /quests/progress/:playerId - this is just the realtime-side glue that
// turns a match transition into events and broadcasts newly-completed
// quests. IMPORTANT: quest progress is recorded against the STABLE
// accountId (../identity/identity.ts), never rooms.ts's ephemeral per-room
// playerId - see accountIdFor below and server/API.md's "Identity" section
// for why (the old behavior reset progress every match).

export const pointsByServer = new WeakMap<RealtimeServer, PointsStore>();
export const activityByServer = new WeakMap<RealtimeServer, ActivityStore>();

/** Today's date (UTC) as YYYY-MM-DD - the period key questStore.ts's recordEvent needs. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The stable accountId for a room's ephemeral seat id, if that seat has one - absent for the synthetic VS Bot seat (see rooms.ts's createBotRoom), which never gets an accountId. */
export function accountIdFor(room: Room, ephemeralPlayerId: string): string | undefined {
  return room.players.find((p) => p.playerId === ephemeralPlayerId)?.accountId;
}

/** Folds one GameEvent (already carrying an accountId in `playerId` - see accountIdFor) into the shared quest store AND the progression store, then broadcasts quest:completed (to that account's socket(s) only) for anything it newly completes. */
async function emitQuestEvent(io: RealtimeServer, event: GameEvent, dateISO: string): Promise<ProgressOutcome> {
  const points = pointsByServer.get(io);
  // Season quests restart every season: key them on the current one, never the engine's "S1" default.
  const seasonId = await points?.currentSeasonId();
  const result = await recordEvent(event, dateISO, seasonId);
  // Progression folds in the SAME place, from the same event: direct
  // match_played/match_won xp plus the rewards of whatever quests this very
  // event just completed (see api/progressionStore.ts). Every caller has
  // already mapped the ephemeral seat id to a stable accountId and dropped
  // the synthetic VS Bot seat, so the bot can never accrue progression.
  const rewards = result.completed.map((quest) => quest.reward);
  const after = await recordProgressionEvent(event, rewards);
  for (const quest of result.completed) {
    if (quest.reward.cosmeticId) {
      await grantCosmetic(event.playerId, quest.reward.cosmeticId).catch((err: unknown) =>
        console.error(`[realtime] cosmetic for ${event.playerId} failed:`, err),
      );
    }
    if (points && quest.reward.seasonPoints > 0) {
      await awardQuestPoints(points, event.playerId, quest, dateISO, seasonId);
    }
    io.to(accountChannel(event.playerId)).emit("quest:completed", { questId: quest.id, title: quest.title });
  }
  // Before/after both come from the one atomic XP write, so two overlapping
  // calls never both see the same level jump.
  const xpBefore = after.xp - applyProgression(EMPTY_PROGRESSION, event, rewards).xp;
  return { completed: result.completed, xpBefore, xpAfter: after.xp };
}

/** A quest's seasonPoints as Bingo Points; the period key makes each period pay once. */
async function awardQuestPoints(
  points: PointsStore,
  accountId: string,
  quest: QuestDef,
  dateISO: string,
  seasonId: string | undefined,
): Promise<void> {
  await points
    .awardQuest({
      accountId,
      questId: quest.id,
      periodKey: periodKeyFor(quest.window, dateISO, seasonId),
      seasonPoints: quest.reward.seasonPoints,
    })
    .catch((err: unknown) => console.error(`[realtime] quest BP for ${accountId} failed:`, err));
}

/**
 * Pays the BP of quests this account completed in the current periods while
 * it could not earn BP (a guest who links a wallet afterwards). Each quest
 * period's source id is paid at most once, so the ones already paid are no-ops.
 */
export async function payOwedQuestPoints(io: RealtimeServer, accountId: string): Promise<void> {
  const points = pointsByServer.get(io);
  if (!points) return;
  const dateISO = today();
  const seasonId = await points.currentSeasonId();
  const quests = getActiveQuests();
  for (const row of await getProgress(accountId, dateISO, seasonId)) {
    const quest = quests.find((q) => q.id === row.questId);
    if (row.completed && quest && quest.reward.seasonPoints > 0) {
      await awardQuestPoints(points, accountId, quest, dateISO, seasonId);
    }
  }
}

/** emitQuestEvent for a quest event outside a match call (a skill, a shared result, a referral), with the same feed cards. */
export async function emitQuestEventWithCards(
  io: RealtimeServer,
  event: GameEvent,
  actor: Omit<ActivityInput, "accountId" | "data"> | undefined,
): Promise<void> {
  const outcome = await emitQuestEvent(io, event, today());
  const activity = activityByServer.get(io);
  if (activity && actor) await postProgressCards(activity, { ...actor, accountId: event.playerId }, outcome);
}

/**
 * eventsFromCall (../quest/events.ts) derives events from raw MatchState -
 * it has no idea a bot was even involved. `match_won` events therefore get
 * augmented HERE, once, with the room's bot difficulty (docs/gameplay.mdx's
 * bot ladder quests, QuestFilter.minBotLevel) whenever `room.bot` is set
 * AND the winner is the human (a bot "winning" against itself is
 * meaningless - there's exactly one human per bot room, so this is really
 * just "don't tag the bot's own win, which never happens to be recorded as
 * a quest anyway since quest progress is per human playerId").
 */
function augmentEventsForBot(room: Room, events: readonly GameEvent[]): readonly GameEvent[] {
  if (!room.bot) return events;
  const bot = room.bot;
  return events.map((event) =>
    event.type === "match_won" && event.playerId !== bot.playerId ? { ...event, botLevel: bot.level } : event,
  );
}

/**
 * A private room's host brought everyone else in (by code or invite link), so
 * a finished match there earns the host one `friend_invited` per other human
 * that was established at match start (BIN-96: a throwaway guest isn't a friend).
 * Public rooms and Quick Match strangers don't count, nor does the bot.
 */
export function withFriendInvites(
  room: Room,
  events: readonly GameEvent[],
  established: ReadonlySet<string>,
): readonly GameEvent[] {
  if (room.bot || room.visibility !== "private") return events;
  if (!events.some((event) => event.type === "match_played")) return events;
  const friends = room.players.filter(
    (p) => p.playerId !== room.hostId && p.accountId !== undefined && established.has(p.accountId),
  );
  return [...events, ...friends.map((): GameEvent => ({ type: "friend_invited", playerId: room.hostId }))];
}

/**
 * The one crediting rule (engine matchCounts): a finished match under the
 * back office's minCalls is history only - no XP, played/won tally (so no
 * PLAY_FIRST pass), quest progress, referral, club win or win card.
 */
export function matchCountsFor(match: MatchState): boolean {
  return matchCounts(callCount(match), getPointsConfig());
}

/** Per server: whether an account is established (../identity/established.ts); RealtimeServerOptions.isEstablished. */
export const establishedCheckByServer = new WeakMap<RealtimeServer, (accountId: string) => Promise<boolean>>();
/** The human seats' accounts that were established when the room's current match started; read once per match. */
const establishedByRoom = new WeakMap<
  Room,
  { readonly matchId: string | undefined; readonly accounts: Promise<ReadonlySet<string>> }
>();

/** Primed by onMatchStarted, so the standing is read before this match can change it. A failed read counts as not established. */
export function establishedAtStart(io: RealtimeServer, room: Room): Promise<ReadonlySet<string>> {
  const cached = establishedByRoom.get(room);
  if (cached && cached.matchId === room.matchId) return cached.accounts;
  const check = establishedCheckByServer.get(io);
  const ids = room.players.flatMap((p) => (p.accountId ? [p.accountId] : []));
  const accounts = Promise.all(
    ids.map(async (id) => {
      const established = await (check ? check(id) : Promise.resolve(true)).catch((err: unknown) => {
        console.error(`[realtime] established check for ${id} failed:`, err);
        return false;
      });
      return established ? id : undefined;
    }),
  ).then((found) => new Set(found.filter((id): id is string => id !== undefined)));
  establishedByRoom.set(room, { matchId: room.matchId, accounts });
  return accounts;
}

/**
 * BIN-68: a human-vs-human win counts (match_won BP, win quests and XP, the
 * win card, Club Battle) only when another human at the table was
 * established at match start, so a host can't farm throwaway guests. A VS
 * Bot win has its own caps.
 */
export async function winCounts(io: RealtimeServer, room: Room, winnerSeatId: string): Promise<boolean> {
  if (room.bot) return true;
  const winner = accountIdFor(room, winnerSeatId);
  return [...(await establishedAtStart(io, room))].some((id) => id !== winner);
}

/**
 * Whose win is credited: nobody's in a match that doesn't count, nor over no
 * established opponent (winCounts). A winner who is away is still inside their
 * reconnect grace (an expired grace forfeits the seat, and a forfeited seat
 * never wins), so the last seat standing is credited.
 */
async function creditedWinnerId(io: RealtimeServer, room: Room, match: MatchState): Promise<string | undefined> {
  if (!matchCountsFor(match) || !match.winnerId) return undefined;
  return (await winCounts(io, room, match.winnerId)) ? match.winnerId : undefined;
}

/** Drops the match_played/match_won events a finished match doesn't credit; friend_invited follows match_played. */
async function creditedEvents(
  io: RealtimeServer,
  room: Room,
  match: MatchState,
  events: readonly GameEvent[],
): Promise<readonly GameEvent[]> {
  const counts = matchCountsFor(match);
  const winnerId = events.some((event) => event.type === "match_won")
    ? await creditedWinnerId(io, room, match)
    : undefined;
  return events.filter((event) =>
    event.type === "match_played" ? counts : event.type === "match_won" ? event.playerId === winnerId : true,
  );
}

export async function processQuestEvents(
  io: RealtimeServer,
  room: Room,
  prevMatch: MatchState,
  nextMatch: MatchState,
): Promise<void> {
  const derived = await creditedEvents(io, room, nextMatch, eventsFromCall(prevMatch, nextMatch));
  // The standing is cached per match; a bot or public room never needs it.
  const established =
    room.bot || room.visibility !== "private" ? new Set<string>() : await establishedAtStart(io, room);
  const events = withFriendInvites(room, augmentEventsForBot(room, derived), established);
  if (events.length === 0) return;

  const dateISO = today();
  const outcomes = new Map<string, ProgressOutcome>();
  for (const event of events) {
    // Bot's own events (match_played/match_won for the synthetic VS Bot
    // seat) have no accountId - there's nothing persistent to record
    // progress against, so they're dropped rather than recorded under the
    // bot's ephemeral seat id (see accountIdFor's doc).
    const accountId = accountIdFor(room, event.playerId);
    if (!accountId) continue;
    try {
      const outcome = await emitQuestEvent(io, { ...event, playerId: accountId }, dateISO);
      outcomes.set(accountId, mergeOutcomes(outcomes.get(accountId), outcome));
    } catch (err) {
      // A store hiccup must not skip the other players' events or match:ended.
      console.error(`[realtime] quest event ${event.type} failed for ${accountId}:`, err);
    }
  }
  const activity = activityByServer.get(io);
  if (!activity) return;
  for (const [accountId, outcome] of outcomes) {
    const seat = room.players.find((p) => p.accountId === accountId);
    if (seat) await postProgressCards(activity, { accountId, nickname: seat.nickname, wallet: seat.wallet }, outcome);
  }
}

/** Process-wide, like lastWinCardAt: one level card per level, and per LEVEL_CARD_GAP_MS, per player. */
const levelCardGate = createLevelCardGate();

/** A player's feed cards for one call's progress (see social/progressCards.ts for what is news). */
async function postProgressCards(
  activity: ActivityStore,
  actor: Omit<ActivityInput, "data">,
  outcome: ProgressOutcome,
): Promise<void> {
  try {
    for (const data of progressCards(actor.accountId, outcome, levelCardGate)) await activity.add({ ...actor, data });
  } catch (err) {
    console.error(`[realtime] feed card for ${actor.accountId} failed:`, err);
  }
}

/** VS Bot wins below this level are practice, not news. */
const FEED_MIN_BOT_LEVEL = 5;
/** At most one win card per player in this window, so a winning streak doesn't flood the feed. */
const WIN_CARD_GAP_MS = 10 * 60_000;
// ponytail: process-wide map; one server process today.
const lastWinCardAt = new Map<string, number>();

/** The winner's seat when the win counts socially: a BINGO (not a forfeit) against players or a Bot of FEED_MIN_BOT_LEVEL+. */
export async function newsworthyWinner(
  io: RealtimeServer,
  room: Room,
  reason: MatchEndReason | undefined,
): Promise<(RoomPlayer & { accountId: string }) | undefined> {
  const match = room.match;
  if (!match?.winnerId || reason === "forfeit") return undefined;
  if ((await creditedWinnerId(io, room, match)) !== match.winnerId) return undefined;
  if (room.bot && room.bot.level < FEED_MIN_BOT_LEVEL) return undefined;
  const seat = room.players.find((p) => p.playerId === match.winnerId);
  return seat?.accountId ? (seat as RoomPlayer & { accountId: string }) : undefined;
}

/** The newsworthy winner's (newsworthyWinner) feed card, at most one per WIN_CARD_GAP_MS. */
export async function postWinCard(
  activity: ActivityStore,
  room: Room,
  seat: RoomPlayer & { accountId: string },
): Promise<void> {
  const match = room.match!;
  const now = Date.now();
  if (now - (lastWinCardAt.get(seat.accountId) ?? 0) < WIN_CARD_GAP_MS) return;
  setBounded(lastWinCardAt, seat.accountId, now);
  const card: ActivityInput = {
    accountId: seat.accountId,
    nickname: seat.nickname,
    wallet: seat.wallet,
    data: {
      kind: "match_won",
      ...(room.bot ? { botLevel: room.bot.level } : {}),
      opponents: match.players
        .filter((p) => p.id !== match.winnerId)
        .map((p) => room.players.find((seatOf) => seatOf.playerId === p.id)?.nickname ?? "?"),
      calls: callCount(match),
      mode: room.mode,
    },
  };
  await activity.add(card, now).catch((err: unknown) => console.error("[realtime] win card failed:", err));
}
