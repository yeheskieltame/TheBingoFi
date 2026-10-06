import type { LocalizedText } from "@thebingofi/i18n/text";

/** Where a Bingo Points ledger row came from (apps/server points ledger). */
export type PointsKind = "match_played" | "match_won" | "quest" | "daily" | "admin_adjust";

/** GET /points/me (Bearer token): the caller's Bingo Points for the running season. */
export interface PointsSummaryResponse {
  readonly seasonId: string;
  readonly seasonName: string;
  readonly balance: number;
  /** 1-based rank in the season; absent while the balance is zero. */
  readonly rank?: number;
  /** BP accrue only to accounts with a linked wallet. */
  readonly eligible: boolean;
  readonly earnedToday: number;
  readonly dailyCap: number;
}

export interface PointsLeaderboardEntry {
  readonly rank: number;
  readonly nickname: string;
  readonly wallet: string;
  readonly balance: number;
}

/** GET /points/leaderboard: the running season's top balances. */
export interface PointsLeaderboardResponse {
  readonly seasonId: string;
  readonly seasonName: string;
  readonly entries: readonly PointsLeaderboardEntry[];
}

export interface PointsLedgerEntryView {
  readonly id: string;
  readonly delta: number;
  readonly kind: PointsKind;
  readonly reason?: string;
  /** ISO 8601. */
  readonly createdAt: string;
}

export interface AnnouncementView {
  readonly id: string;
  readonly text: LocalizedText;
  /** ISO 8601. */
  readonly createdAt: string;
}

/** GET /announcement: the one active announcement, if any. */
export interface AnnouncementResponse {
  readonly announcement: AnnouncementView | null;
}
