-- One learner's enrolment in one skill pack.
CREATE TABLE practice_enrolments (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  pack_id text NOT NULL CHECK (pack_id <> ''),
  started_at timestamptz NOT NULL,
  PRIMARY KEY (account_id, pack_id)
);

-- A session works on one skill. The row is the current position; the attempts
-- and diagnoses below are the record of what happened.
CREATE TABLE practice_sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL,
  pack_id text NOT NULL,
  pack_version text NOT NULL,
  skill_id text NOT NULL CHECK (skill_id <> ''),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  step text NOT NULL CHECK (step IN ('answer', 'checking', 'feedback', 'done')),
  case_id text NOT NULL CHECK (case_id <> ''),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 2),
  hint_shown boolean NOT NULL DEFAULT false,
  follow_up_essential_id text NOT NULL DEFAULT '',
  cold boolean NOT NULL,
  active_seconds integer NOT NULL DEFAULT 0 CHECK (active_seconds >= 0),
  result text NOT NULL DEFAULT ''
    CHECK (result IN ('', 'unaided', 'helped', 'mended', 'missed', 'unjudged')),
  started_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  completed_at timestamptz,
  FOREIGN KEY (account_id, pack_id)
    REFERENCES practice_enrolments(account_id, pack_id) ON DELETE CASCADE,
  CHECK ((step = 'done') = (completed_at IS NOT NULL)),
  CHECK ((step = 'done') = (result <> ''))
);

CREATE UNIQUE INDEX practice_sessions_one_open_idx
  ON practice_sessions (account_id, pack_id) WHERE completed_at IS NULL;
CREATE INDEX practice_sessions_account_idx
  ON practice_sessions (account_id, pack_id, started_at);

-- Append-only. The answer is stored before any model reads it.
CREATE TABLE practice_attempts (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL,
  number smallint NOT NULL CHECK (number BETWEEN 1 AND 4),
  case_id text NOT NULL CHECK (case_id <> ''),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 2),
  answer text NOT NULL CHECK (char_length(answer) <= 2000),
  no_idea boolean NOT NULL,
  help text NOT NULL CHECK (help IN ('none', 'hint', 'follow_up')),
  confidence smallint CHECK (confidence BETWEEN 0 AND 100),
  cold boolean NOT NULL,
  active_seconds integer NOT NULL CHECK (active_seconds >= 0),
  created_at timestamptz NOT NULL,
  UNIQUE (session_id, submission_id),
  UNIQUE (session_id, number),
  CHECK (no_idea OR answer <> '')
);

-- Append-only. A second row for one attempt exists only when an earlier one
-- could not reach a decision.
CREATE TABLE practice_diagnoses (
  id uuid PRIMARY KEY,
  attempt_id uuid NOT NULL REFERENCES practice_attempts(id) ON DELETE CASCADE,
  number smallint NOT NULL CHECK (number BETWEEN 1 AND 3),
  outcome text NOT NULL
    CHECK (outcome IN ('solved', 'missed', 'incomplete', 'unsure', 'no_attempt')),
  misconception_id text NOT NULL DEFAULT '',
  quote text NOT NULL DEFAULT '',
  missing_essential_ids text[] NOT NULL DEFAULT '{}',
  unavailable boolean NOT NULL DEFAULT false,
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_micro_usd bigint NOT NULL DEFAULT 0
    CHECK (estimated_cost_micro_usd >= 0),
  created_at timestamptz NOT NULL,
  UNIQUE (attempt_id, number),
  CHECK ((outcome = 'missed') = (misconception_id <> '' AND quote <> '')),
  CHECK (NOT unavailable OR outcome = 'unsure')
);

CREATE INDEX practice_diagnoses_created_idx ON practice_diagnoses (created_at);

-- A learner saying a diagnosis is wrong. A person reviews these.
CREATE TABLE practice_disputes (
  diagnosis_id uuid PRIMARY KEY REFERENCES practice_diagnoses(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at timestamptz NOT NULL,
  review_status text NOT NULL DEFAULT 'open'
    CHECK (review_status IN ('open', 'learner_right', 'diagnosis_right', 'unclear')),
  reviewed_at timestamptz,
  CHECK ((review_status = 'open') = (reviewed_at IS NULL))
);
