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

	view, err := service.Start(ctx, accountID, "", "Asia/Kolkata")
	if err != nil {
		t.Fatal(err)
	}
	if again, err := service.Start(ctx, accountID, "", "Asia/Kolkata"); err != nil || again.ID != view.ID {
		t.Fatalf("second start = %q, %v", again.ID, err)
	}
	stored, err := database.PracticeSession(ctx, accountID, view.ID)
	if err != nil {
		t.Fatal(err)
	}
	duplicate := stored
	duplicate.ID = uuid.NewString()
	if err := database.CreatePracticeSession(ctx, duplicate, "UTC"); !errors.Is(err, practice.ErrStale) {
		t.Fatalf("two open sessions on one skill: %v", err)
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
	next := step("next", func() (practice.View, error) { return service.Start(ctx, accountID, "", "Asia/Kolkata") })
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

func TestPracticeReturnsIntegration(t *testing.T) {
	database := openIntegrationStore(t)
	ctx := t.Context()
	now := time.Date(2031, 3, 3, 9, 0, 0, 0, time.UTC) // 14:30 in Kolkata
	account, err := database.SyncAccountIdentity(ctx, "clerk-test-"+uuid.NewString(),
		"returns@example.com", domain.AccountActive, time.Now().UTC().UnixMilli())
	if err != nil {
		t.Fatal(err)
	}
	service, err := practice.NewService(database, practiceReader(func() (practice.Diagnosis, error) {
		return practice.Diagnosis{Outcome: practice.OutcomeSolved}, nil
	}), practice.ServiceConfig{Deadline: time.Second, Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	practise := func(skillID string) practice.View {
		t.Helper()
		view, err := service.Start(ctx, account.ID, skillID, "Asia/Kolkata")
		if err != nil {
			t.Fatal(err)
		}
		now = now.Add(time.Minute)
		if _, err := service.Submit(ctx, account.ID, view.ID, practice.Submission{
			ID: uuid.NewString(), Answer: "Answer to " + view.Case.Prompt, ActiveSeconds: 60,
		}); err != nil {
			t.Fatal(err)
		}
		if view, err = service.Continue(ctx, account.ID, view.ID, 0); err != nil {
			t.Fatal(err)
		}
		return view
	}
	claim := func(at time.Time) *PracticeReturnEmail {
		t.Helper()
		email, err := database.ClaimPracticeReturnEmail(ctx, at, 10*time.Minute, 3)
		if err != nil {
			t.Fatal(err)
		}
		return email
	}

	practise("p-values")
	practise("peeking")
	if email := claim(now.Add(24 * time.Hour)); email != nil {
		t.Fatalf("emailed before the return was due: %+v", email)
	}
	due := now.Add(48 * time.Hour)
	night := time.Date(2031, 3, 5, 20, 0, 0, 0, time.UTC) // 01:30 in Kolkata
	if email := claim(night); email != nil {
		t.Fatal("emailed in the middle of the night")
	}
	first := claim(due)
	if first == nil || first.SkillID != "p-values" || first.PrimaryEmail != "returns@example.com" {
		t.Fatalf("first email = %+v", first)
	}
	if email := claim(due.Add(time.Minute)); email != nil {
		t.Fatal("a second email was claimed while the first was being sent")
	}
	// The send failed, so the claim runs out and the same email is tried again.
	if again := claim(due.Add(11 * time.Minute)); again == nil || *again != *first {
		t.Fatalf("retry = %+v", again)
	}
	if err := database.CompletePracticeReturnEmail(ctx, *first, due); err != nil {
		t.Fatal(err)
	}
	if email := claim(due.Add(2 * time.Hour)); email != nil {
		t.Fatalf("two emails in one day: %+v", email)
	}
	second := claim(due.Add(24 * time.Hour))
	if second == nil || second.SkillID != "peeking" {
		t.Fatalf("next day's email = %+v", second)
	}
	if err := database.CompletePracticeReturnEmail(ctx, *second, due.Add(24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if email := claim(due.Add(72 * time.Hour)); email != nil {
		t.Fatalf("a due date was announced twice: %+v", email)
	}

	now = due
	for _, gap := range []time.Duration{0, 5 * 24 * time.Hour, 23 * 24 * time.Hour} {
		now = now.Add(gap)
		practise("p-values")
	}
	receipt, err := service.Receipt(ctx, account.ID, "p-values")
	if err != nil {
		t.Fatal(err)
	}
	var seconds, sessions int
	if err := database.pool.QueryRow(ctx, `
		SELECT sum(attempt.active_seconds), count(DISTINCT session.id)
		FROM practice_attempts attempt
		JOIN practice_sessions session ON session.id = attempt.session_id
		WHERE session.account_id = $1 AND session.skill_id = 'p-values'
	`, account.ID).Scan(&seconds, &sessions); err != nil {
		t.Fatal(err)
	}
	if receipt.ActiveSeconds != seconds || receipt.Sessions != sessions || sessions != 4 {
		t.Errorf("receipt %d s in %d sessions, stored %d s in %d", receipt.ActiveSeconds, receipt.Sessions, seconds, sessions)
	}
	if receipt.Last.Answer != "Answer to "+receipt.Last.Prompt {
		t.Errorf("last side = %+v", receipt.Last)
	}

	if _, err := database.UpdateNotificationPreferences(ctx, account.ID, false, true, false, "UTC", now); err != nil {
		t.Fatal(err)
	}
	if _, err := database.pool.Exec(ctx, `
		UPDATE practice_schedule SET emailed_at = NULL WHERE account_id = $1`, account.ID); err != nil {
		t.Fatal(err)
	}
	if email := claim(now.Add(96 * time.Hour)); email != nil {
		t.Errorf("emailed after turning reminders off: %+v", email)
	}
}
