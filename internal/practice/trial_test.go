package practice

import (
	"context"
	"errors"
	"testing"
	"time"
)

func (r *memoryRepository) PracticeTrial(ctx context.Context, tokenHash string, _ time.Time) (Session, error) {
	for _, session := range r.sessions {
		if session.AccountID == tokenHash {
			return clone(session), nil
		}
	}
	return Session{}, ErrNotFound
}

func (r *memoryRepository) CreatePracticeTrial(ctx context.Context, _ string, session Session, _ time.Time) error {
	return r.CreatePracticeSession(ctx, session, "")
}

func (r *memoryRepository) SavePracticeTrial(ctx context.Context, _ string, session Session) error {
	return r.SavePracticeChange(ctx, Change{Session: session})
}

func (r *memoryRepository) ClaimPracticeTrial(_ context.Context, tokenHash, accountID, _ string, _ time.Time) (Session, error) {
	for index := range r.sessions {
		if r.sessions[index].AccountID == tokenHash {
			r.sessions[index].AccountID = accountID
			return clone(r.sessions[index]), nil
		}
	}
	return Session{}, ErrNotFound
}

func newVisitor(t *testing.T, replies ...any) *fixture {
	t.Helper()
	f := startSession(t, replies...)
	f.repository.sessions = nil
	return f
}

func (f *fixture) try(id, answer string) {
	f.t.Helper()
	f.must(f.service.Try(f.t.Context(), "visitor", Submission{ID: id, Answer: answer, ActiveSeconds: 40}))
}

func TestATrialGoesOnInTheNewAccount(t *testing.T) {
	f := newVisitor(t, missed, solved)
	f.try("a", "Yes, there is only a 4% chance this is luck.")
	f.wantStep(StepFeedback)
	if f.view.Feedback.Break == "" || f.view.Feedback.Next != "case" {
		t.Fatalf("feedback = %+v", f.view.Feedback)
	}
	if _, err := f.service.Try(t.Context(), "visitor", Submission{ID: "b", Answer: "Another go"}); !errors.Is(err, ErrWrongStep) {
		t.Fatalf("second answer without an account: %v", err)
	}
	trialID := f.view.ID
	f.must(f.service.Claim(t.Context(), "me", "visitor", "Not/AZone"))
	if f.view.ID != trialID || f.view.Feedback.Quote != missed.Quote {
		t.Fatalf("claimed view = %+v", f.view)
	}
	if _, err := f.service.Claim(t.Context(), "someone else", "visitor", "UTC"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("second claim: %v", err)
	}
	f.proceed()
	f.submit("It assumes the drug does nothing.", false)
	f.proceed()
	f.wantResult(ResultMended)
	if f.view.Summary.ActiveSeconds != 40+30+45+30 {
		t.Errorf("active seconds = %d", f.view.Summary.ActiveSeconds)
	}
}

func TestATrialAsksItsFollowUp(t *testing.T) {
	f := newVisitor(t, incomplete, solved)
	f.try("1", "No, that is not right.")
	f.wantStep(StepAnswer)
	if f.view.FollowUp == "" {
		t.Fatal("no follow-up question")
	}
	f.clock = f.clock.Add(time.Minute)
	f.try("2", "It assumes both pages are the same.")
	f.wantStep(StepFeedback)
}

func TestAFailedTrialIsCheckedAgainWithTheSameSubmission(t *testing.T) {
	f := newVisitor(t, errors.New("down"), solved)
	f.try("1", "No.")
	if !f.view.Feedback.CanRecheck {
		t.Fatalf("feedback = %+v", f.view.Feedback)
	}
	f.try("1", "No.")
	if f.view.Feedback.Outcome != OutcomeSolved || len(f.reader.answers) != 2 {
		t.Fatalf("feedback = %+v after %d reads", f.view.Feedback, len(f.reader.answers))
	}
}

func TestAnEmptyTrialIsNotStored(t *testing.T) {
	f := newVisitor(t)
	if _, err := f.service.Try(t.Context(), "visitor", Submission{ID: "1", Answer: "  "}); !errors.Is(err, ErrInvalidSubmission) {
		t.Fatalf("err = %v", err)
	}
	if len(f.repository.sessions) != 0 {
		t.Fatal("an empty answer was stored")
	}
}
