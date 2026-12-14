-- BIN-96: "established" (identity/established.ts) is now a day-old account
-- with ESTABLISHED_MATCHES qualifying matches: counted, not forfeited, and
-- against an established human or Bot Lv5+. A linked wallet alone no longer counts.
ALTER TABLE players ADD COLUMN established_matches int NOT NULL DEFAULT 0;

-- Start existing accounts from the qualifying matches the history can prove:
-- finished Bot Lv5+ matches. A BINGO takes more calls than any minCalls, so it
-- always counted. Human matches start over: whether the opponent was
-- established then can't be rebuilt.
UPDATE players p SET established_matches = q.n
FROM (
  SELECT mp.account_id, count(*)::int AS n
  FROM match_participants mp
  JOIN match_results m ON m.id = mp.match_id
  WHERE m.bot_level >= 5 AND m.end_reason = 'bingo' AND NOT mp.forfeited
  GROUP BY mp.account_id
) q
WHERE p.id = q.account_id;

-- The Refer a friend quest's copy, unless the back office already rewrote it.
UPDATE quests SET
  description = '{"en":"A friend joins with your link, plays for at least a day and finishes 3 matches against regular players or Bot Lv5+.","ko":"친구가 내 링크로 가입해 하루 이상 플레이하고 기존 플레이어나 Bot Lv5 이상과 매치 3번을 끝내면 완료됩니다."}'::jsonb,
  updated_at = now()
WHERE id = 'weekly_refer_friend'
  AND description = '{"en":"A friend joins with your link, links a wallet and finishes a match.","ko":"친구가 내 링크로 가입해 지갑을 연결하고 매치를 끝내면 완료됩니다."}'::jsonb;
