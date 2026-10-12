/**
 * Live ops: the quest catalog, game settings and skill presentation the back
 * office edits (migrations 004 and 006). The server runs as ONE
 * process, so the running copy lives here in memory: loaded at boot, and
 * reloaded by the admin handler right after every write - no TTL, no polling.
 *
 * Without a database (tests, local dev) it serves the code defaults:
 * engine exampleQuests and POINTS_CONFIG.
 */
import type { Pool } from "pg";

import { POINTS_CONFIG, type PointsConfig } from "@thebingofi/engine/points";
import { exampleQuests, type QuestDef } from "@thebingofi/engine/quest";

/** A catalog row as the back office sees it: the quest plus its switches. */
export interface QuestRecord {
  readonly quest: QuestDef;
  readonly active: boolean;
  readonly sort: number;
  readonly updatedAt: string;
}

export interface QuestSqlRow {
  readonly id: string;
  readonly title: QuestDef["title"];
  readonly description: QuestDef["description"] | null;
  readonly event_type: QuestDef["eventType"];
  readonly target: number;
  readonly window: QuestDef["window"];
  readonly reward_xp: number;
  readonly reward_bp: number;
  readonly cosmetic_id: string | null;
  readonly filter: QuestDef["filter"] | null;
  readonly active: boolean;
  readonly sort: number;
  readonly updated_at: Date;
}

export function questFromRow(row: QuestSqlRow): QuestRecord {
  const quest: QuestDef = {
    id: row.id,
    title: row.title,
    ...(row.description ? { description: row.description } : {}),
    eventType: row.event_type,
    target: row.target,
    window: row.window,
    reward: {
      xp: row.reward_xp,
      seasonPoints: row.reward_bp,
      ...(row.cosmetic_id ? { cosmeticId: row.cosmetic_id } : {}),
    },
    ...(row.filter ? { filter: row.filter } : {}),
  };
  return { quest, active: row.active, sort: row.sort, updatedAt: row.updated_at.toISOString() };
}

export const QUEST_COLUMNS = `id, title, description, event_type, target, "window", reward_xp, reward_bp,
  cosmetic_id, filter, active, sort, updated_at`;

let catalog: readonly QuestRecord[] = exampleQuests.map((quest, sort) => ({
  quest,
  active: true,
  sort,
  updatedAt: new Date(0).toISOString(),
}));
let activeQuests: readonly QuestDef[] = exampleQuests;
let pointsConfig: PointsConfig = POINTS_CONFIG;
let skillMeta: ReadonlyMap<number, SkillMetaOverride> = new Map();
/** Bumps on every reload, so caches built from live ops (GET /metadata) know when to rebuild. */
let version = 0;

/** A token id's back office presentation; a missing field keeps the effect type's default. */
export interface SkillMetaOverride {
  readonly skillId: number;
  readonly name: string | null;
  readonly description: string | null;
  readonly image: string | null;
  readonly featuredNumber: number | null;
  readonly updatedAt: string;
}

export interface SkillMetaSqlRow {
  readonly skill_id: number;
  readonly name: string | null;
  readonly description: string | null;
  readonly image: string | null;
  readonly featured_number: number | null;
  readonly updated_at: Date;
}

export function skillMetaFromRow(row: SkillMetaSqlRow): SkillMetaOverride {
  return {
    skillId: row.skill_id,
    name: row.name,
    description: row.description,
    image: row.image,
    featuredNumber: row.featured_number,
    updatedAt: row.updated_at.toISOString(),
  };
}

export function getSkillMeta(skillId: number): SkillMetaOverride | undefined {
  return skillMeta.get(skillId);
}

export function liveOpsVersion(): number {
  return version;
}

/** Quests players can progress right now, in display order. */
export function getActiveQuests(): readonly QuestDef[] {
  return activeQuests;
}

/** Every quest, active or not - the back office's catalog view. */
export function getQuestCatalog(): readonly QuestRecord[] {
  return catalog;
}

/** BP values in force: POINTS_CONFIG with the back office's overrides on top. */
export function getPointsConfig(): PointsConfig {
  return pointsConfig;
}

/** (Re)reads quests and settings. No-op without a database. */
export async function reloadLiveOps(pg: Pool | undefined): Promise<void> {
  if (!pg) return;
  const [quests, settings, metas] = await Promise.all([
    pg.query<QuestSqlRow>(`SELECT ${QUEST_COLUMNS} FROM quests ORDER BY sort, id`),
    pg.query<{ value: Partial<PointsConfig> }>(`SELECT value FROM game_settings WHERE key = 'points'`),
    pg.query<SkillMetaSqlRow>(`SELECT * FROM skill_meta`),
  ]);
  catalog = quests.rows.map(questFromRow);
  activeQuests = catalog.filter((record) => record.active).map((record) => record.quest);
  pointsConfig = { ...POINTS_CONFIG, ...settings.rows[0]?.value };
  skillMeta = new Map(metas.rows.map((row) => [row.skill_id, skillMetaFromRow(row)]));
  version += 1;
}
