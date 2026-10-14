-- Clubs (social/clubStore.ts): up to 30 players with a weekly win goal, ranked
-- against each other by their top members' wins (Club Battle).
CREATE TABLE clubs (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  tag text NOT NULL,
  owner_id uuid NOT NULL REFERENCES players (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX clubs_name_key ON clubs (lower(name));
CREATE UNIQUE INDEX clubs_tag_key ON clubs (tag);

-- One club per player.
CREATE TABLE club_members (
  account_id uuid PRIMARY KEY REFERENCES players (id),
  club_id uuid NOT NULL REFERENCES clubs (id) ON DELETE CASCADE,
  nickname text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX club_members_club_idx ON club_members (club_id);

-- Wins a member brought their club in an ISO week ("2026-W42"); kept when they leave.
CREATE TABLE club_wins (
  club_id uuid NOT NULL REFERENCES clubs (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES players (id),
  week text NOT NULL,
  wins int NOT NULL,
  PRIMARY KEY (club_id, account_id, week)
);
