/**
 * Data-driven quest engine. Pure, no I/O.
 *
 * Quests are DATA (QuestDef), never hardcoded into engine or transport code
 * (CLAUDE.md "Social & Live-Ops", docs/social-growth.mdx). This module only knows
 * how to evaluate a GameEvent (see events.ts) against a list of QuestDef and
 * fold it into QuestProgress - it has no idea what a match, a board, or a
 * skill actually is beyond the event shape.
 */

// Imports from the "./text" subpath, not the package root: the root index
// also re-exports store.ts (browser localStorage access, typed against the
// "dom" lib), which this package's node.json tsconfig (no "dom" lib -
// engine must stay usable outside a browser) can't typecheck. "./text" is
// DOM-free (locale.ts + text.ts only), so it's safe here.
import type { LocalizedText } from "@thebingofi/i18n/text";

import type { GameEvent } from "./events.ts";

export const QUEST_WINDOWS = ["daily", "weekly", "season"] as const;
export type QuestWindow = (typeof QUEST_WINDOWS)[number];

/**
 * Optional, data-driven event narrowing beyond eventType. Every provided
 * key must match for the quest to count the event:
 *  - effectType: only relevant to "skill_used" events, matches exact effectType.
 *  - anyLineIndexIn: only relevant to "line_completed" events, matches when
 *    the event's lineIndexes intersects this set (e.g. [10, 11] for "any diagonal").
 *  - minBotLevel: only relevant to "match_won" events, matches when the
 *    event's botLevel is set and >= minBotLevel (docs/gameplay.mdx's bot
 *    ladder quests - "Beat Bot Lv3" is satisfied by beating Lv3 OR
 *    anything harder, same as clearing a difficulty milestone). A
 *    human-vs-human win (botLevel absent) never matches.
 */
export interface QuestFilter {
  readonly effectType?: string;
  readonly anyLineIndexIn?: readonly number[];
  readonly minBotLevel?: number;
}

export interface QuestReward {
  readonly xp: number;
  readonly seasonPoints: number;
  readonly cosmeticId?: string;
}

export interface QuestDef {
  readonly id: string;
  /** Player-facing quest name, in every supported locale (CLAUDE.md i18n - never a bare string). */
  readonly title: LocalizedText;
  /**
   * Longer player-facing copy, in every supported locale. Optional because
   * exampleQuests below is reference/test data, not live-ops content - real
   * catalog entries (a future admin tool or seed data) are expected to set
   * it, a short title alone rarely explains a quest's condition in full.
   */
  readonly description?: LocalizedText;
  readonly eventType: GameEvent["type"];
  /** Number of matching events required to complete the quest. */
  readonly target: number;
  readonly window: QuestWindow;
  readonly reward: QuestReward;
  readonly filter?: QuestFilter;
}

export interface QuestProgress {
  readonly questId: string;
  readonly playerId: string;
  /** Identifies the active daily/weekly/season period this progress belongs to - see periodKeyFor. */
  readonly periodKey: string;
  readonly count: number;
  readonly completed: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * ISO 8601 week key (e.g. "2026-W01") for the week containing dateISO.
 * Standard ISO week algorithm: weeks start Monday, week 1 is the week
 * containing the year's first Thursday.
 */
function isoWeekKey(dateISO: string): string {
  const date = new Date(`${dateISO}T00:00:00Z`);
  const target = new Date(date.getTime());
  const mondayBasedDay = (date.getUTCDay() + 6) % 7; // Mon=0 ... Sun=6
  target.setUTCDate(target.getUTCDate() - mondayBasedDay + 3); // Thursday of this ISO week

  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstThursdayMondayBasedDay = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstThursdayMondayBasedDay + 3);

  const weekNumber = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  return `${target.getUTCFullYear()}-W${String(weekNumber).padStart(2, "0")}`;
}

/**
 * The period key a quest window is currently in, given "now" as dateISO
 * (YYYY-MM-DD): daily -> dateISO itself, weekly -> ISO week ("YYYY-Wnn"),
 * season -> seasonId (defaults to "S1"). Two events with different period
 * keys for the same quest/player never share progress - that IS the reset.
 */
export function periodKeyFor(window: QuestWindow, dateISO: string, seasonId = "S1"): string {
  switch (window) {
    case "daily":
      return dateISO;
    case "weekly":
      return isoWeekKey(dateISO);
    case "season":
      return seasonId;
  }
}

