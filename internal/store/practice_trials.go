package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/jackc/pgx/v5"
)

func (s *Store) PracticeTrial(ctx context.Context, tokenHash string, now time.Time) (practice.Session, error) {
	return loadPracticeTrial(s.pool.QueryRow(ctx, `
		SELECT revision, session FROM practice_trials
		WHERE token_hash = $1 AND expires_at > $2
	`, tokenHash, now))
}

func loadPracticeTrial(row pgx.Row) (practice.Session, error) {
	var (
		session  practice.Session
		revision int
		body     []byte
	)
	err := row.Scan(&revision, &body)
	if errors.Is(err, pgx.ErrNoRows) {
		return practice.Session{}, practice.ErrNotFound
	}
	if err != nil {
		return practice.Session{}, fmt.Errorf("load practice trial: %w", err)
	}
	if err := json.Unmarshal(body, &session); err != nil {
		return practice.Session{}, fmt.Errorf("read practice trial: %w", err)
	}
	session.Revision = revision
	return session, nil
}

func (s *Store) CreatePracticeTrial(
	ctx context.Context,
	tokenHash string,
	session practice.Session,
	expiresAt time.Time,
) error {
	body, err := json.Marshal(session)
	if err != nil {
		return err
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO practice_trials (token_hash, session, created_at, expires_at)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (token_hash) DO NOTHING
	`, tokenHash, body, session.UpdatedAt, expiresAt); err != nil {
		return fmt.Errorf("create practice trial: %w", err)
	}
	return nil
}

func (s *Store) SavePracticeTrial(ctx context.Context, tokenHash string, session practice.Session) error {
	body, err := json.Marshal(session)
	if err != nil {
		return err
	}
	result, err := s.pool.Exec(ctx, `
		UPDATE practice_trials SET revision = revision + 1, session = $3
		WHERE token_hash = $1 AND revision = $2
	`, tokenHash, session.Revision, body)
	if err != nil {
		return fmt.Errorf("save practice trial: %w", err)
	}
	if result.RowsAffected() == 0 {
		return practice.ErrStale
	}
	return nil
}

func (s *Store) ClaimPracticeTrial(
	ctx context.Context,
	tokenHash, accountID, timeZone string,
	now time.Time,
) (practice.Session, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return practice.Session{}, err
	}
	defer rollback(tx)
	session, err := loadPracticeTrial(tx.QueryRow(ctx, `
		DELETE FROM practice_trials
		WHERE token_hash = $1 AND expires_at > $2
		RETURNING revision, session
	`, tokenHash, now))
	if err != nil {
		return practice.Session{}, err
	}
	session.AccountID = accountID
	if err := enrolInPractice(ctx, tx, session, timeZone); err != nil {
		return practice.Session{}, err
	}
	// The enrolment row is locked now, so a session cannot appear in between.
	var practised bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM practice_sessions
			WHERE account_id = $1 AND pack_id = $2 AND skill_id = $3
		)
	`, accountID, session.PackID, session.SkillID).Scan(&practised); err != nil {
		return practice.Session{}, fmt.Errorf("claim practice trial: %w", err)
	}
	if practised {
		if err := tx.Commit(ctx); err != nil {
			return practice.Session{}, err
		}
		return practice.Session{}, practice.ErrStale
	}
	if err := insertPracticeSession(ctx, tx, session); err != nil {
		return practice.Session{}, err
	}
	for _, attempt := range session.Attempts {
		if err := insertPracticeAttempt(ctx, tx, session.ID, attempt); err != nil {
			return practice.Session{}, err
		}
		for _, diagnosis := range attempt.Diagnoses {
			if err := insertPracticeDiagnosis(ctx, tx, attempt.ID, diagnosis); err != nil {
				return practice.Session{}, err
			}
		}
	}
	return session, tx.Commit(ctx)
}
