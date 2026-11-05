-- BIN-68: throwaway guests are free to mint, so wins over them, their Plaza
-- reports and VS Bot wins can't pump BP, Club Battle or moderation.

-- A win over no established opponent (identity/established.ts): still the
-- match's winner, but no match_won BP; the farmed_wins review flag counts these.
ALTER TABLE match_participants ADD COLUMN win_counted boolean NOT NULL DEFAULT true;

-- A report from an account that isn't established is kept for the back office
-- but doesn't count toward hiding the post.
ALTER TABLE plaza_reports ADD COLUMN counted boolean NOT NULL DEFAULT true;

-- VS Bot wins credited to Club Battle, per account and UTC day (capped in social/clubStore.ts).
CREATE TABLE club_bot_wins (
  account_id uuid NOT NULL REFERENCES players (id),
  day date NOT NULL,
  wins int NOT NULL,
  PRIMARY KEY (account_id, day)
);
