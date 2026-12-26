package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const practiceSessionColumns = `
	id::text, account_id::text, pack_id, pack_version, skill_id, stage, revision, step,
	case_id, position, hint_shown, follow_up_essential_id, cold, active_seconds,
	result, started_at, updated_at, completed_at`

func scanPracticeSession(row pgx.Row) (practice.Session, error) {
	var session practice.Session
	err := row.Scan(
		&session.ID, &session.AccountID, &session.PackID, &session.PackVersion,
		&session.SkillID, &session.Stage, &session.Revision, &session.Step, &session.CaseID,
		&session.Position, &session.HintShown, &session.FollowUpEssentialID,
		&session.Cold, &session.ActiveSeconds, &session.Result,
		&session.StartedAt, &session.UpdatedAt, &session.CompletedAt,
	)
	return session, err
}

func (s *Store) PracticeSession(
	ctx context.Context,
	accountID, sessionID string,
) (practice.Session, error) {
	if _, err := uuid.Parse(sessionID); err != nil {
		return practice.Session{}, practice.ErrNotFound
	}
	return s.loadPracticeSession(ctx, s.pool.QueryRow(ctx, `
		SELECT `+practiceSessionColumns+` FROM practice_sessions
		WHERE account_id = $1 AND id = $2
	`, accountID, sessionID))
}

func (s *Store) loadPracticeSession(ctx context.Context, row pgx.Row) (practice.Session, error) {
	session, err := scanPracticeSession(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return practice.Session{}, practice.ErrNotFound
	}
	if err != nil {
		return practice.Session{}, fmt.Errorf("load practice session: %w", err)
	}
	attempts, err := s.practiceAttempts(ctx, session.AccountID, []string{session.ID})
	if err != nil {
		return practice.Session{}, err
	}
	session.Attempts = attempts[session.ID]
	rows, err := s.pool.Query(ctx, `
		SELECT diagnosis.attempt_id::text, diagnosis.id::text, diagnosis.number,
		       diagnosis.outcome, diagnosis.misconception_id, diagnosis.quote,
		       diagnosis.missing_essential_ids, diagnosis.unavailable,
		       dispute.diagnosis_id IS NOT NULL, diagnosis.created_at
		FROM practice_diagnoses diagnosis
		JOIN practice_attempts attempt ON attempt.id = diagnosis.attempt_id
		JOIN practice_sessions session ON session.id = attempt.session_id
		LEFT JOIN practice_disputes dispute ON dispute.diagnosis_id = diagnosis.id
		WHERE session.account_id = $1 AND session.id = $2
		ORDER BY attempt.number, diagnosis.number
	`, session.AccountID, session.ID)
	if err != nil {
		return practice.Session{}, fmt.Errorf("load practice diagnoses: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			attemptID string
			diagnosis practice.StoredDiagnosis
		)
		if err := rows.Scan(
			&attemptID, &diagnosis.ID, &diagnosis.Number, &diagnosis.Outcome,
			&diagnosis.MisconceptionID, &diagnosis.Quote,
			&diagnosis.MissingEssentialIDs, &diagnosis.Unavailable,
			&diagnosis.Disputed, &diagnosis.CreatedAt,
		); err != nil {
			return practice.Session{}, err
		}
		for index := range session.Attempts {
			if session.Attempts[index].ID == attemptID {
				session.Attempts[index].Diagnoses = append(session.Attempts[index].Diagnoses, diagnosis)
			}
		}
	}
	return session, rows.Err()
}

