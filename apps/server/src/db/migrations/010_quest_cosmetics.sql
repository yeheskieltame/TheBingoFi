-- Cosmetics earned from quests (QuestReward.cosmeticId, api/cosmeticStore.ts):
-- a profile badge or frame, kept for good once granted. Off-chain and
-- non-tradeable; GET /profile/:address lists them.
CREATE TABLE player_cosmetics (
  account_id uuid NOT NULL REFERENCES players (id),
  cosmetic_id text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, cosmetic_id)
);
