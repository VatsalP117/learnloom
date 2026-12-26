package practice

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

// memoryRepository follows the Repository contract with copies, so a service
// that forgets to save something fails here.
type memoryRepository struct {
	sessions []Session
	disputes []Dispute
	cost     int64
	// beforeSave runs once, to stand in for a competing request.
	beforeSave func()
}

func clone(session Session) Session {
	session.Attempts = slices.Clone(session.Attempts)
	for index := range session.Attempts {
		session.Attempts[index].Diagnoses = slices.Clone(session.Attempts[index].Diagnoses)
	}
	return session
}

func (r *memoryRepository) OpenPracticeSession(_ context.Context, accountID, _ string) (Session, error) {
	for _, session := range r.sessions {
		if session.AccountID == accountID && session.CompletedAt == nil {
			return clone(session), nil
		}
	}
	return Session{}, ErrNotFound
}

func (r *memoryRepository) PracticeSession(_ context.Context, accountID, id string) (Session, error) {
	for _, session := range r.sessions {
		if session.AccountID == accountID && session.ID == id {
			return clone(session), nil
		}
	}
	return Session{}, ErrNotFound
}

func (r *memoryRepository) PracticeHistory(_ context.Context, accountID, _ string) ([]Session, error) {
	var history []Session
	for _, session := range r.sessions {
		if session.AccountID == accountID {
			history = append(history, clone(session))
		}
	}
	return history, nil
}

func (r *memoryRepository) CreatePracticeSession(_ context.Context, session Session) error {
	r.sessions = append(r.sessions, clone(session))
	return nil
}

func (r *memoryRepository) SavePracticeChange(_ context.Context, change Change) error {
	if hook := r.beforeSave; hook != nil {
		r.beforeSave = nil
		hook()
	}
	for index := range r.sessions {
		if r.sessions[index].ID != change.Session.ID {
			continue
		}
		if r.sessions[index].Revision != change.Session.Revision {
			return ErrStale
		}
		r.sessions[index] = clone(change.Session)
		r.sessions[index].Revision++
		if change.Dispute != nil {
			r.disputes = append(r.disputes, *change.Dispute)
		}
		return nil
	}
	return ErrStale
}

func (r *memoryRepository) PracticeCostSince(context.Context, time.Time) (int64, error) {
	return r.cost, nil
}

type scriptedReader struct {
	replies []any
	answers []string
	onRead  func()
}

func (r *scriptedReader) Diagnose(_ context.Context, _ Skill, _ Case, answer string) (Diagnosis, error) {
	if r.onRead != nil {
		r.onRead()
	}
	r.answers = append(r.answers, answer)
	if len(r.replies) == 0 {
		return Diagnosis{}, errors.New("unexpected read")
	}
	reply := r.replies[0]
	r.replies = r.replies[1:]
	if err, ok := reply.(error); ok {
		return Diagnosis{}, err
	}
	return reply.(Diagnosis), nil
}

var (
	solved     = Diagnosis{Outcome: OutcomeSolved}
	missed     = Diagnosis{Outcome: OutcomeMissed, MisconceptionID: "p-as-probability-of-truth", Quote: "only a 4% chance"}
	incomplete = Diagnosis{Outcome: OutcomeIncomplete, MissingEssentialIDs: []string{"assumes-no-effect"}}
	conflicted = Diagnosis{Outcome: OutcomeUnsure}
)

type fixture struct {
	t          *testing.T
	service    *Service
	repository *memoryRepository
	reader     *scriptedReader
	clock      time.Time
	view       View
	submitted  int
}

func startSession(t *testing.T, replies ...any) *fixture {
	t.Helper()
	f := &fixture{
		t: t, repository: &memoryRepository{}, reader: &scriptedReader{replies: replies},
		clock: time.Date(2026, 12, 26, 9, 0, 0, 0, time.UTC),
	}
	service, err := NewService(f.repository, f.reader, ServiceConfig{Deadline: time.Second})
	if err != nil {
		t.Fatal(err)
	}
	service.now = func() time.Time { return f.clock }
	f.service = service
	f.must(service.Start(t.Context(), "me", ""))
	return f
}

func (f *fixture) must(view View, err error) {
	f.t.Helper()
	if err != nil {
		f.t.Fatal(err)
	}
	f.view = view
}

