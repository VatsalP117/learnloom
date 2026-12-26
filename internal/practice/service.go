package practice

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
)

var (
	// ErrNotFound means the session or pack does not exist for this learner.
	ErrNotFound = errors.New("practice session not found")
	// ErrStale means another request moved the session first.
	ErrStale = errors.New("practice session changed")
)

// Repository keeps sessions. Every method is scoped to one account.
type Repository interface {
	// OpenPracticeSession returns the learner's unfinished session for a pack,
	// or ErrNotFound.
	OpenPracticeSession(ctx context.Context, accountID, packID string) (Session, error)
	PracticeSession(ctx context.Context, accountID, sessionID string) (Session, error)
	// PracticeHistory returns every session for a pack, oldest first, with
	// attempts but without diagnoses.
	PracticeHistory(ctx context.Context, accountID, packID string) ([]Session, error)
	// CreatePracticeSession enrols the learner if needed. It returns ErrStale
	// when an unfinished session already exists.
	CreatePracticeSession(ctx context.Context, session Session) error
	// SavePracticeChange writes one step in a single transaction. It returns
	// ErrStale when the stored revision is not Session.Revision.
	SavePracticeChange(ctx context.Context, change Change) error
	PracticeCostSince(ctx context.Context, since time.Time) (int64, error)
}

// Change is the new state of a session and at most one new record of each kind.
// Session.Revision is the revision that was read.
type Change struct {
	Session   Session
	Attempt   *Attempt
	Diagnosis *StoredDiagnosis
	Dispute   *Dispute
}

type Dispute struct {
	DiagnosisID string
	Note        string
	CreatedAt   time.Time
}

// AnswerReader is the part of Diagnoser that Service needs.
type AnswerReader interface {
	Diagnose(ctx context.Context, skill Skill, item Case, answer string) (Diagnosis, error)
}

type ServiceConfig struct {
	// Deadline bounds how long a learner waits for one diagnosis.
	Deadline time.Duration
	// DailyBudgetMicroUSD stops model calls for the day once it is spent.
	// Answers are still accepted.
	DailyBudgetMicroUSD int64
	// OnUnavailable reports why a check failed. It never receives the answer.
	OnUnavailable func(ctx context.Context, causes []error)
}

// Service runs practice sessions.
type Service struct {
	repository Repository
	reader     AnswerReader
	pack       Pack
	cfg        ServiceConfig
	now        func() time.Time
}

// NewService uses the one published pack. reader may be nil, in which case
// answers are saved and shown a full answer, but not judged.
func NewService(repository Repository, reader AnswerReader, cfg ServiceConfig) (*Service, error) {
	if repository == nil || cfg.Deadline <= 0 {
		return nil, errors.New("practice service needs a repository and a deadline")
	}
	pack, err := LoadPack("ab-tests")
	if err != nil {
		return nil, err
	}
	return &Service{
		repository: repository, reader: reader, pack: pack, cfg: cfg,
		now: func() time.Time { return time.Now().UTC() },
	}, nil
}

// Overview is the learner's progress across the pack.
func (s *Service) Overview(ctx context.Context, accountID string) (Overview, error) {
	history, err := s.repository.PracticeHistory(ctx, accountID, s.pack.ID)
	if err != nil {
		return Overview{}, err
	}
	return s.overview(history), nil
}

