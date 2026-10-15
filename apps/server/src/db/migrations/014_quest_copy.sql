-- Quest copy from the playtest: the share quest still said "Plaza" after the
-- rename to Clubhouse, "Invite a friend" read like the referral quest, and
-- most quests had no description. Rows an admin already edited are left alone
-- (each UPDATE matches the shipped text only).

UPDATE quests SET
  title = '{"en":"Share a result to the Clubhouse","ko":"클럽하우스에 결과 공유"}',
  description = '{"en":"Post a match result or your board to the Clubhouse.","ko":"매치 결과나 보드를 클럽하우스에 올리세요."}',
  updated_at = now()
WHERE id = 'daily_share_result' AND title = '{"en":"Share a result to the Plaza","ko":"광장에 결과 공유"}'::jsonb;

UPDATE quests SET
  title = '{"en":"Play with a friend","ko":"친구와 매치 플레이"}',
  updated_at = now()
WHERE id = 'weekly_invite_1_friend' AND title = '{"en":"Invite a friend","ko":"친구 1명 초대"}'::jsonb;

UPDATE quests AS q SET description = d.description::jsonb, updated_at = now()
FROM (VALUES
  ('daily_play_3_matches', '{"en":"Finish 3 matches in any mode.","ko":"아무 모드에서나 매치를 3회 끝까지 플레이하세요."}'),
  ('daily_win_1_match', '{"en":"Win a match in any mode, VS Bot included.","ko":"봇 대전을 포함해 아무 모드에서나 1회 승리하세요."}'),
  ('daily_complete_diagonal', '{"en":"Complete either diagonal line in a match.","ko":"매치에서 대각선 라인 하나를 완성하세요."}'),
  ('weekly_win_10_matches', '{"en":"Win 10 matches this week in any mode.","ko":"이번 주에 아무 모드에서나 10회 승리하세요."}'),
  ('weekly_invite_1_friend', '{"en":"Host a private room and finish a match with a friend who joined by code.","ko":"비공개 방을 만들고 코드로 들어온 친구와 매치를 끝까지 플레이하세요."}'),
  ('season_beat_bot_lv1', '{"en":"Beat the bot at Lv1 or higher this season.","ko":"이번 시즌에 Lv1 이상의 봇을 이기세요."}'),
  ('season_beat_bot_lv3', '{"en":"Beat the bot at Lv3 or higher this season.","ko":"이번 시즌에 Lv3 이상의 봇을 이기세요."}'),
  ('season_beat_bot_lv5', '{"en":"Beat the bot at Lv5 or higher this season.","ko":"이번 시즌에 Lv5 이상의 봇을 이기세요."}'),
  ('season_beat_bot_lv7', '{"en":"Beat the bot at Lv7 or higher this season.","ko":"이번 시즌에 Lv7 이상의 봇을 이기세요."}'),
  ('season_beat_bot_lv10', '{"en":"Beat the bot at Lv10 this season.","ko":"이번 시즌에 Lv10 봇을 이기세요."}')
) AS d(id, description)
WHERE q.id = d.id AND q.description IS NULL;
