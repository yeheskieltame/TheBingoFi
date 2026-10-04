-- Daily Challenge integrity: player_id is now always an authenticated account
-- and the first play of the day is final (api/dailyLeaderboard.ts).
-- board: the board that play was scored with, so a repeat submission can get
-- the stored result back; NULL on rows written before this migration.
-- submitted_at: the leaderboard tiebreak (earlier submission ranks first).
-- IF NOT EXISTS keeps a re-run harmless (db.test.ts replays history over live tables).
ALTER TABLE daily_scores ADD COLUMN IF NOT EXISTS board int[];
ALTER TABLE daily_scores ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS daily_scores_rank_idx ON daily_scores (date, score DESC, submitted_at);
