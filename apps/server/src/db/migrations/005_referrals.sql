-- Referrals (referral/referralStore.ts): a per-account code, and who brought whom.
ALTER TABLE players ADD COLUMN referral_code text UNIQUE;

CREATE TABLE referrals (
  referred_id uuid PRIMARY KEY REFERENCES players (id),
  referrer_id uuid NOT NULL REFERENCES players (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set when the referred account first finishes a match with a wallet linked.
  qualified_at timestamptz,
  CHECK (referred_id <> referrer_id)
);

CREATE INDEX referrals_referrer_idx ON referrals (referrer_id, qualified_at);

INSERT INTO quests (id, title, description, event_type, target, "window", reward_xp, reward_bp, sort) VALUES
  ('weekly_refer_friend', '{"en":"Refer a friend","ko":"친구 추천"}',
   '{"en":"A friend joins with your link, links a wallet and finishes a match.","ko":"친구가 내 링크로 가입해 지갑을 연결하고 매치를 끝내면 완료됩니다."}',
   'friend_referred', 1, 'weekly', 200, 50, 12);
