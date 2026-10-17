/**
 * Clubhouse activity feed wire types: cards the server writes on its own when
 * something happens in play (a win, a Daily score, a quest, a level, a
 * streak), and the stamp reactions other players put on them. Built by
 * apps/server/src/social/activityStore.ts. Never carries an account id.
 */

import type { LocalizedText } from "@thebingofi/i18n/text";

/** The stamps a card can get, one of each per player. Order is display order. */
export const STAMPS = ["bingo", "gg", "fire", "clap"] as const;
export type Stamp = (typeof STAMPS)[number];

export type ActivityData =
  | {
      readonly kind: "match_won";
      /** Set for a VS Bot win. */
      readonly botLevel?: number;
      /** Everyone else at the table, by name (a bot seat shows as its nickname). */
      readonly opponents: readonly string[];
      /** Numbers called before the BINGO. */
      readonly calls: number;
      readonly mode: "casual" | "standard";
    }
  | { readonly kind: "daily_played"; readonly number: number; readonly score: number; readonly callsToBingo: number }
  | { readonly kind: "quest_completed"; readonly titles: readonly LocalizedText[] }
  | { readonly kind: "level_up"; readonly level: number }
  | { readonly kind: "streak"; readonly days: number }
  | { readonly kind: "club_joined"; readonly club: string; readonly tag: string }
  | { readonly kind: "club_goal"; readonly club: string; readonly tag: string; readonly target: number };

export type ActivityKind = ActivityData["kind"];

export interface ActivityEvent {
  readonly id: string;
  readonly nickname: string;
  /** The player's linked wallet, if any - their /profile/<wallet>. */
  readonly wallet?: string;
  readonly author?: string;
  readonly at: number;
  readonly data: ActivityData;
  /** Count per stamp; stamps nobody used are absent. */
  readonly reactions: Partial<Record<Stamp, number>>;
  /** The stamps the viewer put on this card. */
  readonly mine: readonly Stamp[];
}

export interface FeedHistoryPayload {
  /** Epoch ms: only cards older than this (paging) - the previous page's last card's `at`. */
  readonly before?: number;
  /** That last card's `id`: cards sharing its millisecond still come on this page instead of being skipped. */
  readonly beforeId?: string;
}

export interface FeedHistoryAckData {
  /** Newest first, at most 30. */
  readonly events: readonly ActivityEvent[];
}

export interface FeedReactPayload {
  readonly eventId: string;
  readonly stamp: Stamp;
}

/** feed:react's ack and the feed:reaction broadcast: the card's stamp counts after a toggle. */
export interface FeedReactionPayload {
  readonly eventId: string;
  readonly reactions: Partial<Record<Stamp, number>>;
}

export interface FeedReactAckData extends FeedReactionPayload {
  readonly mine: readonly Stamp[];
}

export interface PlazaReportPayload {
  readonly messageId: string;
}

export interface PlazaReportAckData {
  /** True once enough players reported it and it is hidden for everyone. */
  readonly hidden: boolean;
}

// -- clubs -------------------------------------------------------------------

/** A club in this week's Club Battle standings. */
export interface ClubSummary {
  readonly id: string;
  readonly name: string;
  /** 2-4 capital letters or digits, unique. */
  readonly tag: string;
  readonly members: number;
  /** This week's Club Battle score: the wins of its top 10 members. */
  readonly score: number;
  /** 1-based place in this week's standings. */
  readonly rank: number;
}

export interface ClubMemberView {
  readonly nickname: string;
  readonly wallet?: string;
  /** Wins brought to the club this week; only current members' wins count for the club. */
  readonly wins: number;
  readonly owner: boolean;
  /** This member is the viewer. */
  readonly me: boolean;
}

export interface ClubDetail extends ClubSummary {
  /**
   * The shared weekly goal: every current member's wins count toward
   * `target`. Once a win meets it the week is sealed: `reached` stays true and
   * `target` stays the one it was met at, whoever joins or leaves later.
   */
  readonly goal: { readonly target: number; readonly progress: number; readonly reached: boolean };
  readonly roster: readonly ClubMemberView[];
}

export interface ClubListAckData {
  readonly clubs: readonly ClubSummary[];
  /** The caller's own club id, if they are in one. */
  readonly mine?: string;
}

export interface ClubGetPayload {
  readonly clubId: string;
}

export interface ClubGetAckData {
  readonly club: ClubDetail;
  /** The members' recent feed cards, newest first. */
  readonly events: readonly ActivityEvent[];
}

export interface ClubCreatePayload {
  readonly name: string;
  readonly tag: string;
  /** The name the creator shows on the roster. */
  readonly nickname: string;
}

export interface ClubJoinPayload {
  readonly clubId: string;
  readonly nickname: string;
}
