/**
 * Back office HTTP API (apps/server, mounted under /admin; client apps/admin).
 * Every route but the two auth routes needs `Authorization: Bearer <admin token>`.
 * Reads need any role; player, flag, plaza and announcement actions need admin;
 * admins and seasons need owner. Every write lands in the audit log.
 * Route list and write responses: apps/server/API.md §7.
 */
import type { PointsConfig } from "@thebingofi/engine/points";
import type { QuestDef } from "@thebingofi/engine/quest";

export type { PointsConfig } from "@thebingofi/engine/points";

import type { PlazaMessage } from "./plaza.ts";
import type { PointsKind, PointsLedgerEntryView } from "./points.ts";
import type { ProgressionView } from "./progression.ts";

export type AdminRole = "owner" | "admin" | "viewer";

/** POST /admin/auth/nonce. */
export interface AdminNonceRequest {
  readonly address: string;
}
export interface AdminNonceResponse {
  /** The EIP-4361 message to sign verbatim. */
  readonly message: string;
}

/** POST /admin/auth/login. POST /admin/auth/logout (with the bearer) ends that session → null. */
export interface AdminLoginRequest {
  readonly message: string;
  readonly signature: string;
}
export interface AdminSessionResponse {
  readonly token: string;
  readonly wallet: string;
  readonly role: AdminRole;
  /** ISO 8601. */
  readonly expiresAt: string;
}

/** GET /admin/me. */
export interface AdminMeResponse {
  readonly wallet: string;
  readonly role: AdminRole;
}

/** GET /admin/overview. Ratios are 0..1, null when there is no cohort yet. */
export interface AdminOverviewResponse {
  readonly dau: number;
  readonly wau: number;
  readonly mau: number;
  readonly newAccounts24h: number;
  readonly walletLinkedAccounts: number;
  readonly totalAccounts: number;
  readonly matches24h: number;
  readonly botMatches24h: number;
  readonly liveRooms: number;
  readonly livePlayers: number;
  /** "" while no season is running. */
  readonly seasonId: string;
  readonly bpIssuedSeason: number;
  readonly d1Retention: number | null;
  readonly d7Retention: number | null;
  readonly openFlags: number;
}

export interface AdminPlayerRow {
  readonly id: string;
  readonly nickname: string | null;
  /** A back office rename pinned the name; POST .../rename with `nickname: null` unpins it. */
  readonly nicknamePinned: boolean;
  readonly wallet: string | null;
  /** ISO 8601. */
  readonly createdAt: string;
  /** ISO 8601. */
  readonly lastSeenAt: string;
  readonly banned: boolean;
  readonly banReason: string | null;
  readonly seasonBalance: number;
  readonly matchesPlayed: number;
  readonly wins: number;
}

/** GET /admin/players?q=&cursor= (q matches nickname, wallet or id). */
export interface AdminPlayerListResponse {
  readonly players: readonly AdminPlayerRow[];
  readonly nextCursor: string | null;
}

export interface AdminMatchParticipant {
  readonly accountId: string;
  readonly nickname: string | null;
  readonly won: boolean;
  readonly forfeited: boolean;
}

export interface AdminMatchRow {
  readonly id: string;
  readonly roomCode: string;
  readonly mode: "casual" | "standard";
  readonly botLevel: number | null;
  readonly calls: number;
  readonly endReason: "bingo" | "forfeit";
  /** ISO 8601. */
  readonly endedAt: string;
  readonly durationMs: number;
  readonly participants: readonly AdminMatchParticipant[];
}

/** GET /admin/matches?account=&cursor=. */
export interface AdminMatchListResponse {
  readonly matches: readonly AdminMatchRow[];
  readonly nextCursor: string | null;
}

export type AdminFlagStatus = "open" | "dismissed" | "actioned";

export interface AdminFlagRow {
  readonly id: string;
  readonly accountId: string;
  readonly nickname: string | null;
  readonly kind: string;
  readonly detail: Readonly<Record<string, unknown>>;
  readonly status: AdminFlagStatus;
  /** ISO 8601. */
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly resolvedBy: string | null;
}

/** GET /admin/flags?status=&cursor=. */
export interface AdminFlagListResponse {
  readonly flags: readonly AdminFlagRow[];
  readonly nextCursor: string | null;
}

/** GET /admin/players/:id. */
export interface AdminPlayerDetailResponse {
  readonly player: AdminPlayerRow;
  readonly progression: ProgressionView;
  readonly ledger: readonly PointsLedgerEntryView[];
  readonly matches: readonly AdminMatchRow[];
  readonly flags: readonly AdminFlagRow[];
}

