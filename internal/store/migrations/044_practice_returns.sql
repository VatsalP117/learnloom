-- Which return a session was: 0 is the first session on a skill, then day 2,
-- day 7 and day 30.
ALTER TABLE practice_sessions
  ADD COLUMN stage smallint NOT NULL DEFAULT 0 CHECK (stage BETWEEN 0 AND 3);

ALTER TABLE practice_enrolments
  ADD COLUMN time_zone text NOT NULL DEFAULT 'UTC'
    CHECK (char_length(time_zone) BETWEEN 1 AND 80),
  -- No return email before this time: a short claim while one is being sent,
  -- then most of a day.
  ADD COLUMN email_blocked_until timestamptz;

-- One open session for each skill, so a session left half done never stands in
-- the way of a return on another skill.
DROP INDEX practice_sessions_one_open_idx;
CREATE UNIQUE INDEX practice_sessions_open_skill_idx
  ON practice_sessions (account_id, pack_id, skill_id) WHERE completed_at IS NULL;

-- When each skill comes back. stage is the return that is due next; 4 means the
-- skill was held at day 30. due_at is null when nothing more is planned.
CREATE TABLE practice_schedule (
  account_id uuid NOT NULL,
  pack_id text NOT NULL,
  skill_id text NOT NULL CHECK (skill_id <> ''),
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 4),
  due_at timestamptz,
  updated_at timestamptz NOT NULL,
  -- One email for each due date.
  email_attempts smallint NOT NULL DEFAULT 0 CHECK (email_attempts >= 0),
  emailed_at timestamptz,
  PRIMARY KEY (account_id, pack_id, skill_id),
  FOREIGN KEY (account_id, pack_id)
    REFERENCES practice_enrolments(account_id, pack_id) ON DELETE CASCADE,
  CHECK (stage < 4 OR due_at IS NULL)
);

CREATE INDEX practice_schedule_email_idx
  ON practice_schedule (due_at) WHERE due_at IS NOT NULL AND emailed_at IS NULL;

-- Sessions finished before this migration come back two days after they ended.
INSERT INTO practice_schedule (account_id, pack_id, skill_id, stage, due_at, updated_at)
SELECT account_id, pack_id, skill_id, 1, max(completed_at) + interval '44 hours', max(completed_at)
FROM practice_sessions
WHERE completed_at IS NOT NULL
GROUP BY account_id, pack_id, skill_id;

ALTER TABLE account_notification_preferences
  ADD COLUMN practice_reminder boolean NOT NULL DEFAULT true;