// Start opens a session, or returns the unfinished one. An empty skillID picks
// the first skill in the pack that the learner has not finished.
func (s *Service) Start(ctx context.Context, accountID, skillID string) (View, error) {
	open, err := s.repository.OpenPracticeSession(ctx, accountID, s.pack.ID)
	if err == nil {
		return s.view(open)
	}
	if !errors.Is(err, ErrNotFound) {
		return View{}, err
	}
	history, err := s.repository.PracticeHistory(ctx, accountID, s.pack.ID)
	if err != nil {
		return View{}, err
	}
	var skill Skill
	if skillID == "" {
		next, ok := s.nextSkill(history)
		if !ok {
			return View{}, ErrNoCases
		}
		skill = next
	} else {
		index := slices.IndexFunc(s.pack.Skills, func(skill Skill) bool { return skill.ID == skillID })
		if index < 0 {
			return View{}, ErrNotFound
		}
		skill = s.pack.Skills[index]
	}
	unseen := unseenCases(skill, history)
	if len(unseen) < lastPosition {
		return View{}, ErrNoCases
	}
	now := s.now()
	session := Session{
		ID: uuid.NewString(), AccountID: accountID,
		PackID: s.pack.ID, PackVersion: s.pack.Version, SkillID: skill.ID,
		Revision: 1, Step: StepAnswer, CaseID: unseen[0], Position: 1,
		Cold: isCold(history, skill.ID, now), StartedAt: now, UpdatedAt: now,
	}
	err = s.repository.CreatePracticeSession(ctx, session)
	if errors.Is(err, ErrStale) {
		open, err := s.repository.OpenPracticeSession(ctx, accountID, s.pack.ID)
		if err != nil {
			return View{}, err
		}
		return s.view(open)
	}
	if err != nil {
		return View{}, err
	}
	return s.view(session)
}

func (s *Service) Session(ctx context.Context, accountID, sessionID string) (View, error) {
	session, err := s.repository.PracticeSession(ctx, accountID, sessionID)
	if err != nil {
		return View{}, err
	}
	return s.view(session)
}

// Submit saves an answer, then reads it. Sending the same submission again
// returns the session as it is and finishes a check that was cut short.
func (s *Service) Submit(
	ctx context.Context,
	accountID, sessionID string,
	submission Submission,
) (View, error) {
	session, err := s.repository.PracticeSession(ctx, accountID, sessionID)
	if err != nil {
		return View{}, err
	}
	if slices.ContainsFunc(session.Attempts, func(attempt Attempt) bool {
		return attempt.SubmissionID == submission.ID
	}) {
		if session.Step == StepChecking {
			return s.check(ctx, session)
		}
		return s.view(session)
	}
	attempt, err := session.submit(submission, uuid.NewString(), s.now())
	if err != nil {
		return View{}, err
	}
	if err := s.save(ctx, &session, Change{Attempt: &attempt}); err != nil {
		return View{}, err
	}
	return s.check(ctx, session)
}

// Check reads the last answer again after a failed or interrupted check.
func (s *Service) Check(ctx context.Context, accountID, sessionID string) (View, error) {
	session, err := s.repository.PracticeSession(ctx, accountID, sessionID)
	if err != nil {
		return View{}, err
	}
	if session.Step != StepChecking {
		if err := session.recheck(); err != nil {
			return View{}, err
		}
		if err := s.save(ctx, &session, Change{}); err != nil {
			return View{}, err
		}
	}
	return s.check(ctx, session)
}

func (s *Service) Hint(ctx context.Context, accountID, sessionID string) (View, error) {
	return s.update(ctx, accountID, sessionID, func(session *Session) (Change, error) {
		return Change{}, session.showHint()
	})
}

// Dispute stores that the learner disagrees with the diagnosis on screen.
func (s *Service) Dispute(
	ctx context.Context,
	accountID, sessionID, diagnosisID, note string,
) (View, error) {
	if len([]rune(note)) > MaxDisputeRunes {
		return View{}, ErrInvalidSubmission
	}
	return s.update(ctx, accountID, sessionID, func(session *Session) (Change, error) {
		current, err := session.dispute()
		if err != nil {
			return Change{}, err
		}
		if current != diagnosisID {
			return Change{}, ErrWrongStep
		}
		return Change{Dispute: &Dispute{DiagnosisID: current, Note: note, CreatedAt: s.now()}}, nil
	})
}

// Continue leaves the feedback for a new case or for the end of the session.
func (s *Service) Continue(
	ctx context.Context,
	accountID, sessionID string,
	activeSeconds int,
) (View, error) {
	return s.update(ctx, accountID, sessionID, func(session *Session) (Change, error) {
		history, err := s.repository.PracticeHistory(ctx, accountID, s.pack.ID)
		if err != nil {
			return Change{}, err
		}
		skill, _, ok := s.pack.FindCase(session.CaseID)
		if !ok {
			return Change{}, ErrNotFound
		}
		nextCaseID := ""
		if unseen := unseenCases(skill, history); len(unseen) > 0 {
			nextCaseID = unseen[0]
		}
		return Change{}, session.advance(nextCaseID, activeSeconds, s.now())
	})
}

