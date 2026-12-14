/**
 * Back office reads and writes (Postgres only). Reads the gameplay tables
 * other modules own; writes only admin rows, bans, renames, flag
 * resolutions, plaza deletions and unhides, club renames and closures,
 * seasons, announcements, metrics exclusions and admin_adjust ledger rows. Every write runs in
 * one transaction with exactly one admin_audit row. Timestamps come from the
 * injected clock.
 */
import type { Pool, PoolClient } from "pg";
import type {
  AdminExclusionAddResponse,
  AdminExclusionListResponse,
  AdminMetricsDays,
  AdminMetricsResponse,
  AdminPointsOverviewResponse,
  AdminSkillMetaListResponse,
  AdminSkillMetaRow,
  AdminSkillMetaSaveRequest,
  AdminReferralsResponse,
  AdminQuestListResponse,
  AdminQuestRow,
  AdminQuestSaveRequest,
  AdminSettingsResponse,
  AdminAdminRow,
  AdminClubListResponse,
  AdminClubRow,
  AdminAuditListResponse,
  AdminFlagListResponse,
  AdminFlagRow,
  AdminFlagStatus,
  AdminMatchListResponse,
  AdminOverviewResponse,
  AdminPlayerDetailResponse,
  AdminPlayerListResponse,
  AdminPlayerRow,
  AdminPlazaListResponse,
  AdminRole,
  AdminSeasonRow,
  AnnouncementView,
} from "@thebingofi/protocol";
import type { PointsConfig } from "@thebingofi/engine/points";

import type { ActivityScanner } from "../chain/activity.ts";
import { accessOps } from "./storeAccess.ts";
import { liveOpsOps } from "./storeLiveOps.ts";
import { metricsOps } from "./storeMetrics.ts";
import { moderationOps } from "./storeModeration.ts";
import { playerOps } from "./storePlayers.ts";
import type { Detail } from "./storeShared.ts";
import type { ExclusionKey, TimeCursor } from "./validate.ts";

export { PAGE_SIZE } from "./storeShared.ts";

// -- store ----------------------------------------------------------------------

export interface AdminStore {
  findSessionWallet(tokenHash: string): Promise<string | null>;
  roleOf(wallet: string): Promise<AdminRole | null>;
  createSession(wallet: string, role: AdminRole, tokenHash: string, expiresAt: Date): Promise<void>;
  overview(live: { rooms: number; players: number }): Promise<AdminOverviewResponse>;
  listPlayers(q: string | null, cursor: TimeCursor | null): Promise<AdminPlayerListResponse>;
  getPlayer(id: string): Promise<AdminPlayerDetailResponse>;
  ban(admin: string, id: string, reason: string): Promise<AdminPlayerRow>;
  unban(admin: string, id: string): Promise<AdminPlayerRow>;
  adjustPoints(admin: string, id: string, delta: number, reason: string): Promise<AdminPlayerRow>;
  /**
   * Pins the name: gameplay shows it instead of the client's (identity.ts's
   * nicknameFor), and so do the account's earlier Plaza posts and feed cards.
   * `null` unpins it: the player's next match name takes over again.
   */
  rename(admin: string, id: string, nickname: string | null): Promise<AdminPlayerRow>;
  /** Ends the session with this token hash (sign-out). */
  endSession(admin: string, tokenHash: string): Promise<null>;
  listMatches(account: string | null, cursor: TimeCursor | null): Promise<AdminMatchListResponse>;
  listFlags(status: AdminFlagStatus | null, cursor: string | null): Promise<AdminFlagListResponse>;
  resolveFlag(admin: string, id: string, status: Exclude<AdminFlagStatus, "open">): Promise<AdminFlagRow>;
  listPlaza(cursor: TimeCursor | null): Promise<AdminPlazaListResponse>;
  /** Deletes a message with its replies and reports; `ids` are every message removed. */
  deletePlaza(admin: string, id: string): Promise<{ deleted: number; ids: string[] }>;
  /** Shows a report-hidden message again and clears its reports. */
  unhidePlaza(admin: string, id: string): Promise<{ reportsCleared: number }>;
  listClubs(): Promise<AdminClubListResponse>;
  renameClub(admin: string, id: string, name: string, tag: string): Promise<AdminClubRow>;
  deleteClub(admin: string, id: string): Promise<{ members: number }>;
  listSeasons(): Promise<AdminSeasonRow[]>;
  createSeason(admin: string, id: string, name: string): Promise<AdminSeasonRow>;
  closeSeason(admin: string, id: string): Promise<AdminSeasonRow>;
  listAudit(cursor: string | null): Promise<AdminAuditListResponse>;
  listAdmins(envOwners: ReadonlySet<string>, envSince: Date): Promise<AdminAdminRow[]>;
  addAdmin(
    admin: string,
    wallet: string,
    role: Exclude<AdminRole, "owner">,
    envOwners: ReadonlySet<string>,
  ): Promise<AdminAdminRow>;
  removeAdmin(admin: string, wallet: string, envOwners: ReadonlySet<string>): Promise<null>;
  setAnnouncement(admin: string, textEn: string, textKo: string): Promise<AnnouncementView>;
  clearAnnouncement(admin: string): Promise<null>;
  activeAnnouncement(): Promise<AnnouncementView | null>;
  listQuests(): Promise<AdminQuestListResponse>;
  saveQuest(admin: string, input: AdminQuestSaveRequest): Promise<AdminQuestRow>;
  /** Removes it from the catalog; players' progress rows stay, so re-creating the id can't pay out twice. */
  deleteQuest(admin: string, id: string): Promise<null>;
  getSettings(): Promise<AdminSettingsResponse>;
  setPointsConfig(admin: string, config: PointsConfig): Promise<AdminSettingsResponse>;
  listReferrals(): Promise<AdminReferralsResponse>;
  listSkillMeta(): Promise<AdminSkillMetaListResponse>;
  saveSkillMeta(admin: string, skillId: number, input: AdminSkillMetaSaveRequest): Promise<AdminSkillMetaRow | null>;
  pointsOverview(): Promise<AdminPointsOverviewResponse>;
  /** The Metrics page: the last `days` UTC days, exclusion list applied (./metrics.ts). */
  metrics(days: AdminMetricsDays): Promise<AdminMetricsResponse>;
  listExclusions(): Promise<AdminExclusionListResponse>;
  addExclusions(admin: string, keys: readonly ExclusionKey[]): Promise<AdminExclusionAddResponse>;
  removeExclusion(admin: string, id: string): Promise<null>;
}

/** `onchain`: the Metrics page's chain scan (../chain/activity.ts); null leaves that section out. */
export function createAdminStore(pool: Pool, clock: () => Date, onchain: ActivityScanner | null = null): AdminStore {
  async function inTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /** One transaction: the change, then exactly one audit row (`fn` may name the target once it exists). */
  function write<T>(
    admin: string,
    action: string,
    target: string | null,
    fn: (client: PoolClient, now: Date) => Promise<{ result: T; detail: Detail; target?: string }>,
  ): Promise<T> {
    const now = clock();
    return inTx(async (client) => {
      const out = await fn(client, now);
      await client.query(
        `INSERT INTO admin_audit (admin_wallet, action, target, detail, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [admin, action, out.target ?? target, JSON.stringify(out.detail), now],
      );
      return out.result;
    });
  }
  const base = { pool, clock, write, onchain };
  return {
    ...accessOps(base),
    ...playerOps(base),
    ...moderationOps(base),
    ...liveOpsOps(base),
    ...metricsOps(base),
  };
}
