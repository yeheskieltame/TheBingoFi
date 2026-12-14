/** Live ops: seasons, the announcement, skill presentation, quests and points settings. */
import { type PointsConfig } from "@thebingofi/engine/points";

import {
  QUEST_COLUMNS,
  questFromRow,
  skillMetaFromRow,
  type QuestSqlRow,
  type SkillMetaSqlRow,
} from "../liveops/liveOps.ts";
import type { AdminStore } from "./store.ts";
import {
  notFound,
  conflict,
  type SeasonSqlRow,
  SEASON_SELECT,
  toSeasonRow,
  seasonRow,
  type AnnouncementSqlRow,
  toAnnouncement,
  settingsView,
  type StoreBase,
} from "./storeShared.ts";

export function liveOpsOps({
  pool,
  write,
}: StoreBase): Pick<
  AdminStore,
  | "listSeasons"
  | "createSeason"
  | "closeSeason"
  | "setAnnouncement"
  | "clearAnnouncement"
  | "activeAnnouncement"
  | "listSkillMeta"
  | "saveSkillMeta"
  | "listQuests"
  | "saveQuest"
  | "deleteQuest"
  | "getSettings"
  | "setPointsConfig"
> {
  return {
    async listSeasons() {
      const { rows } = await pool.query<SeasonSqlRow>(`${SEASON_SELECT} ORDER BY s.starts_at DESC, s.id`);
      return rows.map(toSeasonRow);
    },

    createSeason(admin, id, name) {
      return write(admin, "season.create", id, async (client, now) => {
        const running = await client.query<{ id: string }>(`SELECT id FROM seasons WHERE ends_at IS NULL FOR UPDATE`);
        const taken = await client.query(`SELECT 1 FROM seasons WHERE id = $1`, [id]);
        if (taken.rowCount !== 0) throw conflict(`Season "${id}" already exists`);
        await client.query(`UPDATE seasons SET ends_at = $1, snapshot_at = $1 WHERE ends_at IS NULL`, [now]);
        try {
          await client.query(`INSERT INTO seasons (id, name, starts_at) VALUES ($1, $2, $3)`, [id, name, now]);
        } catch (err) {
          // A concurrent create of the same id.
          if ((err as { code?: string }).code === "23505") throw conflict(`Season "${id}" already exists`);
          throw err;
        }
        return {
          result: await seasonRow(client, id),
          detail: { name, closed: running.rows.map((row) => row.id) },
        };
      });
    },

    closeSeason(admin, id) {
      return write(admin, "season.close", id, async (client, now) => {
        const { rows } = await client.query<{ ends_at: Date | null }>(
          `SELECT ends_at FROM seasons WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!rows[0]) throw notFound("Season not found");
        if (rows[0].ends_at !== null) throw conflict(`Season "${id}" is already closed`);
        await client.query(`UPDATE seasons SET ends_at = $2, snapshot_at = $2 WHERE id = $1`, [id, now]);
        return { result: await seasonRow(client, id), detail: {} };
      });
    },
    setAnnouncement(admin, textEn, textKo) {
      return write(admin, "announcement.set", null, async (client, now) => {
        const replaced = await client.query<{ id: string }>(
          `UPDATE announcements SET active = false WHERE active RETURNING id::text AS id`,
        );
        const { rows } = await client.query<AnnouncementSqlRow>(
          `INSERT INTO announcements (text_en, text_ko, active, created_by, created_at)
           VALUES ($1, $2, true, $3, $4)
           RETURNING id::text AS id, text_en, text_ko, created_at`,
          [textEn, textKo, admin, now],
        );
        const announcement = toAnnouncement(rows[0]!);
        return {
          result: announcement,
          target: announcement.id,
          detail: { textEn, textKo, replaced: replaced.rows.map((row) => row.id) },
        };
      });
    },

    clearAnnouncement(admin) {
      return write(admin, "announcement.clear", null, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE announcements SET active = false WHERE active RETURNING id::text AS id`,
        );
        return { result: null, detail: { cleared: rows.map((row) => row.id) } };
      });
    },

    async activeAnnouncement() {
      const { rows } = await pool.query<AnnouncementSqlRow>(
        `SELECT id::text AS id, text_en, text_ko, created_at FROM announcements WHERE active ORDER BY announcements.id DESC LIMIT 1`,
      );
      return rows[0] ? toAnnouncement(rows[0]) : null;
    },

    async listSkillMeta() {
      const { rows } = await pool.query<SkillMetaSqlRow>(`SELECT * FROM skill_meta ORDER BY skill_id`);
      return { metas: rows.map(skillMetaFromRow) };
    },

    saveSkillMeta(admin, skillId, input) {
      return write(admin, "skills.meta", String(skillId), async (client, now) => {
        const cleared = Object.values(input).every((value) => value === null);
        if (cleared) {
          await client.query(`DELETE FROM skill_meta WHERE skill_id = $1`, [skillId]);
          return { result: null, detail: { cleared: true } };
        }
        const { rows } = await client.query<SkillMetaSqlRow>(
          `INSERT INTO skill_meta (skill_id, name, description, image, featured_number, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (skill_id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
             image = EXCLUDED.image, featured_number = EXCLUDED.featured_number, updated_at = EXCLUDED.updated_at
           RETURNING *`,
          [skillId, input.name, input.description, input.image, input.featuredNumber, now],
        );
        return { result: skillMetaFromRow(rows[0]!), detail: { ...input } };
      });
    },
    async listQuests() {
      const { rows } = await pool.query<QuestSqlRow>(`SELECT ${QUEST_COLUMNS} FROM quests ORDER BY sort, id`);
      return { quests: rows.map(questFromRow) };
    },

    saveQuest(admin, { quest, active, sort }) {
      return write(admin, "quests.save", quest.id, async (client, now) => {
        const { rows } = await client.query<QuestSqlRow>(
          `INSERT INTO quests (id, title, description, event_type, target, "window", reward_xp, reward_bp,
             cosmetic_id, filter, active, sort, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description,
             event_type = EXCLUDED.event_type, target = EXCLUDED.target, "window" = EXCLUDED."window",
             reward_xp = EXCLUDED.reward_xp, reward_bp = EXCLUDED.reward_bp, cosmetic_id = EXCLUDED.cosmetic_id,
             filter = EXCLUDED.filter, active = EXCLUDED.active, sort = EXCLUDED.sort, updated_at = EXCLUDED.updated_at
           RETURNING ${QUEST_COLUMNS}`,
          [
            quest.id,
            JSON.stringify(quest.title),
            quest.description ? JSON.stringify(quest.description) : null,
            quest.eventType,
            quest.target,
            quest.window,
            quest.reward.xp,
            quest.reward.seasonPoints,
            quest.reward.cosmeticId ?? null,
            quest.filter ? JSON.stringify(quest.filter) : null,
            active,
            sort,
            now,
          ],
        );
        return { result: questFromRow(rows[0]!), detail: { quest, active, sort } };
      });
    },

    deleteQuest(admin, id) {
      return write(admin, "quests.delete", id, async (client) => {
        const { rows } = await client.query<QuestSqlRow>(
          `DELETE FROM quests WHERE id = $1 RETURNING ${QUEST_COLUMNS}`,
          [id],
        );
        if (!rows[0]) throw notFound("Quest not found");
        const { quest, active, sort } = questFromRow(rows[0]);
        return { result: null, detail: { quest, active, sort } };
      });
    },

    async getSettings() {
      const { rows } = await pool.query<{ value: Partial<PointsConfig> }>(
        `SELECT value FROM game_settings WHERE key = 'points'`,
      );
      return settingsView(rows[0]?.value ?? {});
    },

    setPointsConfig(admin, config) {
      return write(admin, "settings.points", "points", async (client, now) => {
        await client.query(
          `INSERT INTO game_settings (key, value, updated_at, updated_by) VALUES ('points', $1, $2, $3)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(config), now, admin],
        );
        return { result: settingsView(config), detail: { ...config } };
      });
    },
  };
}
