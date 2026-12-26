package practice

import (
	"context"
	"time"
)

// Receipt sets the first answer on a skill beside the one from day 30. Every
// number comes from stored attempts.
type Receipt struct {
	Subject   string      `json:"subject"`
	Skill     SkillView   `json:"skill"`
	Objective string      `json:"objective"`
	First     ReceiptSide `json:"first"`
	Last      ReceiptSide `json:"last"`
	// ActiveSeconds covers every finished session on the skill, including misses.
	ActiveSeconds int `json:"activeSeconds"`
	Sessions      int `json:"sessions"`
	// Results is the skill's column of the cloth, oldest first.
	Results []ResultView `json:"results"`
}

type ReceiptSide struct {
	SummaryCaseView
	Confidence *int      `json:"confidence"`
	AnsweredAt time.Time `json:"answeredAt"`
}

// Receipt returns ErrNotFound until the skill was solved unaided at day 30.
func (s *Service) Receipt(ctx context.Context, accountID, skillID string) (Receipt, error) {
	skill, ok := s.pack.findSkill(skillID)
	if !ok {
		return Receipt{}, ErrNotFound
	}
	history, err := s.repository.PracticeHistory(ctx, accountID, s.pack.ID)
	if err != nil {
		return Receipt{}, err
	}
	receipt := Receipt{
		Subject: s.pack.Name, Skill: SkillView{ID: skill.ID, Name: skill.Name},
		Objective: skill.Objective, Results: []ResultView{},
	}
	var firstID, lastID string
	for _, session := range history {
		if session.SkillID != skillID || session.CompletedAt == nil {
			continue
		}
		if firstID == "" {
			firstID = session.ID
		}
		receipt.Sessions++
		receipt.ActiveSeconds += session.ActiveSeconds
		receipt.Results = append(receipt.Results, ResultView{
			SessionID: session.ID, SkillID: skillID,
			Result: session.Result, CompletedAt: *session.CompletedAt,
		})
		if session.Stage == StageDay30 && session.Result == ResultUnaided {
			lastID = session.ID
			break
		}
	}
	if lastID == "" {
		return Receipt{}, ErrNotFound
	}
	if receipt.First, err = s.receiptSide(ctx, accountID, firstID, skill); err != nil {
		return Receipt{}, err
	}
	if receipt.Last, err = s.receiptSide(ctx, accountID, lastID, skill); err != nil {
		return Receipt{}, err
	}
	return receipt, nil
}

// receiptSide loads the whole session, because history leaves diagnoses out.
func (s *Service) receiptSide(
	ctx context.Context,
	accountID, sessionID string,
	skill Skill,
) (ReceiptSide, error) {
	session, err := s.repository.PracticeSession(ctx, accountID, sessionID)
	if err != nil {
		return ReceiptSide{}, err
	}
	if len(session.Attempts) == 0 {
		return ReceiptSide{}, ErrNotFound
	}
	return ReceiptSide{
		SummaryCaseView: s.summary(session, skill).Cases[0],
		Confidence:      session.Attempts[0].Confidence,
		AnsweredAt:      session.Attempts[0].CreatedAt,
	}, nil
}

// ReturnQuestion is the case a return email shows. Start picks the same one.
func (s *Service) ReturnQuestion(
	ctx context.Context,
	accountID, skillID string,
) (SkillView, CaseView, error) {
	skill, ok := s.pack.findSkill(skillID)
	if !ok {
		return SkillView{}, CaseView{}, ErrNotFound
	}
	history, err := s.repository.PracticeHistory(ctx, accountID, s.pack.ID)
	if err != nil {
		return SkillView{}, CaseView{}, err
	}
	var caseID string
	if open, ok := openSession(history, skillID); ok {
		caseID = open.CaseID
	} else if unseen := unseenCases(skill, history); len(unseen) > 0 {
		caseID = unseen[0]
	}
	item, ok := skill.findCase(caseID)
	if !ok {
		return SkillView{}, CaseView{}, ErrNoCases
	}
	return SkillView{ID: skill.ID, Name: skill.Name},
		CaseView{Setting: item.Setting, Prompt: item.Prompt}, nil
}