/** POST /admin/players/:id/ban; POST /admin/players/:id/unban takes no body. */
export interface AdminBanRequest {
  readonly reason: string;
}
/** POST /admin/players/:id/points: a signed adjustment, never zero. */
export interface AdminPointsAdjustRequest {
  readonly delta: number;
  readonly reason: string;
}
/** POST /admin/players/:id/rename. */
export interface AdminRenameRequest {
  readonly nickname: string;
}
/** POST /admin/flags/:id. */
export interface AdminFlagResolveRequest {
  readonly status: "dismissed" | "actioned";
}

/**
 * A Plaza message as the back office sees it. `nickname` is the free text the
 * post was sent under; the account fields say who really wrote it.
 */
export interface AdminPlazaRow extends PlazaMessage {
  /** The author's account; null for a message sent before the socket had one. */
  readonly accountId: string | null;
  readonly accountWallet: string | null;
  /** The account's stored name (GET /admin/players/:id), which may differ from `nickname`. */
  readonly accountNickname: string | null;
  /** Hidden from players by reports; POST /admin/plaza/:id/unhide restores it. */
  readonly hidden: boolean;
  readonly reports: number;
}

/**
 * GET /admin/plaza?cursor= (newest first, hidden ones included).
 * DELETE /admin/plaza/:id removes one with its replies → `{ deleted }`, and
 * open Plaza screens drop them (plaza:hidden). POST /admin/plaza/:id/unhide
 * clears its reports → `{ reportsCleared }`.
 */
export interface AdminPlazaListResponse {
  readonly messages: readonly AdminPlazaRow[];
  readonly nextCursor: string | null;
}

/** One club in GET /admin/clubs (newest first). */
export interface AdminClubRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
  readonly ownerId: string;
  /** The owner's name on the club roster. */
  readonly ownerNickname: string | null;
  /** ISO 8601. */
  readonly createdAt: string;
}

export interface AdminClubListResponse {
  readonly clubs: readonly AdminClubRow[];
}

/**
 * POST /admin/clubs/:id/rename (the game's club name and tag rules) →
 * `AdminClubRow`; its feed cards take the new name. DELETE /admin/clubs/:id
 * closes the club and removes its feed cards → `{ members }` (how many it had).
 */
export interface AdminClubRenameRequest {
  readonly name: string;
  readonly tag: string;
}

export interface AdminSeasonRow {
  readonly id: string;
  readonly name: string;
  /** ISO 8601. */
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly snapshotAt: string | null;
  readonly bpIssued: number;
}

/** GET /admin/seasons. */
export interface AdminSeasonListResponse {
  readonly seasons: readonly AdminSeasonRow[];
}
/**
 * POST /admin/seasons: closes the running season (snapshot) and opens this one.
 * POST /admin/seasons/:id/close ends the running season without a successor.
 */
export interface AdminSeasonCreateRequest {
  readonly id: string;
  readonly name: string;
}

export interface AdminAuditRow {
  readonly id: string;
  readonly adminWallet: string;
  readonly action: string;
  readonly target: string | null;
  readonly detail: Readonly<Record<string, unknown>>;
  /** ISO 8601. */
  readonly createdAt: string;
}

/** GET /admin/audit?cursor=. */
export interface AdminAuditListResponse {
  readonly entries: readonly AdminAuditRow[];
  readonly nextCursor: string | null;
}

export interface AdminAdminRow {
  readonly wallet: string;
  readonly role: AdminRole;
  readonly addedBy: string | null;
  /** ISO 8601. */
  readonly createdAt: string;
  /** Owners listed in ADMIN_WALLETS can't be removed from the back office. */
  readonly fromEnv: boolean;
}

/** GET /admin/admins; POST /admin/admins {wallet, role}; DELETE /admin/admins/:wallet. */
export interface AdminAdminListResponse {
  readonly admins: readonly AdminAdminRow[];
}
export interface AdminAdminAddRequest {
  readonly wallet: string;
  readonly role: Exclude<AdminRole, "owner">;
}

/** POST /admin/announcement replaces the active one; DELETE clears it. */
export interface AdminAnnouncementRequest {
  readonly textEn: string;
  readonly textKo: string;
}

/** A quest in the live catalog (GET /admin/quests); `active: false` hides it from players. */
export interface AdminQuestRow {
  readonly quest: QuestDef;
  readonly active: boolean;
  readonly sort: number;
  readonly updatedAt: string;
}

export interface AdminQuestListResponse {
  readonly quests: AdminQuestRow[];
}

/**
 * POST /admin/quests: create or replace the quest with `quest.id`; an unknown
 * filter key is refused. DELETE /admin/quests/:id removes one → null.
 */
export interface AdminQuestSaveRequest {
  readonly quest: QuestDef;
  readonly active: boolean;
  readonly sort: number;
}

/** GET /admin/settings: the BP values in force, the code defaults, and which keys are overridden. */
export interface AdminSettingsResponse {
  readonly points: PointsConfig;
  readonly pointsDefaults: PointsConfig;
  readonly pointsOverridden: (keyof PointsConfig)[];
}

