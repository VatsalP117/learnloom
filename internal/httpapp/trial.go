package httpapp

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"
	"time"

	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/google/uuid"
)

const (
	trialPath = "/api/try"
	// trialVisitorLimit is for one address in one hour. An office can share one.
	trialVisitorLimit = 20
	// trialDailyLimit is for everyone together. It caps what strangers can spend
	// on the model even if they get around the limit above.
	trialDailyLimit = 2000
	trialBodyLimit  = 16 << 10
)

// handleTrial reads one answer on the landing page without an account. It is the
// only write on the apex host.
func (s *Server) handleTrial(response http.ResponseWriter, request *http.Request) {
	if s.practice == nil {
		writeProblem(response, http.StatusNotFound, "not_found", "The requested resource was not found.")
		return
	}
	if request.Method != http.MethodPost {
		methodNotAllowed(response, http.MethodPost)
		return
	}
	if request.Header.Get("Origin") != s.cfg.ApexOrigin {
		writeProblem(response, http.StatusForbidden, "origin_rejected", "The request origin is not allowed.")
		return
	}
	if !strings.HasPrefix(request.Header.Get("Content-Type"), "application/json") {
		writeProblem(response, http.StatusUnsupportedMediaType, "unsupported_media_type", "JSON is required.")
		return
	}
	var body struct {
		Token         string `json:"token"`
		SubmissionID  string `json:"submissionId"`
		Answer        string `json:"answer"`
		NoIdea        bool   `json:"noIdea"`
		Confidence    *int   `json:"confidence"`
		ActiveSeconds int    `json:"activeSeconds"`
	}
	if !decodeJSON(response, request, trialBodyLimit, &body) {
		return
	}
	tokenHash, ok := hashTrialToken(body.Token)
	if _, err := uuid.Parse(body.SubmissionID); err != nil || !ok {
		writeProblem(response, http.StatusBadRequest, "invalid_request", "The answer could not be read. Reload the page and try again.")
		return
	}
	ctx, now := request.Context(), time.Now().UTC()
	for _, limit := range []struct {
		key, action string
		window      time.Duration
		requests    int
	}{
		{s.visitorKey(request), "practice_trial", time.Hour, trialVisitorLimit},
		{"everyone", "practice_trial_total", 24 * time.Hour, trialDailyLimit},
	} {
		allowed, err := s.store.AllowRequest(ctx, limit.key, limit.action, limit.window, limit.requests, now)
		if err != nil {
			s.internalError(response, request, err)
			return
		}
		if !allowed {
			s.metrics.rateLimited.Add(1)
			writeProblem(response, http.StatusTooManyRequests, "rate_limited",
				"Too many people are trying this right now. Make a free account to answer it there.")
			return
		}
	}
	view, err := s.practice.Try(ctx, tokenHash, practice.Submission{
		ID: body.SubmissionID, Answer: body.Answer, NoIdea: body.NoIdea,
		Confidence: body.Confidence, ActiveSeconds: body.ActiveSeconds,
	})
	s.writePractice(response, request, view, err)
}

// hashTrialToken accepts only the 32 random bytes the page makes.
func hashTrialToken(token string) (string, bool) {
	raw, err := hex.DecodeString(token)
	if err != nil || len(raw) != sha256.Size {
		return "", false
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]), true
}

// visitorKey counts requests from one address without storing the address. The
// header comes from Cloudflare. Someone who reaches the server without passing
// through it can fake the header, which is why there is also a total limit.
func (s *Server) visitorKey(request *http.Request) string {
	address := strings.TrimSpace(request.Header.Get("CF-Connecting-IP"))
	if address == "" {
		address = clientAddress(request)
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.CSRFSecret))
	_, _ = mac.Write([]byte("learnloom-trial\x00" + address))
	return hex.EncodeToString(mac.Sum(nil))
}
