package practice

import (
	"errors"
	"slices"
	"strings"
	"time"
)

// Limits on one session.
const (
	// MaxSubmissionRunes is half of MaxAnswerRunes, because an answer and the
	// reply to its follow-up question are graded together.
	MaxSubmissionRunes = MaxAnswerRunes/2 - 1
	MaxDisputeRunes    = 1000
	maxDiagnoses       = 3
	lastPosition       = 2
	// coldAfter is how long a learner must be away from a skill before an answer
	// counts as remembered rather than just read.
	coldAfter = 20 * time.Hour
	// maxStepSeconds caps the active time one step can report.
	maxStepSeconds = 30 * 60
)

var (
	ErrInvalidSubmission = errors.New("the answer is empty, too long, or has an invalid confidence")
	// ErrWrongStep means the request does not fit where the session is.
	ErrWrongStep = errors.New("the session is not at that step")
	// ErrNoCases means there are not enough unseen cases for a whole session.
	ErrNoCases = errors.New("too few unseen cases are left for this skill")
	// ErrNothingDue means every skill was tried and none is due yet.
	ErrNothingDue = errors.New("nothing is due yet")
)

type Step string

const (
	StepAnswer   Step = "answer"
	StepChecking Step = "checking"
	StepFeedback Step = "feedback"
	StepDone     Step = "done"
)

type Help string

const (
	HelpNone     Help = "none"
	HelpHint     Help = "hint"
	HelpFollowUp Help = "follow_up"
)

// Result is what one finished session shows about one skill.
type Result string

const (
	// ResultUnaided means the first case was solved with no help.
	ResultUnaided Result = "unaided"
	// ResultHelped means a case was solved, but only with a hint or follow-up.
	ResultHelped Result = "helped"
	// ResultMended means the first case was missed and the next one was solved.
	ResultMended Result = "mended"
	ResultMissed Result = "missed"
	// ResultUnjudged means no fair decision was reached, so nothing is claimed.
	ResultUnjudged Result = "unjudged"
)

// Session is one learner working on one skill.
type Session struct {
	ID          string
	AccountID   string
	PackID      string
	PackVersion string
	SkillID     string
	Stage       Stage
	// Revision changes on every write, so two tabs cannot both move a session.
	Revision  int
	Step      Step
	CaseID    string
	Position  int
	HintShown bool
	// FollowUpEssentialID is set while the learner is answering a follow-up.
	FollowUpEssentialID string
	Cold                bool
	ActiveSeconds       int
	Result              Result
	StartedAt           time.Time
	UpdatedAt           time.Time
	CompletedAt         *time.Time
	Attempts            []Attempt
}

// Attempt is one thing the learner wrote. It never changes once stored.
type Attempt struct {
	ID            string
	SubmissionID  string
	Number        int
	CaseID        string
	Position      int
	Answer        string
	NoIdea        bool
	Help          Help
	Confidence    *int
	Cold          bool
	ActiveSeconds int
	CreatedAt     time.Time
	Diagnoses     []StoredDiagnosis
}

type StoredDiagnosis struct {
	ID     string
	Number int
	Diagnosis
	// Unavailable separates "we could not check" from "we checked and are not
	// sure". Both have the unsure outcome.
	Unavailable bool
	Disputed    bool
	CreatedAt   time.Time
}

func (a Attempt) diagnosis() (StoredDiagnosis, bool) {
	if len(a.Diagnoses) == 0 {
		return StoredDiagnosis{}, false
	}
	return a.Diagnoses[len(a.Diagnoses)-1], true
}

func (s Session) lastAttempt() (Attempt, bool) {
	if len(s.Attempts) == 0 {
		return Attempt{}, false
	}
	return s.Attempts[len(s.Attempts)-1], true
}

// gradedAnswer joins everything the learner wrote for one case, so that a reply
// to a follow-up is read together with the answer it completes.
func (s Session) gradedAnswer(position int) string {
	var parts []string
	for _, attempt := range s.Attempts {
		if attempt.Position == position && attempt.Answer != "" {
			parts = append(parts, attempt.Answer)
		}
	}
	return strings.Join(parts, "\n\n")
}

// Submission is a learner's answer as it arrives.
type Submission struct {
	ID            string
	Answer        string
	NoIdea        bool
	Confidence    *int
	ActiveSeconds int
}

func (s *Session) submit(submission Submission, attemptID string, now time.Time) (Attempt, error) {
	if s.Step != StepAnswer {
		return Attempt{}, ErrWrongStep
	}
	answer := strings.TrimSpace(submission.Answer)
	if submission.NoIdea {
		answer = ""
	}
	if (answer == "" && !submission.NoIdea) ||
		len([]rune(answer)) > MaxSubmissionRunes ||
		strings.ContainsRune(answer, 0) ||
		(submission.Confidence != nil && (*submission.Confidence < 0 || *submission.Confidence > 100)) {
		return Attempt{}, ErrInvalidSubmission
	}
	help := HelpNone
	switch {
	case s.FollowUpEssentialID != "":
		help = HelpFollowUp
	case s.HintShown:
		help = HelpHint
	}
	attempt := Attempt{
		ID: attemptID, SubmissionID: submission.ID, Number: len(s.Attempts) + 1,
		CaseID: s.CaseID, Position: s.Position,
		Answer: answer, NoIdea: submission.NoIdea, Help: help,
		Confidence: submission.Confidence,
		// Only the first answer of a session can be cold. The later ones follow
		// a diagnosis or a follow-up question.
		Cold:          s.Cold && len(s.Attempts) == 0,
		ActiveSeconds: s.spend(submission.ActiveSeconds, now),
		CreatedAt:     now,
	}
	s.Attempts = append(s.Attempts, attempt)
	s.Step = StepChecking
	return attempt, nil
}