func (s *Service) update(
	ctx context.Context,
	accountID, sessionID string,
	apply func(*Session) (Change, error),
) (View, error) {
	session, err := s.repository.PracticeSession(ctx, accountID, sessionID)
	if err != nil {
		return View{}, err
	}
	change, err := apply(&session)
	if err != nil {
		return View{}, err
	}
	if err := s.save(ctx, &session, change); err != nil {
		return View{}, err
	}
	return s.view(session)
}

func (s *Service) save(ctx context.Context, session *Session, change Change) error {
	change.Session = *session
	if err := s.repository.SavePracticeChange(ctx, change); err != nil {
		return err
	}
	session.Revision++
	return nil
}

func (s *Service) check(ctx context.Context, session Session) (View, error) {
	// The answer is saved, so the check finishes even if the learner leaves.
	ctx = context.WithoutCancel(ctx)
	skill, item, ok := s.pack.FindCase(session.CaseID)
	if !ok {
		return View{}, ErrNotFound
	}
	last, ok := session.lastAttempt()
	if !ok {
		return View{}, ErrWrongStep
	}
	diagnosis := s.read(ctx, session, last, skill, item)
	if len(diagnosis.Causes) > 0 && s.cfg.OnUnavailable != nil {
		s.cfg.OnUnavailable(ctx, diagnosis.Causes)
	}
	now := s.now()
	stored := storedDiagnosis(uuid.NewString(), len(last.Diagnoses)+1, diagnosis, now)
	if err := session.record(stored, skill, now); err != nil {
		return View{}, err
	}
	err := s.save(ctx, &session, Change{Diagnosis: &stored})
	if errors.Is(err, ErrStale) {
		// Another request finished this check first. Its result is the one that counts.
		return s.Session(ctx, session.AccountID, session.ID)
	}
	if err != nil {
		return View{}, err
	}
	return s.view(session)
}

func (s *Service) read(
	ctx context.Context,
	session Session,
	last Attempt,
	skill Skill,
	item Case,
) Diagnosis {
	if last.NoIdea {
		if last.Help == HelpFollowUp {
			// The first answer stands. Only the missing part is still missing.
			return Diagnosis{
				Outcome:             OutcomeIncomplete,
				MissingEssentialIDs: []string{session.FollowUpEssentialID},
			}
		}
		return Diagnosis{Outcome: OutcomeNoAttempt}
	}
	if s.reader == nil {
		return unavailable(errors.New("practice has no model configured"))
	}
	if s.cfg.DailyBudgetMicroUSD > 0 {
		spent, err := s.repository.PracticeCostSince(ctx, s.now().Truncate(24*time.Hour))
		if err != nil {
			return unavailable(fmt.Errorf("read practice budget: %w", err))
		}
		if spent >= s.cfg.DailyBudgetMicroUSD {
			return unavailable(errors.New("the daily practice model budget is spent"))
		}
	}
	ctx, cancel := context.WithTimeout(ctx, s.cfg.Deadline)
	defer cancel()
	diagnosis, err := s.reader.Diagnose(ctx, skill, item, session.gradedAnswer(last.Position))
	if err != nil {
		result := unavailable(err)
		result.Usage = diagnosis.Usage
		return result
	}
	return diagnosis
}

// unseenCases returns the cases the learner has not been shown.
func unseenCases(skill Skill, history []Session) []string {
	seen := map[string]bool{}
	for _, session := range history {
		seen[session.CaseID] = true
		for _, attempt := range session.Attempts {
			seen[attempt.CaseID] = true
		}
	}
	var unseen []string
	for _, item := range skill.Cases {
		if !seen[item.ID] {
			unseen = append(unseen, item.ID)
		}
	}
	return unseen
}

func (s *Service) nextSkill(history []Session) (Skill, bool) {
	for _, skill := range s.pack.Skills {
		if !slices.ContainsFunc(history, func(session Session) bool {
			return session.SkillID == skill.ID
		}) {
			return skill, true
		}
	}
	return Skill{}, false
}
