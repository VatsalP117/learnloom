package practice

import (
	"slices"
	"time"
)

// View is everything the screen needs for the current step, and nothing the
// learner has not earned yet. The hint, the essentials, the repair and the full
// answer appear only when the session reaches them.
type View struct {
	ID       string    `json:"id"`
	Subject  string    `json:"subject"`
	Skill    SkillView `json:"skill"`
	Step     Step      `json:"step"`
	Position int       `json:"position"`
	Case     CaseView  `json:"case"`
	// Hint is empty until the learner asks for it.
	Hint     string        `json:"hint"`
	FollowUp string        `json:"followUp"`
	Answer   string        `json:"answer"`
	Feedback *FeedbackView `json:"feedback"`
	Summary  *SummaryView  `json:"summary"`
	// MaxAnswerLength is in characters.
	MaxAnswerLength int `json:"maxAnswerLength"`
}

type SkillView struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type CaseView struct {
	Setting string `json:"setting"`
	Prompt  string `json:"prompt"`
}

type FeedbackView struct {
	DiagnosisID string       `json:"diagnosisId"`
	Outcome     Outcome      `json:"outcome"`
	Unavailable bool         `json:"unavailable"`
	CanRecheck  bool         `json:"canRecheck"`
	Disputed    bool         `json:"disputed"`
	Confidence  *int         `json:"confidence"`
	Quote       string       `json:"quote"`
	Break       string       `json:"break"`
	Mend        string       `json:"mend"`
	Missing     []string     `json:"missing"`
	Sources     []SourceView `json:"sources"`
	FullAnswer  string       `json:"fullAnswer"`
	// Next is "case" when another case follows and "close" when none does.
	Next string `json:"next"`
}

type SourceView struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

type SummaryView struct {
	Result        Result            `json:"result"`
	Objective     string            `json:"objective"`
	ActiveSeconds int               `json:"activeSeconds"`
	Cases         []SummaryCaseView `json:"cases"`
}

type SummaryCaseView struct {
	CaseView
	Answer string `json:"answer"`
	Quote  string `json:"quote"`
	Result Result `json:"result"`
	Help   Help   `json:"help"`
}

func (s *Service) view(session Session) (View, error) {
	skill, item, ok := s.pack.FindCase(session.CaseID)
	if !ok {
		return View{}, ErrNotFound
	}
	view := View{
		ID: session.ID, Subject: s.pack.Name,
		Skill: SkillView{ID: skill.ID, Name: skill.Name},
		Step:  session.Step, Position: session.Position,
		Case:            CaseView{Setting: item.Setting, Prompt: item.Prompt},
		Answer:          session.gradedAnswer(session.Position),
		MaxAnswerLength: MaxSubmissionRunes,
	}
	if session.HintShown {
		view.Hint = item.Hint
	}
	if essential, ok := skill.findEssential(item.ID, session.FollowUpEssentialID); ok {
		view.FollowUp = essential.FollowUp
	}
	switch session.Step {
	case StepFeedback:
		view.Feedback = s.feedback(session, skill, item)
	case StepDone:
		view.Summary = s.summary(session, skill)
	}
	return view, nil
}

func (s *Service) feedback(session Session, skill Skill, item Case) *FeedbackView {
	last, _ := session.lastAttempt()
	diagnosis, ok := last.diagnosis()
	if !ok {
		return nil
	}
	feedback := &FeedbackView{
		DiagnosisID: diagnosis.ID, Outcome: diagnosis.Outcome,
		Unavailable: diagnosis.Unavailable, CanRecheck: session.canRecheck(),
		Disputed: diagnosis.Disputed, Confidence: last.Confidence,
		Quote: diagnosis.Quote, FullAnswer: item.ReferenceAnswer,
		Missing: []string{}, Sources: []SourceView{}, Next: "close",
	}
	if session.needsNewCase() {
		feedback.Next = "case"
	}
	if misconception, ok := skill.FindMisconception(diagnosis.MisconceptionID); ok {
		feedback.Break, feedback.Mend = misconception.Break, misconception.Mend
		for _, source := range s.pack.Sources {
			if slices.Contains(misconception.SourceIDs, source.ID) {
				feedback.Sources = append(feedback.Sources, SourceView{Title: source.Title, URL: source.URL})
			}
		}
	}
	for _, essentialID := range diagnosis.MissingEssentialIDs {
		if essential, ok := skill.findEssential(item.ID, essentialID); ok {
			feedback.Missing = append(feedback.Missing, essential.FollowUp)
		}
	}
	return feedback
}

func (s *Service) summary(session Session, skill Skill) *SummaryView {
	summary := &SummaryView{
		Result: session.Result, Objective: skill.Objective,
		ActiveSeconds: session.ActiveSeconds, Cases: []SummaryCaseView{},
	}
	for position := 1; position <= session.Position; position++ {
		view := SummaryCaseView{
			Answer: session.gradedAnswer(position), Result: session.caseResult(position),
		}
		for _, attempt := range session.Attempts {
			if attempt.Position != position {
				continue
			}
			view.Help = attempt.Help
			if item, ok := skill.findCase(attempt.CaseID); ok {
				view.CaseView = CaseView{Setting: item.Setting, Prompt: item.Prompt}
			}
			if diagnosis, ok := attempt.diagnosis(); ok && !diagnosis.Disputed {
				view.Quote = diagnosis.Quote
			}
		}
		summary.Cases = append(summary.Cases, view)
	}
	return summary
}

// Overview is the learner's cloth and the next thing to do.
type Overview struct {
	Subject string `json:"subject"`
	// Reviewed is false until a person has checked the pack.
	Reviewed bool        `json:"reviewed"`
	Skills   []SkillView `json:"skills"`
	// Results has one entry for each finished session, oldest first.
	Results []ResultView `json:"results"`
	// Next is null when every skill has been tried.
	Next *NextView `json:"next"`
}

type ResultView struct {
	SessionID   string    `json:"sessionId"`
	SkillID     string    `json:"skillId"`
	Result      Result    `json:"result"`
	CompletedAt time.Time `json:"completedAt"`
}

type NextView struct {
	// SessionID is set when a session is already under way.
	SessionID string    `json:"sessionId"`
	Skill     SkillView `json:"skill"`
}

func (s *Service) overview(history []Session) Overview {
	overview := Overview{
		Subject: s.pack.Name, Reviewed: s.pack.ReviewStatus == ReviewStatusReviewed,
		Skills: []SkillView{}, Results: []ResultView{},
	}
	for _, skill := range s.pack.Skills {
		overview.Skills = append(overview.Skills, SkillView{ID: skill.ID, Name: skill.Name})
	}
	for _, session := range history {
		if session.CompletedAt != nil {
			overview.Results = append(overview.Results, ResultView{
				SessionID: session.ID, SkillID: session.SkillID,
				Result: session.Result, CompletedAt: *session.CompletedAt,
			})
			continue
		}
		if skill, _, ok := s.pack.FindCase(session.CaseID); ok {
			overview.Next = &NextView{
				SessionID: session.ID, Skill: SkillView{ID: skill.ID, Name: skill.Name},
			}
		}
	}
	if overview.Next == nil {
		if skill, ok := s.nextSkill(history); ok {
			overview.Next = &NextView{Skill: SkillView{ID: skill.ID, Name: skill.Name}}
		}
	}
	return overview
}
