\set ON_ERROR_STOP on
\pset pager off
\x on

-- Diagnoses that learners disagreed with, oldest first. Learners are told that
-- a person reads their answer and note when they send one. The output contains
-- their private words: do not paste it into issues, logs or chat. It shows no
-- account ID or email.
--
-- After reviewing one, record the decision:
--   UPDATE practice_disputes
--   SET review_status = 'learner_right', reviewed_at = now()
--   WHERE diagnosis_id = '...';
-- Use 'diagnosis_right' or 'unclear' for the other decisions.

SELECT
  dispute.diagnosis_id,
  dispute.created_at,
  session.pack_id,
  session.pack_version,
  session.skill_id,
  attempt.case_id,
  diagnosis.outcome,
  diagnosis.misconception_id,
  diagnosis.missing_essential_ids,
  diagnosis.quote,
  (
    SELECT string_agg(written.answer, E'\n\n' ORDER BY written.number)
    FROM practice_attempts written
    WHERE written.session_id = attempt.session_id
      AND written.position = attempt.position
      AND written.number <= attempt.number
  ) AS answer,
  dispute.note
FROM practice_disputes dispute
JOIN practice_diagnoses diagnosis ON diagnosis.id = dispute.diagnosis_id
JOIN practice_attempts attempt ON attempt.id = diagnosis.attempt_id
JOIN practice_sessions session ON session.id = attempt.session_id
WHERE dispute.review_status = 'open'
ORDER BY dispute.created_at;