function eventMatchesFilter(event: GameEvent, filter: QuestFilter | undefined): boolean {
  if (filter === undefined) return true;

  if (filter.effectType !== undefined) {
    if (event.type !== "skill_used" || event.effectType !== filter.effectType) return false;
  }

  if (filter.anyLineIndexIn !== undefined) {
    if (event.type !== "line_completed") return false;
    const overlaps = event.lineIndexes.some((index) => filter.anyLineIndexIn!.includes(index));
    if (!overlaps) return false;
  }

  if (filter.minBotLevel !== undefined) {
    if (event.type !== "match_won" || event.botLevel === undefined || event.botLevel < filter.minBotLevel) {
      return false;
    }
  }

  return true;
}

export interface ApplyEventContext {
  readonly dateISO: string;
  readonly seasonId?: string;
}

export interface ApplyEventResult {
  readonly progress: QuestProgress[];
  /** Quests that transitioned from not-completed to completed on this event (never repeated). */
  readonly completed: QuestDef[];
}

/**
 * Folds one GameEvent into quest progress. Pure and immutable: always
 * returns a brand new progress array, never mutates the input.
 *
 * For every QuestDef whose eventType and filter match the event: finds (or
 * creates) that player's QuestProgress for the quest's *current* period
 * (per periodKeyFor + ctx), increments its count, and flags it completed
 * the moment count reaches target. A quest already marked completed is
 * only ever reported in the returned `completed` list on the event that
 * first crosses the target - never again afterwards.
 */
export function applyEvent(
  defs: readonly QuestDef[],
  progress: readonly QuestProgress[],
  event: GameEvent,
  ctx: ApplyEventContext,
): ApplyEventResult {
  let nextProgress = progress.slice();
  const completed: QuestDef[] = [];

  for (const def of defs) {
    if (def.eventType !== event.type) continue;
    if (!eventMatchesFilter(event, def.filter)) continue;

    const periodKey = periodKeyFor(def.window, ctx.dateISO, ctx.seasonId);
    const index = nextProgress.findIndex(
      (entry) => entry.questId === def.id && entry.playerId === event.playerId && entry.periodKey === periodKey,
    );

    if (index === -1) {
      const count = 1;
      const isNowCompleted = count >= def.target;
      const entry: QuestProgress = {
        questId: def.id,
        playerId: event.playerId,
        periodKey,
        count,
        completed: isNowCompleted,
      };
      nextProgress = [...nextProgress, entry];
      if (isNowCompleted) completed.push(def);
    } else {
      const existing = nextProgress[index]!;
      const wasCompleted = existing.completed;
      const count = existing.count + 1;
      const isNowCompleted = wasCompleted || count >= def.target;
      const updated: QuestProgress = { ...existing, count, completed: isNowCompleted };
      nextProgress = [...nextProgress.slice(0, index), updated, ...nextProgress.slice(index + 1)];
      if (!wasCompleted && isNowCompleted) completed.push(def);
    }
  }

  return { progress: nextProgress, completed };
}

/**
 * 5 starter quests straight from docs/social-growth.mdx - daily quest list ("play
 * 3 matches", "win once", "complete a diagonal line") plus two weekly
 * quests ("win 10 matches", "invite 1 friend") - PLUS 5 season "bot
 * ladder" milestone quests (docs/gameplay.mdx: milestone quests "Beat Bot
 * Lv1/3/5/7/10" ... "Onboarding: new players are pointed at the bot before
 * ranked."), each gated on QuestFilter.minBotLevel so a single win against a
 * high-enough bot clears every lower milestone at once (see
 * eventMatchesFilter). Reward XP/seasonPoints step up with difficulty;
 * Lv10 alone also grants a cosmeticId (docs/gameplay.mdx: "the highest level
 * beaten becomes a profile badge"). Real content lives in a catalog/DB
 * later; this is the reference shape + something to test against.
 */
