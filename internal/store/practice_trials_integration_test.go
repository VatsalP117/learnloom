package store

import (
	"errors"
	"testing"
	"time"

	"github.com/VatsalP117/learnloom/internal/domain"
	"github.com/VatsalP117/learnloom/internal/dossier"
	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/google/uuid"
)

func TestPracticeTrialIntegration(t *testing.T) {
	database := openIntegrationStore(t)
	ctx := t.Context()
	account, err := database.SyncAccountIdentity(ctx, "clerk-test-"+uuid.NewString(),
		"trial@example.com", domain.AccountActive, time.Now().UTC().UnixMilli())
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	reads := 0
	service, err := practice.NewService(database, practiceReader(func() (practice.Diagnosis, error) {
		if reads++; reads == 1 {
			return practice.Diagnosis{}, errors.New("provider detail")
		}
		return practice.Diagnosis{
			Outcome: practice.OutcomeMissed, MisconceptionID: "p-as-probability-of-truth",
			Quote: "a 4% chance", Usage: dossier.ModelUsage{InputTokens: 900, OutputTokens: 80, EstimatedCostMicroUSD: 7},
		}, nil
	}), practice.ServiceConfig{Deadline: time.Second, Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	token := func() string { return (uuid.NewString() + uuid.NewString())[:64] }
	confidence := 80
	try := func(tokenHash, id string) practice.View {
		t.Helper()
		view, err := service.Try(ctx, tokenHash, practice.Submission{
			ID: id, Answer: "There is a 4% chance this is luck.", Confidence: &confidence, ActiveSeconds: 30,
		})
		if err != nil {
			t.Fatal(err)
		}
		return view
	}

	first, submission := token(), uuid.NewString()
	if view := try(first, submission); !view.Feedback.Unavailable {
		t.Fatalf("first read = %+v", view.Feedback)
	}
	if view := try(first, submission); view.Feedback.Outcome != practice.OutcomeMissed {
		t.Fatalf("second read = %+v", view.Feedback)
	}
	view, err := service.Claim(ctx, account.ID, first, "Asia/Kolkata")
	if err != nil {
		t.Fatal(err)
	}
	stored, err := service.Session(ctx, account.ID, view.ID)
	if err != nil {
		t.Fatal(err)
	}
	if stored.Step != practice.StepFeedback || stored.Feedback.Quote != "a 4% chance" ||
		*stored.Feedback.Confidence != 80 || stored.Answer == "" {
		t.Fatalf("claimed session = %+v %+v", stored, stored.Feedback)
	}
	if cost, err := database.PracticeCostSince(ctx, now.Add(-time.Minute)); err != nil || cost < 7 {
		t.Errorf("cost = %d, %v", cost, err)
	}
	if _, err := service.Claim(ctx, account.ID, first, "UTC"); !errors.Is(err, practice.ErrNotFound) {
		t.Errorf("claimed twice: %v", err)
	}
	if view, err := service.Continue(ctx, account.ID, view.ID, 5); err != nil || view.Position != 2 {
		t.Errorf("continue = %+v, %v", view, err)
	}

	// A learner who already practises the skill keeps what they have.
	second := token()
	try(second, uuid.NewString())
	if _, err := service.Claim(ctx, account.ID, second, "UTC"); !errors.Is(err, practice.ErrStale) {
		t.Errorf("claim over an existing session: %v", err)
	}
	if _, err := database.PracticeTrial(ctx, second, now); !errors.Is(err, practice.ErrNotFound) {
		t.Errorf("the unused trial is still stored: %v", err)
	}

	// An unclaimed answer expires, and then it is deleted.
	now = now.Add(-practice.TrialLifetime - time.Hour)
	expired := token()
	try(expired, uuid.NewString())
	now = time.Now().UTC()
	if _, err := service.Claim(ctx, account.ID, expired, "UTC"); !errors.Is(err, practice.ErrNotFound) {
		t.Errorf("claimed an expired trial: %v", err)
	}
	if _, err := database.CleanupOperationalState(ctx, now.Add(-24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := database.pool.QueryRow(ctx, `SELECT count(*) FROM practice_trials WHERE token_hash = $1`, expired).Scan(&left); err != nil || left != 0 {
		t.Errorf("expired trials left = %d, %v", left, err)
	}
}
