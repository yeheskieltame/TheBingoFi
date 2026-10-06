-- Wave C: Bingo Points ledger, match records, seasons, review flags, bans,
-- activity, the (still closed) Credit ledger, and the back office.

CREATE TABLE seasons (
  id text PRIMARY KEY,
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  -- NULL while the season is running.
  ends_at timestamptz,
  -- Set once balances are frozen for the season; no ledger rows after it.
  snapshot_at timestamptz
);

INSERT INTO seasons (id, name, starts_at) VALUES ('S1', 'Season 1', now());

-- One row per finished match; participants below. The anti-collusion rules and
-- the back office read these.
CREATE TABLE match_results (
  id uuid PRIMARY KEY,
  room_code text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('casual', 'standard')),
  -- NULL for a match between humans.
  bot_level int CHECK (bot_level BETWEEN 1 AND 10),
  calls int NOT NULL,
  end_reason text NOT NULL CHECK (end_reason IN ('bingo', 'forfeit')),
  started_at timestamptz NOT NULL,
  ended_at timestamptz NOT NULL
);

CREATE INDEX match_results_ended_at_idx ON match_results (ended_at DESC);

CREATE TABLE match_participants (
  match_id uuid NOT NULL REFERENCES match_results (id),
  account_id uuid NOT NULL REFERENCES players (id),
  won boolean NOT NULL,
  forfeited boolean NOT NULL,
  PRIMARY KEY (match_id, account_id)
);

CREATE INDEX match_participants_account_idx ON match_participants (account_id);

-- Append-only. A balance is the sum of its rows; source_id makes every award
-- idempotent (e.g. 'match:<id>:won:<account>').
CREATE TABLE points_ledger (
  id bigserial PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES players (id),
  season_id text NOT NULL REFERENCES seasons (id),
  delta int NOT NULL CHECK (delta <> 0),
  kind text NOT NULL CHECK (kind IN ('match_played', 'match_won', 'quest', 'daily', 'admin_adjust')),
  source_id text NOT NULL UNIQUE,
  -- Required for admin_adjust (the back office asks for one).
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX points_ledger_account_idx ON points_ledger (account_id, season_id, created_at DESC);
CREATE INDEX points_ledger_season_idx ON points_ledger (season_id, created_at);

-- Maintained in the same transaction as each ledger insert; the ledger stays the source of truth.
CREATE TABLE points_balances (
  account_id uuid NOT NULL REFERENCES players (id),
  season_id text NOT NULL REFERENCES seasons (id),
  balance int NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, season_id)
);

CREATE INDEX points_balances_rank_idx ON points_balances (season_id, balance DESC);

-- Credit is real-money backed and stays closed (CREDIT_OPEN) until a payment
-- rail exists. Same append-only shape; amounts in integer credits.
CREATE TABLE credit_ledger (
  id bigserial PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES players (id),
  delta bigint NOT NULL CHECK (delta <> 0),
  kind text NOT NULL CHECK (kind IN ('topup', 'purchase', 'refund', 'void')),
  source_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE credit_balances (
  account_id uuid PRIMARY KEY REFERENCES players (id),
  balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0)
);

-- Review queue: rules raise flags, admins resolve them.
CREATE TABLE account_flags (
  id bigserial PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES players (id),
  kind text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text
);

CREATE INDEX account_flags_status_idx ON account_flags (status, created_at DESC);
CREATE INDEX account_flags_account_idx ON account_flags (account_id);

ALTER TABLE players ADD COLUMN banned_at timestamptz;
ALTER TABLE players ADD COLUMN ban_reason text;

-- One row per account per UTC day it was active: DAU and retention.
CREATE TABLE activity_days (
  account_id uuid NOT NULL REFERENCES players (id),
  day date NOT NULL,
  PRIMARY KEY (account_id, day)
);

CREATE INDEX activity_days_day_idx ON activity_days (day);

-- Back office. Owners come from ADMIN_WALLETS; owners add admins and viewers here.
CREATE TABLE admins (
  wallet text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'viewer')),
  added_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_sessions (
  token_hash text PRIMARY KEY,
  wallet text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE admin_audit (
  id bigserial PRIMARY KEY,
  admin_wallet text NOT NULL,
  action text NOT NULL,
  target text,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX admin_audit_created_idx ON admin_audit (created_at DESC);

-- At most one active announcement is shown in the game.
CREATE TABLE announcements (
  id bigserial PRIMARY KEY,
  text_en text NOT NULL,
  text_ko text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
