package store

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/VatsalP117/learnloom/internal/domain"
	"github.com/VatsalP117/learnloom/internal/dossier"
	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/google/uuid"
)

type practiceReader func() (practice.Diagnosis, error)

func (r practiceReader) Diagnose(context.Context, practice.Skill, practice.Case, string) (practice.Diagnosis, error) {
	return r()
}

func TestPracticeSessionIntegration(t *testing.T) {
	database := openIntegrationStore(t)
	ctx := t.Context()
	learner := func(name string) string {
		account, err := database.SyncAccountIdentity(ctx, "clerk-test-"+uuid.NewString(),
			name+"@example.com", domain.AccountActive, time.Now().UTC().UnixMilli())
		if err != nil {
			t.Fatal(err)
		}
		return account.ID
	}
	accountID, otherID := learner("practice"), learner("other")

	replies := []practice.Diagnosis{
		{Outcome: practice.OutcomeUnsure, Causes: []error{errors.New("provider down")}},
		{
			Outcome: practice.OutcomeMissed, MisconceptionID: "p-as-probability-of-truth",
			Quote: "a 4% chance", Usage: dossier.ModelUsage{InputTokens: 900, OutputTokens: 80, EstimatedCostMicroUSD: 7},
		},
		{Outcome: practice.OutcomeIncomplete, MissingEssentialIDs: []string{"assumes-no-effect"}},
		{Outcome: practice.OutcomeSolved},
	}
	service, err := practice.NewService(database, practiceReader(func() (practice.Diagnosis, error) {
		reply := replies[0]
		replies = replies[1:]
		return reply, nil
	}), practice.ServiceConfig{Deadline: time.Second, DailyBudgetMicroUSD: 1_000_000})
	if err != nil {
		t.Fatal(err)
	}

	view, err := service.Start(ctx, accountID, "")
	if err != nil {
		t.Fatal(err)
	}
	if again, err := service.Start(ctx, accountID, ""); err != nil || again.ID != view.ID {
		t.Fatalf("second start = %q, %v", again.ID, err)
	}
	stored, err := database.PracticeSession(ctx, accountID, view.ID)
	if err != nil {
		t.Fatal(err)
	}
	duplicate := stored
	duplicate.ID = uuid.NewString()
	if err := database.CreatePracticeSession(ctx, duplicate); !errors.Is(err, practice.ErrStale) {
		t.Fatalf("two open sessions: %v", err)
	}

	confidence := 80
	step := func(name string, call func() (practice.View, error)) practice.View {
		t.Helper()
		view, err := call()
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		return view
	}
	submit := func(answer string) practice.View {
		return step("submit", func() (practice.View, error) {
			return service.Submit(ctx, accountID, view.ID, practice.Submission{
				ID: uuid.NewString(), Answer: answer, Confidence: &confidence,
			})
		})
	}
	if view = submit("There is a 4% chance this is luck."); !view.Feedback.Unavailable {
		t.Fatalf("first check = %+v", view.Feedback)
	}
	view = step("check", func() (practice.View, error) { return service.Check(ctx, accountID, view.ID) })
	view = step("dispute", func() (practice.View, error) {
		return service.Dispute(ctx, accountID, view.ID, view.Feedback.DiagnosisID, "not what I meant")
	})
	// Read it back, so everything below is what the database holds.
	view = step("reload", func() (practice.View, error) { return service.Session(ctx, accountID, view.ID) })
	if !view.Feedback.Disputed || view.Feedback.Quote != "a 4% chance" || *view.Feedback.Confidence != 80 {
		t.Fatalf("stored feedback = %+v", view.Feedback)
	}
	view = step("continue", func() (practice.View, error) { return service.Continue(ctx, accountID, view.ID, 0) })
	view = step("hint", func() (practice.View, error) { return service.Hint(ctx, accountID, view.ID) })
	if view = submit("The claim is wrong."); view.FollowUp == "" {
		t.Fatalf("no follow-up: %+v", view)
	}
	submit("It assumes no effect.")
	view = step("close", func() (practice.View, error) { return service.Continue(ctx, accountID, view.ID, 0) })
	if view.Summary == nil || view.Summary.Result != practice.ResultHelped || len(view.Summary.Cases) != 2 {
		t.Fatalf("summary = %+v", view.Summary)
	}

	if _, err := service.Session(ctx, otherID, view.ID); !errors.Is(err, practice.ErrNotFound) {
		t.Errorf("another account can read the session: %v", err)
	}
	foreign := stored
	foreign.AccountID = otherID
	if err := database.SavePracticeChange(ctx, practice.Change{Session: foreign}); !errors.Is(err, practice.ErrStale) {
		t.Errorf("another account can write the session: %v", err)
	}
	if err := database.SavePracticeChange(ctx, practice.Change{Session: stored}); !errors.Is(err, practice.ErrStale) {
		t.Errorf("an old revision was accepted: %v", err)
	}
	if history, err := database.PracticeHistory(ctx, otherID, "ab-tests"); err != nil || len(history) != 0 {
		t.Errorf("another account's history = %d, %v", len(history), err)
	}
	if cost, err := database.PracticeCostSince(ctx, time.Now().Add(-time.Hour)); err != nil || cost != 7 {
		t.Errorf("cost = %d, %v", cost, err)
	}
	next := step("next", func() (practice.View, error) { return service.Start(ctx, accountID, "") })
	if next.Skill.ID == view.Skill.ID {
		t.Error("the same skill was started again")
	}
	if _, err := database.pool.Exec(ctx, `DELETE FROM accounts WHERE id = $1`, accountID); err != nil {
		t.Fatalf("erase account: %v", err)
	}
	var left int
	if err := database.pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM practice_sessions WHERE account_id = $1)
		     + (SELECT count(*) FROM practice_disputes)`, accountID).Scan(&left); err != nil || left != 0 {
		t.Errorf("records left after erasure = %d, %v", left, err)
	}
}