/** POST /admin/settings/points: the full set of BP values (owner only). */
export type AdminPointsSettingsRequest = PointsConfig;

/** One account in the referral views (GET /admin/referrals). */
export interface AdminReferralAccount {
  readonly id: string;
  readonly nickname: string | null;
  readonly wallet: string | null;
}

export interface AdminReferralTopRow extends AdminReferralAccount {
  readonly code: string | null;
  readonly joined: number;
  readonly qualified: number;
}

export interface AdminReferralRow {
  readonly referrer: AdminReferralAccount;
  readonly referred: AdminReferralAccount;
  /** ISO 8601. */
  readonly createdAt: string;
  /** ISO 8601; null while the friend hasn't linked a wallet and finished a match. */
  readonly qualifiedAt: string | null;
}

/** GET /admin/referrals: the top 50 referrers and the latest 100 referrals. */
export interface AdminReferralsResponse {
  readonly totals: { readonly joined: number; readonly qualified: number };
  readonly top: AdminReferralTopRow[];
  readonly recent: AdminReferralRow[];
}

/** A token id's presentation override (GET /admin/skills/meta); null fields keep the effect type's default. */
export interface AdminSkillMetaRow {
  readonly skillId: number;
  readonly name: string | null;
  readonly description: string | null;
  /** https URL of the card art. */
  readonly image: string | null;
  /** The board number the art is built around (1-25). */
  readonly featuredNumber: number | null;
  readonly updatedAt: string;
}

export interface AdminSkillMetaListResponse {
  readonly metas: AdminSkillMetaRow[];
}

/** POST /admin/skills/:id/meta: replaces the override; all null clears it. */
export interface AdminSkillMetaSaveRequest {
  readonly name: string | null;
  readonly description: string | null;
  readonly image: string | null;
  readonly featuredNumber: number | null;
}

/** GET /admin/points: the running season's BP standings and where today's BP came from. */
export interface AdminPointsOverviewResponse {
  readonly seasonId: string;
  readonly seasonName: string;
  /** Every BP the season has granted (sum of positive ledger rows). */
  readonly seasonIssued: number;
  readonly holders: number;
  /** Today (UTC), per ledger kind. */
  readonly today: { readonly kind: PointsKind; readonly total: number; readonly accounts: number }[];
  /** Top 100 balances, banned accounts included (marked). */
  readonly top: {
    readonly id: string;
    readonly nickname: string | null;
    readonly wallet: string | null;
    readonly balance: number;
    readonly banned: boolean;
  }[];
}

/** GET /admin/metrics?days=: the window, in UTC days ending today. */
export type AdminMetricsDays = 1 | 7 | 30;

/** Of the `cohort` accounts created on a day, `retained` were active N days later. */
export interface AdminRetentionCell {
  readonly cohort: number;
  readonly retained: number;
}

/** A retention figure pooled over the sign-up days `fromDay`..`toDay` (UTC, inclusive). */
export interface AdminRetentionSummary extends AdminRetentionCell {
  readonly fromDay: string;
  readonly toDay: string;
}

/**
 * One UTC day of the window. Every count leaves out the accounts on the
 * exclusion list (GET /admin/metrics/exclusions); apps/server/API.md §7
 * defines each one.
 */
export interface AdminMetricsDay {
  /** "YYYY-MM-DD", UTC. */
  readonly day: string;
  /** Accounts created that day. */
  readonly newPlayers: number;
  /** Of those, the ones with a wallet linked now. */
  readonly newWalletLinked: number;
  /** Accounts that finished a match or played the Daily that day. */
  readonly activePlayers: number;
  /** That day's sign-ups active the next day; null until that next day has ended. */
  readonly d1: AdminRetentionCell | null;
  /** That day's sign-ups active 7 days later; null until that seventh day has ended. */
  readonly d7: AdminRetentionCell | null;
  readonly matchesVsBot: number;
  /** Quick Match and private rooms together: match records don't say which. */
  readonly matchesHuman: number;
  readonly dailyPlays: number;
  /** Clubs with a member active that day. */
  readonly activeClubs: number;
  /** Clubhouse (Plaza) messages, replies included. */
  readonly plazaPosts: number;
  readonly plazaReplies: number;
  /** Accounts that joined through a referral link that day. */
  readonly referralsJoined: number;
  /** Referrals that counted (wallet linked + a finished match) that day. */
  readonly referralsQualified: number;
}

