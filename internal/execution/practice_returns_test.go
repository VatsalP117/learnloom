package execution

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/VatsalP117/learnloom/internal/delivery"
	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/VatsalP117/learnloom/internal/store"
)

type fakeReturns struct {
	waiting   []store.PracticeReturnEmail
	completed []string
}

func (f *fakeReturns) ClaimPracticeReturnEmail(context.Context, time.Time, time.Duration, int) (*store.PracticeReturnEmail, error) {
	if len(f.waiting) == 0 {
		return nil, nil
	}
	next := f.waiting[0]
	f.waiting = f.waiting[1:]
	return &next, nil
}

func (f *fakeReturns) CompletePracticeReturnEmail(_ context.Context, claim store.PracticeReturnEmail, _ time.Time) error {
	f.completed = append(f.completed, claim.AccountID)
	return nil
}

func (f *fakeReturns) ReturnQuestion(_ context.Context, accountID, skillID string) (practice.SkillView, practice.CaseView, error) {
	if accountID == "finished" {
		return practice.SkillView{}, practice.CaseView{}, practice.ErrNoCases
	}
	return practice.SkillView{ID: skillID, Name: "p-values"}, practice.CaseView{Prompt: "Is p < 0.05 proof?"}, nil
}

type returnMailer struct{ sent []delivery.Message }

func (m *returnMailer) Deliver(_ context.Context, message delivery.Message) (string, error) {
	if strings.HasPrefix(message.To, "broken") {
		return "", errors.New("rejected")
	}
	m.sent = append(m.sent, message)
	return "id", nil
}

func TestPracticeReturnEmails(t *testing.T) {
	due := time.Unix(1_800_000_000, 0)
	claim := func(accountID, to string) store.PracticeReturnEmail {
		return store.PracticeReturnEmail{AccountID: accountID, SkillID: "p-values", PrimaryEmail: to, DueAt: due}
	}
	returns := &fakeReturns{waiting: []store.PracticeReturnEmail{
		claim("a", "broken@example.com"), claim("finished", "c@example.com"), claim("b", "b@example.com"),
	}}
	mailer := &returnMailer{}
	worker := &Worker{
		mailer: mailer, now: time.Now, logger: slog.New(slog.DiscardHandler),
		cfg: Config{AppOrigin: "https://app.example.com/", MaxDeliveryAttempts: 3},
	}
	worker.SetPracticeReturns(returns, returns)
	if err := worker.processPracticeReturns(t.Context()); err != nil {
		t.Fatal(err)
	}
	if len(mailer.sent) != 1 || strings.Join(returns.completed, ",") != "finished,b" {
		t.Fatalf("sent = %d, completed = %v", len(mailer.sent), returns.completed)
	}
	message := mailer.sent[0]
	if message.IdempotencyKey != "practice/b/p-values/1800000000" {
		t.Errorf("idempotency key = %q", message.IdempotencyKey)
	}
	if !strings.Contains(message.HTML, "Is p &lt; 0.05 proof?") || !strings.Contains(message.Text, "Is p < 0.05 proof?") {
		t.Error("the question is missing or not escaped")
	}
	for _, link := range []string{"https://app.example.com/practice?skill=p-values", "https://app.example.com/settings"} {
		if !strings.Contains(message.HTML, link) || !strings.Contains(message.Text, link) {
			t.Errorf("missing link %s", link)
		}
	}
}
