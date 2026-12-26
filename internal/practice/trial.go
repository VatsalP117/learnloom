package practice

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
)

// TrialLifetime is how long an unclaimed answer from the landing page is kept.
const TrialLifetime = 7 * 24 * time.Hour

// TrialRepository keeps the one session a visitor has before signing up. A trial
// is found by a hash of the visitor's secret and by nothing else.
type TrialRepository interface {
	// PracticeTrial returns ErrNotFound for a trial that is missing or expired.
	PracticeTrial(ctx context.Context, tokenHash string, now time.Time) (Session, error)
	// CreatePracticeTrial leaves an existing trial as it is.
	CreatePracticeTrial(ctx context.Context, tokenHash string, session Session, expiresAt time.Time) error
	// SavePracticeTrial returns ErrStale when the stored revision is not
	// session.Revision.
	SavePracticeTrial(ctx context.Context, tokenHash string, session Session) error
	// ClaimPracticeTrial moves the trial into an account and deletes it. It
	// returns ErrStale, and still deletes it, when the learner has already
	// practised the skill.
	ClaimPracticeTrial(ctx context.Context, tokenHash, accountID, timeZone string, now time.Time) (Session, error)
}

// trialSessions lets Service run a trial with the rules of any other session.
// The account ID is the token hash.
type trialSessions struct {
	Repository
	trials TrialRepository
	now    func() time.Time
}

func (t trialSessions) PracticeSession(ctx context.Context, tokenHash, _ string) (Session, error) {
	return t.trials.PracticeTrial(ctx, tokenHash, t.now())
}

func (t trialSessions) SavePracticeChange(ctx context.Context, change Change) error {
	return t.trials.SavePracticeTrial(ctx, change.Session.AccountID, change.Session)
}

// Try saves and reads a visitor's answer to the first question of the pack. The
// session stops at its first feedback. The rest of it needs an account.
func (s *Service) Try(ctx context.Context, tokenHash string, submission Submission) (View, error) {
	trials, ok := s.repository.(TrialRepository)
	if !ok {
		return View{}, ErrNotFound
	}
	trial := *s
	trial.repository = trialSessions{Repository: s.repository, trials: trials, now: s.now}

	session, err := trials.PracticeTrial(ctx, tokenHash, s.now())
	if errors.Is(err, ErrNotFound) {
		session = s.newTrial(tokenHash, submission.ActiveSeconds)
		// Check the answer before anything is stored.
		draft := session
		if _, err := draft.submit(submission, "", s.now()); err != nil {
			return View{}, err
		}
		err = trials.CreatePracticeTrial(ctx, tokenHash, session, s.now().Add(TrialLifetime))
	}
	if err != nil {
		return View{}, err
	}
	if last, ok := session.lastAttempt(); ok && last.SubmissionID == submission.ID && session.canRecheck() {
		return trial.Check(ctx, tokenHash, session.ID)
	}
	return trial.Submit(ctx, tokenHash, session.ID, submission)
}

func (s *Service) newTrial(tokenHash string, activeSeconds int) Session {
	skill, now := s.pack.Skills[0], s.now()
	// The visitor has been reading the question since before this request.
	started := now.Add(-time.Duration(max(0, min(activeSeconds, maxStepSeconds))) * time.Second)
	return Session{
		ID: uuid.NewString(), AccountID: tokenHash,
		PackID: s.pack.ID, PackVersion: s.pack.Version, SkillID: skill.ID,
		Stage: StageFirst, Revision: 1, Step: StepAnswer,
		CaseID: skill.Cases[0].ID, Position: 1, Cold: true,
		StartedAt: started, UpdatedAt: started,
	}
}

// Claim gives a visitor's answer to the account they made, so the session goes
// on from where it stopped.
func (s *Service) Claim(ctx context.Context, accountID, tokenHash, timeZone string) (View, error) {
	trials, ok := s.repository.(TrialRepository)
	if !ok {
		return View{}, ErrNotFound
	}
	session, err := trials.ClaimPracticeTrial(ctx, tokenHash, accountID, validTimeZone(timeZone), s.now())
	if err != nil {
		return View{}, err
	}
	return s.view(ctx, session)
}

func validTimeZone(name string) string {
	if _, err := time.LoadLocation(name); err != nil || name == "" || name == "Local" || len(name) > 80 {
		return "UTC"
	}
	return name
}