func (s *Store) practiceAttempts(
	ctx context.Context,
	accountID string,
	sessionIDs []string,
) (map[string][]practice.Attempt, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT attempt.session_id::text, attempt.id::text, attempt.submission_id::text,
		       attempt.number, attempt.case_id, attempt.position, attempt.answer,
		       attempt.no_idea, attempt.help, attempt.confidence, attempt.cold,
		       attempt.active_seconds, attempt.created_at
		FROM practice_attempts attempt
		JOIN practice_sessions session ON session.id = attempt.session_id
		WHERE session.account_id = $1 AND session.id = ANY($2::uuid[])
		ORDER BY attempt.session_id, attempt.number
	`, accountID, sessionIDs)
	if err != nil {
		return nil, fmt.Errorf("load practice attempts: %w", err)
	}
	defer rows.Close()
	attempts := make(map[string][]practice.Attempt)
	for rows.Next() {
		var (
			sessionID string
			attempt   practice.Attempt
		)
		if err := rows.Scan(
			&sessionID, &attempt.ID, &attempt.SubmissionID, &attempt.Number,
			&attempt.CaseID, &attempt.Position, &attempt.Answer, &attempt.NoIdea,
			&attempt.Help, &attempt.Confidence, &attempt.Cold,
			&attempt.ActiveSeconds, &attempt.CreatedAt,
		); err != nil {
			return nil, err
		}
		attempts[sessionID] = append(attempts[sessionID], attempt)
	}
	return attempts, rows.Err()
}

func (s *Store) PracticeHistory(
	ctx context.Context,
	accountID, packID string,
) ([]practice.Session, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT `+practiceSessionColumns+` FROM practice_sessions
		WHERE account_id = $1 AND pack_id = $2
		ORDER BY started_at, id
	`, accountID, packID)
	if err != nil {
		return nil, fmt.Errorf("list practice sessions: %w", err)
	}
	history, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (practice.Session, error) {
		return scanPracticeSession(row)
	})
	if err != nil {
		return nil, fmt.Errorf("list practice sessions: %w", err)
	}
	sessionIDs := make([]string, len(history))
	for index := range history {
		sessionIDs[index] = history[index].ID
	}
	attempts, err := s.practiceAttempts(ctx, accountID, sessionIDs)
	if err != nil {
		return nil, err
	}
	for index := range history {
		history[index].Attempts = attempts[history[index].ID]
	}
	return history, nil
}

func (s *Store) CreatePracticeSession(
	ctx context.Context,
	session practice.Session,
	timeZone string,
) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer rollback(tx)
	if err := enrolInPractice(ctx, tx, session, timeZone); err != nil {
		return err
	}
	if err := insertPracticeSession(ctx, tx, session); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func enrolInPractice(ctx context.Context, tx pgx.Tx, session practice.Session, timeZone string) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO practice_enrolments (account_id, pack_id, started_at, time_zone)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (account_id, pack_id) DO UPDATE SET time_zone = EXCLUDED.time_zone
	`, session.AccountID, session.PackID, session.StartedAt, timeZone); err != nil {
		return fmt.Errorf("enrol in practice: %w", err)
	}
	return nil
}

func insertPracticeSession(ctx context.Context, tx pgx.Tx, session practice.Session) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO practice_sessions (
			id, account_id, pack_id, pack_version, skill_id, stage, revision, step,
			case_id, position, hint_shown, follow_up_essential_id, cold,
			active_seconds, started_at, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
	`, session.ID, session.AccountID, session.PackID, session.PackVersion,
		session.SkillID, session.Stage, session.Revision, session.Step, session.CaseID,
		session.Position, session.HintShown, session.FollowUpEssentialID, session.Cold,
		session.ActiveSeconds, session.StartedAt, session.UpdatedAt)
	var postgresError *pgconn.PgError
	if errors.As(err, &postgresError) &&
		postgresError.ConstraintName == "practice_sessions_open_skill_idx" {
		return practice.ErrStale
	}
	if err != nil {
		return fmt.Errorf("create practice session: %w", err)
	}
	return nil
}