func (f *fixture) submit(answer string, noIdea bool) {
	f.t.Helper()
	f.submitted++
	f.clock = f.clock.Add(time.Minute)
	f.must(f.service.Submit(f.t.Context(), "me", f.view.ID, Submission{
		ID: strconv.Itoa(f.submitted), Answer: answer, NoIdea: noIdea, ActiveSeconds: 45,
	}))
}

func (f *fixture) proceed() {
	f.t.Helper()
	f.clock = f.clock.Add(time.Minute)
	f.must(f.service.Continue(f.t.Context(), "me", f.view.ID, 30))
}

func (f *fixture) wantStep(step Step) {
	f.t.Helper()
	if f.view.Step != step {
		f.t.Fatalf("step = %q, want %q", f.view.Step, step)
	}
}

func (f *fixture) wantResult(result Result) {
	f.t.Helper()
	f.wantStep(StepDone)
	if f.view.Summary.Result != result {
		f.t.Fatalf("result = %q, want %q", f.view.Summary.Result, result)
	}
}

func TestSolvingAloneEndsTheSession(t *testing.T) {
	f := startSession(t, solved)
	f.submit("a good answer", false)
	f.wantStep(StepFeedback)
	if f.view.Feedback.Next != "close" {
		t.Errorf("next = %q", f.view.Feedback.Next)
	}
	f.proceed()
	f.wantResult(ResultUnaided)
	if got := f.view.Summary.ActiveSeconds; got != 75 {
		t.Errorf("active seconds = %d, want 75", got)
	}
}

func TestMissThenMendThenNewCase(t *testing.T) {
	f := startSession(t, missed, solved)
	firstPrompt := f.view.Case.Prompt
	if f.view.Feedback != nil || f.view.Hint != "" {
		t.Error("teaching was shown before the first answer")
	}
	f.submit("there's only a 4% chance this is luck", false)
	feedback := f.view.Feedback
	if feedback.Outcome != OutcomeMissed || feedback.Quote == "" || feedback.Mend == "" ||
		len(feedback.Sources) == 0 || feedback.Next != "case" {
		t.Fatalf("feedback = %+v", feedback)
	}
	f.proceed()
	f.wantStep(StepAnswer)
	if f.view.Position != 2 || f.view.Case.Prompt == firstPrompt || f.view.Answer != "" || f.view.Feedback != nil {
		t.Fatalf("new case = %+v", f.view)
	}
	f.submit("a good answer", false)
	f.proceed()
	f.wantResult(ResultMended)

	attempts := f.repository.sessions[0].Attempts
	if !attempts[0].Cold || attempts[1].Cold {
		t.Errorf("cold = %v, %v; only the first answer is cold", attempts[0].Cold, attempts[1].Cold)
	}
}

func TestIncompleteAnswerGetsOneFollowUp(t *testing.T) {
	f := startSession(t, incomplete, solved, solved)
	f.submit("No, that is wrong.", false)
	f.wantStep(StepAnswer)
	if f.view.FollowUp == "" || f.view.Answer != "No, that is wrong." || f.view.Feedback != nil {
		t.Fatalf("follow-up view = %+v", f.view)
	}
	f.submit("It assumes no difference.", false)
	f.wantStep(StepFeedback)
	if got := f.reader.answers[1]; got != "No, that is wrong.\n\nIt assumes no difference." {
		t.Errorf("second read saw %q", got)
	}
	f.proceed()
	if f.view.Position != 2 || f.view.FollowUp != "" {
		t.Fatalf("an answer that needed help should lead to a new case: %+v", f.view)
	}
	f.submit("fine", false)
	f.proceed()
	f.wantResult(ResultHelped)
}

func TestSecondIncompleteAnswerIsNotAskedAgain(t *testing.T) {
	for _, noIdea := range []bool{true, false} {
		f := startSession(t, incomplete, incomplete)
		f.submit("No, that is wrong.", false)
		f.submit("still short", noIdea)
		f.wantStep(StepFeedback)
		if f.view.Feedback.Outcome != OutcomeIncomplete || len(f.view.Feedback.Missing) != 1 {
			t.Errorf("noIdea=%v feedback = %+v", noIdea, f.view.Feedback)
		}
	}
}

