package execution

import (
	"context"
	"errors"
	"fmt"
	"html"
	"net/url"
	"strings"
	"time"

	"github.com/VatsalP117/learnloom/internal/delivery"
	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/VatsalP117/learnloom/internal/store"
)

const (
	// practiceEmailClaim is long enough for one send and short enough to retry
	// while the provider still remembers the idempotency key.
	practiceEmailClaim    = 10 * time.Minute
	practiceEmailsPerTurn = 50
)

// PracticeReturns finds the returns to announce.
type PracticeReturns interface {
	ClaimPracticeReturnEmail(context.Context, time.Time, time.Duration, int) (*store.PracticeReturnEmail, error)
	CompletePracticeReturnEmail(context.Context, store.PracticeReturnEmail, time.Time) error
}

// PracticeQuestions gives the case that the learner will be asked.
type PracticeQuestions interface {
	ReturnQuestion(ctx context.Context, accountID, skillID string) (practice.SkillView, practice.CaseView, error)
}

// SetPracticeReturns turns on return emails.
func (w *Worker) SetPracticeReturns(returns PracticeReturns, questions PracticeQuestions) {
	w.practiceReturns, w.practiceQuestions = returns, questions
}

func (w *Worker) processPracticeReturns(ctx context.Context) error {
	if w.practiceReturns == nil {
		return nil
	}
	for range practiceEmailsPerTurn {
		if w.draining.Load() {
			return nil
		}
		claim, err := w.practiceReturns.ClaimPracticeReturnEmail(
			ctx, w.now(), practiceEmailClaim, w.cfg.MaxDeliveryAttempts,
		)
		if err != nil {
			w.captureError(err, "claim_practice_return", nil)
			return err
		}
		if claim == nil {
			return nil
		}
		// A failed send is claimed again after practiceEmailClaim. One bad
		// address must not stop everyone else's email.
		if err := w.sendPracticeReturn(ctx, *claim); err != nil {
			w.metrics.deliveryFailed.Add(1)
			w.captureError(err, "practice_return", map[string]string{"skill_id": claim.SkillID})
			w.logger.WarnContext(ctx, "practice return email was not sent", "error", err)
		}
	}
	return nil
}

func (w *Worker) sendPracticeReturn(ctx context.Context, claim store.PracticeReturnEmail) error {
	skill, item, err := w.practiceQuestions.ReturnQuestion(ctx, claim.AccountID, claim.SkillID)
	if errors.Is(err, practice.ErrNoCases) || errors.Is(err, practice.ErrNotFound) {
		return w.practiceReturns.CompletePracticeReturnEmail(ctx, claim, w.now())
	}
	if err != nil {
		return err
	}
	bodyHTML, bodyText := renderPracticeReturn(skill, item, w.cfg.AppOrigin)
	if _, err := w.mailer.Deliver(ctx, delivery.Message{
		// The key and the body stay the same on a retry, so an email whose
		// outcome was lost is not sent twice.
		IdempotencyKey: fmt.Sprintf("practice/%s/%s/%d", claim.AccountID, claim.SkillID, claim.DueAt.Unix()),
		To:             claim.PrimaryEmail,
		Subject:        "Do you still know this? " + skill.Name,
		HTML:           bodyHTML,
		Text:           bodyText,
	}); err != nil {
		return err
	}
	w.metrics.delivered.Add(1)
	return w.practiceReturns.CompletePracticeReturnEmail(ctx, claim, w.now())
}

func renderPracticeReturn(skill practice.SkillView, item practice.CaseView, appOrigin string) (string, string) {
	origin := strings.TrimRight(appOrigin, "/")
	answerURL := origin + "/practice?skill=" + url.QueryEscape(skill.ID)
	settingsURL := origin + "/settings"
	bodyHTML := fmt.Sprintf(`<div style="max-width:560px;margin:0 auto;padding:32px 20px;color:#1d2460;font:17px/1.5 Geist,Helvetica,Arial,sans-serif">
<p style="margin:0 0 12px;color:#5a6090">You practised <b style="color:#1d2460;font-weight:500">%s</b> a while ago. Here is a question you have not seen. Think of your answer before you open the page.</p>
<p style="margin:0 0 28px;font-size:25px;line-height:1.3;letter-spacing:-0.02em">%s</p>
<p style="margin:0 0 36px"><a href="%s" style="display:inline-block;padding:13px 24px;border-radius:8px;background:#1d2460;color:#fbfcfd;text-decoration:none;font-weight:500">Answer from memory</a></p>
<p style="margin:0;padding-top:16px;border-top:1px solid #cfd5e1;color:#5a6090;font-size:14px">We send one of these when a skill is due, never more than one a day. <a href="%s" style="color:#5a6090">Turn them off in settings</a>.</p>
</div>`,
		html.EscapeString(skill.Name), html.EscapeString(item.Prompt),
		html.EscapeString(answerURL), html.EscapeString(settingsURL))
	bodyText := fmt.Sprintf(`You practised %s a while ago. Here is a question you have not seen. Think of your answer before you open the page.

%s

Answer from memory: %s

We send one of these when a skill is due, never more than one a day. Turn them off in settings: %s
`, skill.Name, item.Prompt, answerURL, settingsURL)
	return bodyHTML, bodyText
}