func insertPracticeAttempt(ctx context.Context, tx pgx.Tx, sessionID string, attempt practice.Attempt) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO practice_attempts (
			id, session_id, submission_id, number, case_id, position, answer,
			no_idea, help, confidence, cold, active_seconds, created_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
	`, attempt.ID, sessionID, attempt.SubmissionID, attempt.Number,
		attempt.CaseID, attempt.Position, attempt.Answer, attempt.NoIdea,
		attempt.Help, attempt.Confidence, attempt.Cold,
		attempt.ActiveSeconds, attempt.CreatedAt); err != nil {
		return fmt.Errorf("save practice attempt: %w", err)
	}
	return nil
}

func insertPracticeDiagnosis(
	ctx context.Context,
	tx pgx.Tx,
	attemptID string,
	diagnosis practice.StoredDiagnosis,
) error {
	missing := diagnosis.MissingEssentialIDs
	if missing == nil {
		missing = []string{}
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO practice_diagnoses (
			id, attempt_id, number, outcome, misconception_id, quote,
			missing_essential_ids, unavailable, input_tokens, output_tokens,
			estimated_cost_micro_usd, created_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
	`, diagnosis.ID, attemptID, diagnosis.Number, diagnosis.Outcome,
		diagnosis.MisconceptionID, diagnosis.Quote, missing, diagnosis.Unavailable,
		diagnosis.Usage.InputTokens, diagnosis.Usage.OutputTokens,
		diagnosis.Usage.EstimatedCostMicroUSD, diagnosis.CreatedAt); err != nil {
		return fmt.Errorf("save practice diagnosis: %w", err)
	}
	return nil
}

func (s *Store) SavePracticeChange(ctx context.Context, change practice.Change) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer rollback(tx)
	session := change.Session
	result, err := tx.Exec(ctx, `
		UPDATE practice_sessions
		SET revision = revision + 1, step = $4, case_id = $5, position = $6,
		    hint_shown = $7, follow_up_essential_id = $8, active_seconds = $9,
		    result = $10, updated_at = $11, completed_at = $12
		WHERE account_id = $1 AND id = $2 AND revision = $3
	`, session.AccountID, session.ID, session.Revision, session.Step,
		session.CaseID, session.Position, session.HintShown,
		session.FollowUpEssentialID, session.ActiveSeconds, session.Result,
		session.UpdatedAt, session.CompletedAt)
	if err != nil {
		return fmt.Errorf("save practice session: %w", err)
	}
	if result.RowsAffected() == 0 {
		return practice.ErrStale
	}
	if change.Attempt != nil {
		if err := insertPracticeAttempt(ctx, tx, session.ID, *change.Attempt); err != nil {
			return err
		}
	}
	if change.Diagnosis != nil {
		attemptID := session.Attempts[len(session.Attempts)-1].ID
		if err := insertPracticeDiagnosis(ctx, tx, attemptID, *change.Diagnosis); err != nil {
			return err
		}
	}
	if dispute := change.Dispute; dispute != nil {
		if _, err := tx.Exec(ctx, `
			INSERT INTO practice_disputes (diagnosis_id, note, created_at)
			VALUES ($1, $2, $3)
			ON CONFLICT (diagnosis_id) DO NOTHING
		`, dispute.DiagnosisID, dispute.Note, dispute.CreatedAt); err != nil {
			return fmt.Errorf("save practice dispute: %w", err)
		}
	}
	if schedule := change.Schedule; schedule != nil {
		if _, err := tx.Exec(ctx, `
			INSERT INTO practice_schedule (
				account_id, pack_id, skill_id, stage, due_at, updated_at
			) VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (account_id, pack_id, skill_id) DO UPDATE SET
				stage = EXCLUDED.stage, due_at = EXCLUDED.due_at,
				updated_at = EXCLUDED.updated_at, email_attempts = 0,
				emailed_at = NULL
		`, session.AccountID, session.PackID, schedule.SkillID, schedule.Stage,
			schedule.DueAt, session.UpdatedAt); err != nil {
			return fmt.Errorf("save practice schedule: %w", err)
		}
	}
	return tx.Commit(ctx)
}