func TestNoIdeaLeadsToAWorkedAnswerWithoutAModel(t *testing.T) {
	f := startSession(t, solved)
	f.submit("", true)
	if f.view.Feedback.Outcome != OutcomeNoAttempt || f.view.Feedback.FullAnswer == "" || len(f.reader.answers) != 0 {
		t.Fatalf("feedback = %+v, reads = %d", f.view.Feedback, len(f.reader.answers))
	}
	f.proceed()
	f.submit("now I see", false)
	f.proceed()
	f.wantResult(ResultMended)
}

func TestHintIsRecordedAndNeverCountsAsUnaided(t *testing.T) {
	f := startSession(t, solved, solved)
	f.must(f.service.Hint(t.Context(), "me", f.view.ID))
	if f.view.Hint == "" {
		t.Fatal("no hint was returned")
	}
	f.submit("a good answer", false)
	if got := f.repository.sessions[0].Attempts[0].Help; got != HelpHint {
		t.Errorf("help = %q", got)
	}
	f.proceed()
	if f.view.Hint != "" {
		t.Error("the hint carried over to the new case")
	}
	f.submit("a good answer", false)
	f.proceed()
	f.wantResult(ResultHelped)
}

func TestFailedCheckKeepsTheAnswerAndCanBeRepeated(t *testing.T) {
	f := startSession(t, errors.New("provider down"), missed)
	f.reader.onRead = func() {
		if len(f.repository.sessions[0].Attempts) != 1 {
			t.Error("the answer was not saved before the model was called")
		}
	}
	f.submit("my answer", false)
	if !f.view.Feedback.Unavailable || !f.view.Feedback.CanRecheck || f.view.Answer != "my answer" {
		t.Fatalf("feedback = %+v", f.view.Feedback)
	}
	f.must(f.service.Check(t.Context(), "me", f.view.ID))
	if f.view.Feedback.Outcome != OutcomeMissed || f.view.Feedback.CanRecheck {
		t.Fatalf("feedback after a second check = %+v", f.view.Feedback)
	}
	if got := len(f.repository.sessions[0].Attempts[0].Diagnoses); got != 2 {
		t.Errorf("stored diagnoses = %d, want both", got)
	}
}

func TestRepeatedFailuresStopAndClaimNothing(t *testing.T) {
	down := errors.New("provider down")
	f := startSession(t, down, down, down, down)
	f.submit("my answer", false)
	f.must(f.service.Check(t.Context(), "me", f.view.ID))
	f.must(f.service.Check(t.Context(), "me", f.view.ID))
	if f.view.Feedback.CanRecheck {
		t.Error("checks never stop")
	}
	if _, err := f.service.Check(t.Context(), "me", f.view.ID); !errors.Is(err, ErrWrongStep) {
		t.Errorf("fourth check: %v", err)
	}
	f.proceed()
	f.submit("another", false)
	f.proceed()
	f.wantResult(ResultUnjudged)
}

func TestConflictingReadingsAreNotCalledAnOutage(t *testing.T) {
	f := startSession(t, conflicted)
	f.submit("my answer", false)
	if f.view.Feedback.Unavailable || f.view.Feedback.CanRecheck {
		t.Errorf("feedback = %+v", f.view.Feedback)
	}
}

func TestDisputedMissIsStoredAndNotCounted(t *testing.T) {
	f := startSession(t, missed, conflicted)
	f.submit("only a 4% chance", false)
	if _, err := f.service.Dispute(t.Context(), "me", f.view.ID, "another", ""); !errors.Is(err, ErrWrongStep) {
		t.Errorf("disputing another diagnosis: %v", err)
	}
	f.must(f.service.Dispute(t.Context(), "me", f.view.ID, f.view.Feedback.DiagnosisID, "I meant the data"))
	if !f.view.Feedback.Disputed || len(f.repository.disputes) != 1 {
		t.Fatalf("dispute was not stored: %+v", f.view.Feedback)
	}
	f.proceed()
	f.submit("another", false)
	f.proceed()
	f.wantResult(ResultUnjudged)
	if f.view.Summary.Cases[0].Quote != "" {
		t.Error("the summary repeats a disputed quote")
	}
}

func TestSubmittingTwiceIsOneAttempt(t *testing.T) {
	f := startSession(t, missed)
	f.submit("only a 4% chance", false)
	f.submitted--
	f.submit("only a 4% chance", false)
	if got := len(f.repository.sessions[0].Attempts); got != 1 || len(f.reader.answers) != 1 {
		t.Errorf("attempts = %d, reads = %d", got, len(f.reader.answers))
	}
}

