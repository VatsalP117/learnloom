-- One answer from the landing page, kept until the visitor signs up or it
-- expires. There is no account and no address here. The key is a hash of a
-- secret that only the visitor's browser holds.
CREATE TABLE practice_trials (
  token_hash text PRIMARY KEY CHECK (char_length(token_hash) = 64),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  -- A practice.Session. It becomes ordinary rows when an account claims it.
  session jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX practice_trials_expiry_idx ON practice_trials (expires_at);
