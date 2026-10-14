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
  | { readonly kind: "streak"; readonly days: number };

export type ActivityKind = ActivityData["kind"];

export interface ActivityEvent {
  readonly id: string;
  readonly nickname: string;
  /** The player's linked wallet, if any - their /profile/<wallet>. */
  readonly wallet?: string;
  readonly at: number;
  readonly data: ActivityData;
  /** Count per stamp; stamps nobody used are absent. */
  readonly reactions: Partial<Record<Stamp, number>>;
  /** The stamps the viewer put on this card. */
  readonly mine: readonly Stamp[];
}

export interface FeedHistoryPayload {
  /** Epoch ms: only cards older than this (paging). */
  readonly before?: number;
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