func TestResubmittingFinishesAnInterruptedCheck(t *testing.T) {
	f := startSession(t, missed)
	session := f.repository.sessions[0]
	attempt, err := session.submit(Submission{ID: "1", Answer: "x"}, "attempt", f.clock)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.repository.SavePracticeChange(t.Context(), Change{Session: session, Attempt: &attempt}); err != nil {
		t.Fatal(err)
	}
	f.must(f.service.Session(t.Context(), "me", session.ID))
	f.wantStep(StepChecking)
	f.submit("x", false)
	f.wantStep(StepFeedback)
}

func TestACompetingCheckWins(t *testing.T) {
	f := startSession(t, missed, solved)
	f.reader.onRead = func() {
		f.reader.onRead = nil
		if _, err := f.service.Check(t.Context(), "me", f.view.ID); err != nil {
			t.Fatal(err)
		}
	}
	f.submit("only a 4% chance", false)
	if got := f.view.Feedback.Outcome; got != OutcomeMissed {
		t.Errorf("outcome = %q, want the one stored first", got)
	}
	if got := len(f.repository.sessions[0].Attempts[0].Diagnoses); got != 1 {
		t.Errorf("stored diagnoses = %d", got)
	}
}

func TestSubmissionLimits(t *testing.T) {
	f := startSession(t)
	outOfRange := 101
	for name, submission := range map[string]Submission{
		"empty": {ID: "a", Answer: "  "}, "long": {ID: "a", Answer: strings.Repeat("a", MaxSubmissionRunes+1)},
		"null byte": {ID: "a", Answer: "a\x00"}, "confidence": {ID: "a", Answer: "a", Confidence: &outOfRange},
	} {
		if _, err := f.service.Submit(t.Context(), "me", f.view.ID, submission); !errors.Is(err, ErrInvalidSubmission) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := f.service.Continue(t.Context(), "me", f.view.ID, 0); !errors.Is(err, ErrWrongStep) {
		t.Errorf("continue before answering: %v", err)
	}
	if _, err := f.service.Session(t.Context(), "someone else", f.view.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("another account: %v", err)
	}
}

func TestReportedTimeCannotExceedRealTime(t *testing.T) {
	f := startSession(t, solved)
	f.clock = f.clock.Add(10 * time.Second)
	f.must(f.service.Submit(t.Context(), "me", f.view.ID, Submission{ID: "1", Answer: "x", ActiveSeconds: 9999}))
	if got := f.repository.sessions[0].ActiveSeconds; got != 10 {
		t.Errorf("active seconds = %d", got)
	}
}

func TestSpentBudgetStopsModelCallsButNotAnswers(t *testing.T) {
	f := startSession(t, solved)
	f.service.cfg.DailyBudgetMicroUSD, f.repository.cost = 5, 5
	f.submit("x", false)
	if !f.view.Feedback.Unavailable || len(f.reader.answers) != 0 {
		t.Errorf("feedback = %+v, reads = %d", f.view.Feedback, len(f.reader.answers))
	}
}

func TestStartResumesThenMovesToTheNextSkill(t *testing.T) {
	f := startSession(t, solved)
	first := f.view
	f.must(f.service.Start(t.Context(), "me", "peeking"))
	if f.view.ID != first.ID {
		t.Fatal("a second session was opened")
	}
	f.submit("x", false)
	f.proceed()
	f.must(f.service.Start(t.Context(), "me", ""))
	if f.view.Skill.ID == first.Skill.ID {
		t.Error("the finished skill was chosen again")
	}
	overview, err := f.service.Overview(t.Context(), "me")
	if err != nil {
		t.Fatal(err)
	}
	if overview.Next == nil || overview.Next.SessionID != f.view.ID || len(overview.Results) != 1 ||
		overview.Results[0].Result != ResultUnaided || overview.Reviewed {
		t.Errorf("overview = %+v", overview)
	}
	if _, err := f.service.Start(t.Context(), "you", "no-such-skill"); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown skill: %v", err)
	}
}

func TestASkillWithTooFewUnseenCasesIsNotStarted(t *testing.T) {
	f := startSession(t, missed, solved)
	skillID := f.view.Skill.ID
	f.submit("x", false)
	f.proceed()
	f.submit("y", false)
	f.proceed()
	if _, err := f.service.Start(t.Context(), "me", skillID); !errors.Is(err, ErrNoCases) {
		t.Errorf("err = %v", err)
	}
}