// spend adds reported active time, never more than the time that really passed.
func (s *Session) spend(reported int, now time.Time) int {
	elapsed := int(now.Sub(s.UpdatedAt).Seconds())
	seconds := max(0, min(reported, elapsed, maxStepSeconds))
	s.ActiveSeconds += seconds
	s.UpdatedAt = now
	return seconds
}

// record stores a diagnosis on the last attempt and moves the session on.
func (s *Session) record(diagnosis StoredDiagnosis, skill Skill, now time.Time) error {
	if s.Step != StepChecking || len(s.Attempts) == 0 {
		return ErrWrongStep
	}
	last := &s.Attempts[len(s.Attempts)-1]
	last.Diagnoses = append(last.Diagnoses, diagnosis)
	s.UpdatedAt = now
	s.Step = StepFeedback
	if diagnosis.Outcome == OutcomeIncomplete && last.Help != HelpFollowUp {
		for _, essentialID := range diagnosis.MissingEssentialIDs {
			if _, ok := skill.findEssential(s.CaseID, essentialID); ok {
				s.Step = StepAnswer
				s.FollowUpEssentialID = essentialID
				break
			}
		}
	}
	return nil
}

func (s *Session) showHint() error {
	if s.Step != StepAnswer || s.FollowUpEssentialID != "" {
		return ErrWrongStep
	}
	s.HintShown = true
	return nil
}

func (s *Session) canRecheck() bool {
	last, ok := s.lastAttempt()
	if !ok || s.Step != StepFeedback {
		return false
	}
	diagnosis, ok := last.diagnosis()
	return ok && diagnosis.Unavailable && diagnosis.Number < maxDiagnoses
}

func (s *Session) recheck() error {
	if !s.canRecheck() {
		return ErrWrongStep
	}
	s.Step = StepChecking
	return nil
}

// dispute marks the diagnosis now on screen as wrong in the learner's view. The
// session then treats that answer as not judged.
func (s *Session) dispute() (diagnosisID string, err error) {
	if s.Step != StepFeedback {
		return "", ErrWrongStep
	}
	last := &s.Attempts[len(s.Attempts)-1]
	diagnosis := &last.Diagnoses[len(last.Diagnoses)-1]
	diagnosis.Disputed = true
	return diagnosis.ID, nil
}

// needsNewCase reports whether the learner should try the idea again somewhere
// else. Someone who solved the first case alone has nothing to mend, and a missed
// return gets a short repair now and a new case the next day.
func (s Session) needsNewCase() bool {
	return s.Stage == StageFirst && s.Position < lastPosition && s.caseResult(s.Position) != ResultUnaided
}

func (s *Session) advance(nextCaseID string, activeSeconds int, now time.Time) error {
	if s.Step != StepFeedback {
		return ErrWrongStep
	}
	s.spend(activeSeconds, now)
	if s.needsNewCase() && nextCaseID != "" {
		s.Position++
		s.CaseID = nextCaseID
		s.HintShown = false
		s.FollowUpEssentialID = ""
		s.Step = StepAnswer
		return nil
	}
	s.Result = s.result()
	s.Step = StepDone
	s.CompletedAt = &now
	return nil
}

// caseResult reads the last word on one case.
func (s Session) caseResult(position int) Result {
	result := ResultUnjudged
	for _, attempt := range s.Attempts {
		if attempt.Position != position {
			continue
		}
		diagnosis, ok := attempt.diagnosis()
		switch {
		case !ok || diagnosis.Disputed || diagnosis.Outcome == OutcomeUnsure:
			result = ResultUnjudged
		case diagnosis.Outcome == OutcomeSolved && attempt.Help == HelpNone:
			result = ResultUnaided
		case diagnosis.Outcome == OutcomeSolved:
			result = ResultHelped
		default:
			result = ResultMissed
		}
	}
	return result
}

func (s Session) result() Result {
	first := s.caseResult(1)
	if s.Position == 1 {
		return first
	}
	second := s.caseResult(2)
	solvedSecond := second == ResultUnaided || second == ResultHelped
	switch {
	case first == ResultMissed && solvedSecond:
		return ResultMended
	case solvedSecond:
		// The learner had help, or read our answer, on the first case.
		return ResultHelped
	case second == ResultUnjudged:
		// A clear first case still counts when the second could not be judged.
		return first
	default:
		return second
	}
}

// isCold reports whether the learner has been away from a skill long enough for
// an answer to show memory.
func isCold(history []Session, skillID string, now time.Time) bool {
	return !slices.ContainsFunc(history, func(session Session) bool {
		return session.SkillID == skillID && now.Sub(session.UpdatedAt) < coldAfter
	})
}

func (s Skill) findCase(caseID string) (Case, bool) {
	for _, item := range s.Cases {
		if item.ID == caseID {
			return item, true
		}
	}
	return Case{}, false
}

func (s Skill) findEssential(caseID, essentialID string) (Essential, bool) {
	item, _ := s.findCase(caseID)
	for _, essential := range item.Essentials {
		if essential.ID == essentialID {
			return essential, true
		}
	}
	return Essential{}, false
}

func storedDiagnosis(id string, number int, diagnosis Diagnosis, now time.Time) StoredDiagnosis {
	return StoredDiagnosis{
		ID: id, Number: number, Diagnosis: diagnosis,
		Unavailable: diagnosis.Outcome == OutcomeUnsure && len(diagnosis.Causes) > 0,
		CreatedAt:   now,
	}
}

func unavailable(cause error) Diagnosis {
	return Diagnosis{Outcome: OutcomeUnsure, Causes: []error{cause}}
}