export const exampleQuests: readonly QuestDef[] = [
  {
    id: "daily_play_3_matches",
    title: { en: "Play 3 matches", ko: "매치 3회 플레이" },
    description: {
      en: "Finish 3 matches in any mode, VS Bot included.",
      ko: "VS 봇을 포함해 어떤 모드든 매치 3회를 끝내면 완료됩니다.",
    },
    eventType: "match_played",
    target: 3,
    window: "daily",
    reward: { xp: 50, seasonPoints: 10 },
  },
  {
    id: "daily_win_1_match",
    title: { en: "Win a match", ko: "매치 1회 승리" },
    description: {
      en: "Win a match against players or any bot.",
      ko: "플레이어나 봇을 상대로 매치 1회를 이기면 완료됩니다.",
    },
    eventType: "match_won",
    target: 1,
    window: "daily",
    reward: { xp: 100, seasonPoints: 20 },
  },
  {
    id: "daily_complete_diagonal",
    title: { en: "Complete a diagonal line", ko: "대각선 라인 완성" },
    description: {
      en: "Complete either diagonal on your board during a match.",
      ko: "매치 중 내 보드의 대각선 라인 하나를 완성하면 완료됩니다.",
    },
    eventType: "line_completed",
    target: 1,
    window: "daily",
    reward: { xp: 30, seasonPoints: 5 },
    filter: { anyLineIndexIn: [10, 11] },
  },
  {
    id: "daily_skill_1",
    title: { en: "Use a skill", ko: "스킬 1회 사용" },
    description: { en: "Use any skill once in a match.", ko: "매치에서 아무 스킬이나 1회 사용하면 완료됩니다." },
    eventType: "skill_used",
    target: 1,
    window: "daily",
    reward: { xp: 40, seasonPoints: 8 },
  },
  {
    id: "weekly_win_10_matches",
    title: { en: "Win 10 matches", ko: "매치 10회 승리" },
    description: {
      en: "Win 10 matches this week, against players or bots.",
      ko: "이번 주에 플레이어나 봇을 상대로 매치 10회를 이기면 완료됩니다.",
    },
    eventType: "match_won",
    target: 10,
    window: "weekly",
    reward: { xp: 500, seasonPoints: 100, cosmeticId: "frame_weekly_champion" },
  },
  {
    id: "weekly_invite_1_friend",
    title: { en: "Host a friend", ko: "친구와 함께 플레이" },
    description: {
      en: "Create a private room, share its code, and finish a match there with a friend.",
      ko: "비공개 방을 만들어 코드를 공유하고, 그 방에서 친구와 매치를 끝내면 완료됩니다.",
    },
    eventType: "friend_invited",
    target: 1,
    window: "weekly",
    reward: { xp: 80, seasonPoints: 15 },
  },
  {
    id: "daily_share_result",
    title: { en: "Share a result to the Clubhouse", ko: "클럽하우스에 결과 공유" },
    description: {
      en: "Share a match result or your board to the Clubhouse.",
      ko: "매치 결과나 보드를 클럽하우스에 공유하면 완료됩니다.",
    },
    eventType: "result_shared",
    target: 1,
    window: "daily",
    reward: { xp: 30, seasonPoints: 5 },
  },
  {
    id: "season_beat_bot_lv1",
    title: { en: "Beat Bot Lv1", ko: "봇 Lv1 격파" },
    description: { en: "Win against a Lv1 bot or any harder one.", ko: "봇 Lv1 이상을 상대로 이기면 완료됩니다." },
    eventType: "match_won",
    target: 1,
    window: "season",
    reward: { xp: 50, seasonPoints: 10 },
    filter: { minBotLevel: 1 },
  },
  {
    id: "season_beat_bot_lv3",
    title: { en: "Beat Bot Lv3", ko: "봇 Lv3 격파" },
    description: { en: "Win against a Lv3 bot or any harder one.", ko: "봇 Lv3 이상을 상대로 이기면 완료됩니다." },
    eventType: "match_won",
    target: 1,
    window: "season",
    reward: { xp: 100, seasonPoints: 20 },
    filter: { minBotLevel: 3 },
  },
  {
    id: "season_beat_bot_lv5",
    title: { en: "Beat Bot Lv5", ko: "봇 Lv5 격파" },
    description: { en: "Win against a Lv5 bot or any harder one.", ko: "봇 Lv5 이상을 상대로 이기면 완료됩니다." },
    eventType: "match_won",
    target: 1,
    window: "season",
    reward: { xp: 200, seasonPoints: 40 },
    filter: { minBotLevel: 5 },
  },
  {
    id: "season_beat_bot_lv7",
    title: { en: "Beat Bot Lv7", ko: "봇 Lv7 격파" },
    description: { en: "Win against a Lv7 bot or any harder one.", ko: "봇 Lv7 이상을 상대로 이기면 완료됩니다." },
    eventType: "match_won",
    target: 1,
    window: "season",
    reward: { xp: 350, seasonPoints: 70 },
    filter: { minBotLevel: 7 },
  },
  {
    id: "season_beat_bot_lv10",
    title: { en: "Beat Bot Lv10", ko: "봇 Lv10 격파" },
    description: { en: "Win against a Lv10 bot.", ko: "봇 Lv10에게 이기면 완료됩니다." },
    eventType: "match_won",
    target: 1,
    window: "season",
    reward: { xp: 500, seasonPoints: 100, cosmeticId: "badge_bot_lv10_slayer" },
    filter: { minBotLevel: 10 },
  },
  {
    id: "weekly_refer_friend",
    title: { en: "Refer a friend", ko: "친구 추천" },
    description: {
      en: "A friend joins with your link, links a wallet and finishes a match.",
      ko: "친구가 내 링크로 가입해 지갑을 연결하고 매치를 끝내면 완료됩니다.",
    },
    eventType: "friend_referred",
    target: 1,
    window: "weekly",
    reward: { xp: 200, seasonPoints: 50 },
  },
];