// PracticeCostSince is an operator total across accounts. It returns no learner
// data.
func (s *Store) PracticeCostSince(ctx context.Context, since time.Time) (int64, error) {
	var total int64
	err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(sum(estimated_cost_micro_usd), 0)::bigint
		FROM practice_diagnoses WHERE created_at >= $1
	`, since).Scan(&total)
	if err != nil {
		return 0, fmt.Errorf("total practice cost: %w", err)
	}
	return total, nil
}

func (s *Store) PracticeSchedules(
	ctx context.Context,
	accountID, packID string,
) ([]practice.Schedule, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT skill_id, stage, due_at FROM practice_schedule
		WHERE account_id = $1 AND pack_id = $2
		ORDER BY skill_id
	`, accountID, packID)
	if err != nil {
		return nil, fmt.Errorf("list practice schedules: %w", err)
	}
	schedules, err := pgx.CollectRows(rows, pgx.RowToStructByPos[practice.Schedule])
	if err != nil {
		return nil, fmt.Errorf("list practice schedules: %w", err)
	}
	return schedules, nil
}

// PracticeReturnEmail is one return that is due and not yet announced.
type PracticeReturnEmail struct {
	AccountID    string
	PackID       string
	SkillID      string
	PrimaryEmail string
	DueAt        time.Time
}

// ClaimPracticeReturnEmail picks one due return to announce, from 8 in the
// learner's morning until 8 in the evening. An account gets at most one email in
// 20 hours, and each due date gets one. It returns nil when there is none.
func (s *Store) ClaimPracticeReturnEmail(
	ctx context.Context,
	now time.Time,
	claimDuration time.Duration,
	maxAttempts int,
) (*PracticeReturnEmail, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	var claim PracticeReturnEmail
	// The daily limit is on the locked enrolment row, so two workers cannot email
	// one learner about two skills at once.
	err = tx.QueryRow(ctx, `
		SELECT schedule.account_id::text, schedule.pack_id, schedule.skill_id,
		       account.primary_email, schedule.due_at
		FROM practice_schedule schedule
		JOIN practice_enrolments enrolment USING (account_id, pack_id)
		JOIN accounts account ON account.id = schedule.account_id
		LEFT JOIN account_notification_preferences preferences
		  ON preferences.account_id = schedule.account_id
		WHERE schedule.due_at <= $1
		  AND schedule.emailed_at IS NULL
		  AND schedule.email_attempts < $2
		  AND account.status = 'active'
		  AND account.primary_email IS NOT NULL
		  AND COALESCE(preferences.practice_reminder, true)
		  AND (timezone(enrolment.time_zone, $1))::time >= time '08:00'
		  AND (timezone(enrolment.time_zone, $1))::time < time '20:00'
		  AND (enrolment.email_blocked_until IS NULL OR enrolment.email_blocked_until <= $1)
		ORDER BY schedule.due_at, schedule.skill_id
		LIMIT 1
		FOR UPDATE OF enrolment, schedule SKIP LOCKED
	`, now, maxAttempts).Scan(
		&claim.AccountID, &claim.PackID, &claim.SkillID, &claim.PrimaryEmail, &claim.DueAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("claim practice return email: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		WITH blocked AS (
			UPDATE practice_enrolments SET email_blocked_until = $4
			WHERE account_id = $1 AND pack_id = $2
		)
		UPDATE practice_schedule SET email_attempts = email_attempts + 1
		WHERE account_id = $1 AND pack_id = $2 AND skill_id = $3
	`, claim.AccountID, claim.PackID, claim.SkillID, now.Add(claimDuration)); err != nil {
		return nil, fmt.Errorf("claim practice return email: %w", err)
	}
	return &claim, tx.Commit(ctx)
}

// CompletePracticeReturnEmail records that the email went out. A return that was
// answered in the meantime has a new due date and is left alone.
func (s *Store) CompletePracticeReturnEmail(
	ctx context.Context,
	claim PracticeReturnEmail,
	now time.Time,
) error {
	_, err := s.pool.Exec(ctx, `
		WITH blocked AS (
			UPDATE practice_enrolments SET email_blocked_until = $6
			WHERE account_id = $1 AND pack_id = $2
		)
		UPDATE practice_schedule SET emailed_at = $5
		WHERE account_id = $1 AND pack_id = $2 AND skill_id = $3 AND due_at = $4
	`, claim.AccountID, claim.PackID, claim.SkillID, claim.DueAt, now, now.Add(20*time.Hour))
	if err != nil {
		return fmt.Errorf("record practice return email: %w", err)
	}
	return nil
}
