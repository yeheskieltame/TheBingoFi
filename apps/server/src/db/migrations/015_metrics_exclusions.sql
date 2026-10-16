-- Back office Metrics (admin/metrics.ts): accounts left out of every number -
-- the seeded roster and the team's own wallets. One key per row: a wallet
-- (lowercase, matched against players.wallet) or an account id (players.id).
-- No FK on account_id: an imported roster may name accounts this database
-- doesn't have yet, which then simply match nothing.
CREATE TABLE metrics_exclusions (
  id bigserial PRIMARY KEY,
  wallet text UNIQUE CHECK (wallet ~ '^0x[0-9a-f]{40}$'),
  account_id uuid UNIQUE,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 64),
  added_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((wallet IS NULL) <> (account_id IS NULL))
);

-- Daily sign-up cohorts read players by creation time.
CREATE INDEX players_created_at_idx ON players (created_at);