export interface AdminMetricsResponse {
  readonly days: AdminMetricsDays;
  /** The window, UTC days inclusive; `to` is today. */
  readonly from: string;
  readonly to: string;
  /** Newest day first. */
  readonly rows: readonly AdminMetricsDay[];
  /** Sums over `rows`, except `activePlayers` and `activeClubs`: distinct over the whole window. */
  readonly totals: Omit<AdminMetricsDay, "day" | "d1" | "d7">;
  /** Pooled over the latest `days` sign-up days whose D1 / D7 day has ended. */
  readonly retention: { readonly d1: AdminRetentionSummary; readonly d7: AdminRetentionSummary };
  /** All time, exclusions applied. */
  readonly overall: {
    readonly accounts: number;
    readonly walletLinked: number;
    readonly referralsJoined: number;
    readonly referralsQualified: number;
  };
  /** Accounts the exclusion list matches now, and how many keys it holds. */
  readonly excluded: { readonly accounts: number; readonly entries: number };
  /** User transactions with the live contracts on GIWA Sepolia, same window; null when the server has no chain configured. */
  readonly onchain: AdminOnchainMetrics | null;
}

/**
 * One UTC day (by block time) of user transactions with the live contracts.
 * Every count leaves out the default-excluded addresses and the wallets on
 * the exclusion list; apps/server/API.md §7 defines which events count.
 */
export interface AdminOnchainDay {
  /** "YYYY-MM-DD", UTC. */
  readonly day: string;
  /** Distinct wallets behind the counted events. */
  readonly wallets: number;
  /** Distinct transactions with at least one counted event. */
  readonly transactions: number;
  /** Marketplace `Purchased` events (one per `buy`). */
  readonly purchases: number;
  /** Sum of `Purchased.total` (the price paid, refunds already deducted), in wei, as a decimal string. */
  readonly volumeWei: string;
}

export type AdminOnchainTotals = Omit<AdminOnchainDay, "day">;

export interface AdminOnchainContract {
  readonly name: string;
  /** Lowercase. */
  readonly address: string;
  /** The block it was created in. */
  readonly deployBlock: number;
  /** The events counted as user transactions; empty when every function needs a platform role. */
  readonly userEvents: readonly string[];
}

/** An address left out of every on-chain number whatever the exclusion list says, and why. */
export interface AdminOnchainExcludedAddress {
  /** Lowercase. */
  readonly address: string;
  /** e.g. "Deployer (Deploy.s.sol broadcast)", "Marketplace treasury()". */
  readonly sources: readonly string[];
}

/** A completed scan of the chain, aggregated for the window. */
export interface AdminOnchainScan {
  /** The last block scanned: the chain's safe head when the server last reached the RPC. */
  readonly scannedToBlock: number;
  /** That block's time (ISO 8601): every number is complete up to here. */
  readonly asOf: string;
  /** Newest day first, the same days as the off-chain rows. */
  readonly rows: readonly AdminOnchainDay[];
  /** `wallets` and `transactions` are distinct over the window; the rest are sums. */
  readonly totals: AdminOnchainTotals;
  /** Since the contracts were deployed. */
  readonly overall: AdminOnchainTotals;
  /** Wallets the exclusion list adds: wallet keys and the wallets linked to excluded accounts. */
  readonly listExcludedWallets: number;
}

/**
 * `scan` null: no scan has completed yet (RPC down, or the first scan is
 * still running) and `error` says which. `scan` and `error` both set: the
 * latest refresh failed and the numbers are from the last completed scan.
 */
export interface AdminOnchainMetrics {
  readonly chainId: number;
  readonly contracts: readonly AdminOnchainContract[];
  /** Deployer, treasury and contract owners: listed in the code or read from the contracts at scan time. */
  readonly defaultExcluded: readonly AdminOnchainExcludedAddress[];
  readonly scan: AdminOnchainScan | null;
  readonly error: string | null;
}

/** One key on the exclusion list: exactly one of `wallet` / `accountId` is set. */
export interface AdminExclusionRow {
  readonly id: string;
  readonly wallet: string | null;
  readonly accountId: string | null;
  readonly label: string;
  readonly addedBy: string;
  /** ISO 8601. */
  readonly createdAt: string;
  /** The account this key matches now, if any. */
  readonly account: { readonly id: string; readonly nickname: string | null } | null;
}

/** GET /admin/metrics/exclusions (newest first). */
export interface AdminExclusionListResponse {
  readonly exclusions: readonly AdminExclusionRow[];
}

/** One entry to exclude; each key it gives becomes its own row. */
export interface AdminExclusionEntry {
  readonly wallet?: string;
  readonly accountId?: string;
  readonly label: string;
}

/**
 * POST /admin/metrics/exclusions (admin): 1-500 entries, e.g. a seeded
 * roster; keys already listed are skipped. DELETE
 * /admin/metrics/exclusions/:id (admin) → null.
 */
export interface AdminExclusionAddRequest {
  readonly entries: readonly AdminExclusionEntry[];
}
export interface AdminExclusionAddResponse {
  readonly added: number;
  readonly skipped: number;
}
