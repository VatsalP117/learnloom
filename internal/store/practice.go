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
	id::text, account_id::text, pack_id, pack_version, skill_id, revision, step,
	case_id, position, hint_shown, follow_up_essential_id, cold, active_seconds,
	result, started_at, updated_at, completed_at`

func scanPracticeSession(row pgx.Row) (practice.Session, error) {
	var session practice.Session
	err := row.Scan(
		&session.ID, &session.AccountID, &session.PackID, &session.PackVersion,
		&session.SkillID, &session.Revision, &session.Step, &session.CaseID,
		&session.Position, &session.HintShown, &session.FollowUpEssentialID,
		&session.Cold, &session.ActiveSeconds, &session.Result,
		&session.StartedAt, &session.UpdatedAt, &session.CompletedAt,
	)
	return session, err
}

func (s *Store) OpenPracticeSession(
	ctx context.Context,
	accountID, packID string,
) (practice.Session, error) {
	return s.loadPracticeSession(ctx, s.pool.QueryRow(ctx, `
		SELECT `+practiceSessionColumns+` FROM practice_sessions
		WHERE account_id = $1 AND pack_id = $2 AND completed_at IS NULL
	`, accountID, packID))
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

func (s *Store) CreatePracticeSession(ctx context.Context, session practice.Session) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer rollback(tx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO practice_enrolments (account_id, pack_id, started_at)
		VALUES ($1, $2, $3)
		ON CONFLICT DO NOTHING
	`, session.AccountID, session.PackID, session.StartedAt); err != nil {
		return fmt.Errorf("enrol in practice: %w", err)
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO practice_sessions (
			id, account_id, pack_id, pack_version, skill_id, revision, step,
			case_id, position, cold, started_at, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
	`, session.ID, session.AccountID, session.PackID, session.PackVersion,
		session.SkillID, session.Revision, session.Step, session.CaseID,
		session.Position, session.Cold, session.StartedAt)
	var postgresError *pgconn.PgError
	if errors.As(err, &postgresError) &&
		postgresError.ConstraintName == "practice_sessions_one_open_idx" {
		return practice.ErrStale
	}
	if err != nil {
		return fmt.Errorf("create practice session: %w", err)
	}
	return tx.Commit(ctx)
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
	if attempt := change.Attempt; attempt != nil {
		if _, err := tx.Exec(ctx, `
			INSERT INTO practice_attempts (
				id, session_id, submission_id, number, case_id, position, answer,
				no_idea, help, confidence, cold, active_seconds, created_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
		`, attempt.ID, session.ID, attempt.SubmissionID, attempt.Number,
			attempt.CaseID, attempt.Position, attempt.Answer, attempt.NoIdea,
			attempt.Help, attempt.Confidence, attempt.Cold,
			attempt.ActiveSeconds, attempt.CreatedAt); err != nil {
			return fmt.Errorf("save practice attempt: %w", err)
		}
	}
	if diagnosis := change.Diagnosis; diagnosis != nil {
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
		`, diagnosis.ID, session.Attempts[len(session.Attempts)-1].ID,
			diagnosis.Number, diagnosis.Outcome, diagnosis.MisconceptionID,
			diagnosis.Quote, missing, diagnosis.Unavailable,
			diagnosis.Usage.InputTokens, diagnosis.Usage.OutputTokens,
			diagnosis.Usage.EstimatedCostMicroUSD, diagnosis.CreatedAt); err != nil {
			return fmt.Errorf("save practice diagnosis: %w", err)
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
