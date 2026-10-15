-- The weekly club goal is sealed once per club and week (social/clubStore.ts):
-- the win that first meets it posts the club_goal card, and the target it was
-- met at stays the goal shown for the rest of the week.
CREATE TABLE club_goals (
  club_id uuid NOT NULL REFERENCES clubs (id) ON DELETE CASCADE,
  week text NOT NULL,
  target int NOT NULL,
  PRIMARY KEY (club_id, week)
);

-- A back office rename pins the nickname: rooms, the Plaza, clubs and the
-- Daily board show it instead of the name the client sends.
ALTER TABLE players ADD COLUMN nickname_pinned boolean NOT NULL DEFAULT false;
