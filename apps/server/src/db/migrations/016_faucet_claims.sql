-- In-app test-ETH faucet (faucet/faucet.ts): one row per drip sent. The
-- cooldown is read per account and per wallet, the daily budget across all rows.
CREATE TABLE faucet_claims (
  id bigserial PRIMARY KEY,
  account_id uuid NOT NULL,
  wallet text NOT NULL CHECK (wallet ~ '^0x[0-9a-f]{40}$'),
  amount_wei numeric(78, 0) NOT NULL,
  tx_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX faucet_claims_account_idx ON faucet_claims (account_id, created_at);
CREATE INDEX faucet_claims_wallet_idx ON faucet_claims (wallet, created_at);
CREATE INDEX faucet_claims_created_idx ON faucet_claims (created_at);
