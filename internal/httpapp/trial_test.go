package httpapp

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/VatsalP117/learnloom/internal/domain"
	"github.com/VatsalP117/learnloom/internal/practice"
	"github.com/VatsalP117/learnloom/internal/store"
	"github.com/google/uuid"
)

// The landing page shows the question before any request, so it has a copy.
func TestLandingPageAsksTheFirstQuestionOfThePack(t *testing.T) {
	pack, err := practice.LoadPack("ab-tests")
	if err != nil {
		t.Fatal(err)
	}
	page, err := os.ReadFile("../../web/src/landing/question.ts")
	if err != nil {
		t.Fatal(err)
	}
	if prompt := pack.Skills[0].Cases[0].Prompt; !strings.Contains(string(page), prompt) {
		t.Errorf("web/src/landing/question.ts does not contain %q", prompt)
	}
}

func TestTrialEndpoint(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := t.Context()
	database, err := store.Open(ctx, store.Config{URL: databaseURL, MaxConnections: 5})
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if err := database.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	service, err := practice.NewService(database, nil, practice.ServiceConfig{Deadline: time.Second})
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{
		cfg:   Config{ApexOrigin: "https://learnloom.test", CSRFSecret: uuid.NewString(), MaxRequestBodyBytes: 1 << 16},
		store: database, logger: slog.New(slog.DiscardHandler), practice: service,
	}
	token := strings.ReplaceAll(uuid.NewString()+uuid.NewString(), "-", "")
	body := func(token string) string {
		return `{"token":"` + token + `","submissionId":"` + uuid.NewString() + `","answer":"No.","confidence":50,"activeSeconds":9}`
	}
	call := func(origin, address, body string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, trialPath, strings.NewReader(body))
		request.Header.Set("Origin", origin)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("CF-Connecting-IP", address)
		response := httptest.NewRecorder()
		server.handleApex(response, request)
		return response
	}
	const origin = "https://learnloom.test"
	if got := call("https://elsewhere.test", "198.51.100.1", body(token)); got.Code != http.StatusForbidden {
		t.Errorf("another origin = %d", got.Code)
	}
	if got := call(origin, "198.51.100.1", body("short")); got.Code != http.StatusBadRequest {
		t.Errorf("bad token = %d", got.Code)
	}
	got := call(origin, "198.51.100.1", body(token))
	if got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"unavailable":true`) {
		t.Fatalf("trial = %d %s", got.Code, got.Body)
	}
	if strings.Contains(got.Body.String(), token) {
		t.Error("the response repeats the token")
	}

	account, err := database.SyncAccountIdentity(ctx, "clerk-test-"+uuid.NewString(),
		"claim@example.com", domain.AccountActive, time.Now().UTC().UnixMilli())
	if err != nil {
		t.Fatal(err)
	}
	claim := httptest.NewRequest(http.MethodPost, "/api/practice/claim", strings.NewReader(`{"token":"`+token+`","timeZone":"UTC"}`))
	claim = claim.WithContext(context.WithValue(claim.Context(), sessionKey{}, session{Account: domain.Account{ID: account.ID}}))
	claimed := httptest.NewRecorder()
	server.handleControl(claimed, claim)
	var view practice.View
	if err := json.Unmarshal(claimed.Body.Bytes(), &view); err != nil || claimed.Code != http.StatusOK || view.Answer != "No." {
		t.Fatalf("claim = %d %s", claimed.Code, claimed.Body)
	}

	for range trialVisitorLimit {
		call(origin, "198.51.100.2", body(strings.Repeat("ab", 32)))
	}
	if got := call(origin, "198.51.100.2", body(token)); got.Code != http.StatusTooManyRequests {
		t.Errorf("over the limit = %d", got.Code)
	}
	if got := call(origin, "198.51.100.3", body(strings.Repeat("cd", 32))); got.Code == http.StatusTooManyRequests {
		t.Error("one visitor's limit stopped another")
	}
}
