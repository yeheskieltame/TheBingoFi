-- Clubhouse activity feed (social/activityStore.ts): cards the server writes
-- from play, and the stamps players put on them.
CREATE TABLE activity_events (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES players (id),
  nickname text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX activity_events_created_idx ON activity_events (created_at DESC);

CREATE TABLE activity_reactions (
  event_id uuid NOT NULL REFERENCES activity_events (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES players (id),
  stamp text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, account_id, stamp)
);

-- Plaza moderation (plaza/plaza.ts): enough distinct reports hide a message.
ALTER TABLE plaza_messages ADD COLUMN hidden_at timestamptz;

CREATE TABLE plaza_reports (
  message_id uuid NOT NULL,
  reporter_id uuid NOT NULL REFERENCES players (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, reporter_id)
);
