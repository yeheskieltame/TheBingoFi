-- Live ops: the quest catalog and game settings move from code to data so the
-- back office can edit them (liveops/liveOps.ts keeps the running copy).

CREATE TABLE quests (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]{3,64}$'),
  -- LocalizedText: {"en": ..., "ko": ...}
  title jsonb NOT NULL,
  description jsonb,
  event_type text NOT NULL,
  target int NOT NULL CHECK (target BETWEEN 1 AND 1000),
  "window" text NOT NULL CHECK ("window" IN ('daily', 'weekly', 'season')),
  reward_xp int NOT NULL DEFAULT 0 CHECK (reward_xp >= 0),
  -- Bingo Points (QuestReward.seasonPoints).
  reward_bp int NOT NULL DEFAULT 0 CHECK (reward_bp >= 0),
  cosmetic_id text,
  filter jsonb,
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The quests that shipped in code (engine exampleQuests).
INSERT INTO quests (id, title, description, event_type, target, "window", reward_xp, reward_bp, cosmetic_id, filter, sort) VALUES
  ('daily_play_3_matches', '{"en":"Play 3 matches","ko":"매치 3회 플레이"}', NULL, 'match_played', 3, 'daily', 50, 10, NULL, NULL, 0),
  ('daily_win_1_match', '{"en":"Win a match","ko":"매치 1회 승리"}', NULL, 'match_won', 1, 'daily', 100, 20, NULL, NULL, 1),
  ('daily_complete_diagonal', '{"en":"Complete a diagonal line","ko":"대각선 라인 완성"}', NULL, 'line_completed', 1, 'daily', 30, 5, NULL, '{"anyLineIndexIn":[10,11]}', 2),
  ('daily_skill_1', '{"en":"Use a skill","ko":"스킬 1회 사용"}', '{"en":"Use any skill once in a match.","ko":"매치에서 스킬을 1회 사용하세요."}', 'skill_used', 1, 'daily', 40, 8, NULL, NULL, 3),
  ('weekly_win_10_matches', '{"en":"Win 10 matches","ko":"매치 10회 승리"}', NULL, 'match_won', 10, 'weekly', 500, 100, 'frame_weekly_champion', NULL, 4),
  ('weekly_invite_1_friend', '{"en":"Invite a friend","ko":"친구 1명 초대"}', NULL, 'friend_invited', 1, 'weekly', 80, 15, NULL, NULL, 5),
  ('daily_share_result', '{"en":"Share a result to the Plaza","ko":"광장에 결과 공유"}', '{"en":"Post a match result or your board to the Plaza.","ko":"매치 결과나 보드를 광장에 올리세요."}', 'result_shared', 1, 'daily', 30, 5, NULL, NULL, 6),
  ('season_beat_bot_lv1', '{"en":"Beat Bot Lv1","ko":"봇 Lv1 격파"}', NULL, 'match_won', 1, 'season', 50, 10, NULL, '{"minBotLevel":1}', 7),
  ('season_beat_bot_lv3', '{"en":"Beat Bot Lv3","ko":"봇 Lv3 격파"}', NULL, 'match_won', 1, 'season', 100, 20, NULL, '{"minBotLevel":3}', 8),
  ('season_beat_bot_lv5', '{"en":"Beat Bot Lv5","ko":"봇 Lv5 격파"}', NULL, 'match_won', 1, 'season', 200, 40, NULL, '{"minBotLevel":5}', 9),
  ('season_beat_bot_lv7', '{"en":"Beat Bot Lv7","ko":"봇 Lv7 격파"}', NULL, 'match_won', 1, 'season', 350, 70, NULL, '{"minBotLevel":7}', 10),
  ('season_beat_bot_lv10', '{"en":"Beat Bot Lv10","ko":"봇 Lv10 격파"}', NULL, 'match_won', 1, 'season', 500, 100, 'badge_bot_lv10_slayer', '{"minBotLevel":10}', 11);

-- One JSON value per key; a missing key means the code default (e.g. 'points' -> engine POINTS_CONFIG).
CREATE TABLE game_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);
