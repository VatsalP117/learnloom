package httpapp

import (
	"errors"
	"net/http"
	"time"

	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/google/uuid"
)

// SetPractice turns on the practice endpoints.
func (s *Server) SetPractice(service *practice.Service) {
	s.practice = service
}

// handlePractice serves /api/practice. route starts after "practice".
func (s *Server) handlePractice(response http.ResponseWriter, request *http.Request, route []string) {
	if s.practice == nil {
		writeProblem(response, http.StatusNotFound, "not_found", "The requested resource was not found.")
		return
	}
	accountID := sessionFrom(request.Context()).Account.ID
	ctx := request.Context()
	switch {
	case len(route) == 0:
		if request.Method != http.MethodGet {
			methodNotAllowed(response, http.MethodGet)
			return
		}
		overview, err := s.practice.Overview(ctx, accountID)
		s.writePractice(response, request, overview, err)
	case len(route) == 1 && route[0] == "sessions":
		if request.Method != http.MethodPost {
			methodNotAllowed(response, http.MethodPost)
			return
		}
		var body struct {
			SkillID  string `json:"skillId"`
			TimeZone string `json:"timeZone"`
		}
		if !decodeJSON(response, request, s.cfg.MaxRequestBodyBytes, &body) ||
			!s.allowAction(response, request, "practice_step", time.Hour, 240) {
			return
		}
		view, err := s.practice.Start(ctx, accountID, body.SkillID, body.TimeZone)
		s.writePractice(response, request, view, err)
	case len(route) == 1 && route[0] == "claim":
		if request.Method != http.MethodPost {
			methodNotAllowed(response, http.MethodPost)
			return
		}
		var body struct {
			Token    string `json:"token"`
			TimeZone string `json:"timeZone"`
		}
		if !decodeJSON(response, request, s.cfg.MaxRequestBodyBytes, &body) ||
			!s.allowAction(response, request, "practice_step", time.Hour, 240) {
			return
		}
		tokenHash, ok := hashTrialToken(body.Token)
		if !ok {
			writeProblem(response, http.StatusBadRequest, "invalid_request", "That answer could not be found.")
			return
		}
		view, err := s.practice.Claim(ctx, accountID, tokenHash, body.TimeZone)
		s.writePractice(response, request, view, err)
	case len(route) == 2 && route[0] == "sessions":
		if request.Method != http.MethodGet {
			methodNotAllowed(response, http.MethodGet)
			return
		}
		view, err := s.practice.Session(ctx, accountID, route[1])
		s.writePractice(response, request, view, err)
	case len(route) == 3 && route[0] == "sessions":
		if request.Method != http.MethodPost {
			methodNotAllowed(response, http.MethodPost)
			return
		}
		s.handlePracticeStep(response, request, accountID, route[1], route[2])
	case len(route) == 2 && route[0] == "receipts":
		if request.Method != http.MethodGet {
			methodNotAllowed(response, http.MethodGet)
			return
		}
		receipt, err := s.practice.Receipt(ctx, accountID, route[1])
		s.writePractice(response, request, receipt, err)
	default:
		writeProblem(response, http.StatusNotFound, "not_found", "The requested resource was not found.")
	}
}

func (s *Server) handlePracticeStep(
	response http.ResponseWriter,
	request *http.Request,
	accountID, sessionID, action string,
) {
	var body struct {
		SubmissionID  string `json:"submissionId"`
		Answer        string `json:"answer"`
		NoIdea        bool   `json:"noIdea"`
		Confidence    *int   `json:"confidence"`
		ActiveSeconds int    `json:"activeSeconds"`
		DiagnosisID   string `json:"diagnosisId"`
		Note          string `json:"note"`
	}
	if !decodeJSON(response, request, s.cfg.MaxRequestBodyBytes, &body) {
		return
	}
	var (
		ctx  = request.Context()
		view practice.View
		err  error
	)
	// Answers and checks call a model, so they have a lower limit.
	calls, limit := "practice_step", 240
	if action == "attempts" || action == "check" {
		calls, limit = "practice_check", 60
	}
	switch action {
	case "attempts", "check", "hint", "disputes", "continue":
	default:
		writeProblem(response, http.StatusNotFound, "not_found", "The requested resource was not found.")
		return
	}
	if !s.allowAction(response, request, calls, time.Hour, limit) {
		return
	}
	switch action {
	case "attempts":
		if _, parseErr := uuid.Parse(body.SubmissionID); parseErr != nil {
			writeProblem(response, http.StatusBadRequest, "invalid_request", "submissionId must be a UUID.")
			return
		}
		view, err = s.practice.Submit(ctx, accountID, sessionID, practice.Submission{
			ID: body.SubmissionID, Answer: body.Answer, NoIdea: body.NoIdea,
			Confidence: body.Confidence, ActiveSeconds: body.ActiveSeconds,
		})
	case "check":
		view, err = s.practice.Check(ctx, accountID, sessionID)
	case "hint":
		view, err = s.practice.Hint(ctx, accountID, sessionID)
	case "disputes":
		view, err = s.practice.Dispute(ctx, accountID, sessionID, body.DiagnosisID, body.Note)
	case "continue":
		view, err = s.practice.Continue(ctx, accountID, sessionID, body.ActiveSeconds)
	}
	s.writePractice(response, request, view, err)
}

func (s *Server) writePractice(
	response http.ResponseWriter,
	request *http.Request,
	value any,
	err error,
) {
	switch {
	case err == nil:
		writeJSON(response, http.StatusOK, value)
	case errors.Is(err, practice.ErrNotFound):
		writeProblem(response, http.StatusNotFound, "not_found", "We could not find that.")
	case errors.Is(err, practice.ErrNoCases):
		writeProblem(response, http.StatusConflict, "practice_exhausted", "You have tried every question we have for this skill.")
	case errors.Is(err, practice.ErrNothingDue):
		writeProblem(response, http.StatusConflict, "practice_not_due", "Nothing is due yet. Waiting is part of how this works.")
	case errors.Is(err, practice.ErrStale), errors.Is(err, practice.ErrWrongStep):
		writeProblem(response, http.StatusConflict, "conflict", "This session has moved on. Reload to see where it is.")
	case errors.Is(err, practice.ErrInvalidSubmission):
		writeProblem(response, http.StatusBadRequest, "invalid_request", "Write an answer within the length limit.")
	default:
		s.internalError(response, request, err)
	}
}
