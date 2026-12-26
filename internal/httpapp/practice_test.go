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

func TestPracticeEndpoints(t *testing.T) {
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
	learner := func() string {
		account, err := database.SyncAccountIdentity(ctx, "clerk-test-"+uuid.NewString(),
			"practice@example.com", domain.AccountActive, time.Now().UTC().UnixMilli())
		if err != nil {
			t.Fatal(err)
		}
		return account.ID
	}
	accountID, otherID := learner(), learner()
	// No model: answers are saved and reported as not checked.
	service, err := practice.NewService(database, nil, practice.ServiceConfig{Deadline: time.Second})
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{
		cfg:   Config{MaxRequestBodyBytes: 1 << 16},
		store: database, logger: slog.New(slog.DiscardHandler),
	}
	call := func(account, method, path, body string, want int) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, "/api/practice"+path, strings.NewReader(body))
		request = request.WithContext(context.WithValue(request.Context(), sessionKey{},
			session{Account: domain.Account{ID: account}}))
		response := httptest.NewRecorder()
		server.handleControl(response, request)
		if response.Code != want {
			t.Fatalf("%s %s = %d %s, want %d", method, path, response.Code, response.Body, want)
		}
		var decoded map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &decoded); err != nil {
			t.Fatal(err)
		}
		return decoded
	}

	call(accountID, http.MethodGet, "", "", http.StatusNotFound)
	server.SetPractice(service)

	view := call(accountID, http.MethodPost, "/sessions", `{}`, http.StatusOK)
	path := "/sessions/" + view["id"].(string)
	if view["step"] != "answer" || view["hint"] != "" || view["feedback"] != nil {
		t.Fatalf("first view gives something away: %v", view)
	}
	call(otherID, http.MethodGet, path, "", http.StatusNotFound)
	call(otherID, http.MethodPost, path+"/hint", `{}`, http.StatusNotFound)
	call(accountID, http.MethodGet, "/sessions/not-a-uuid", "", http.StatusNotFound)
	call(accountID, http.MethodGet, path+"/hint", "", http.StatusMethodNotAllowed)
	call(accountID, http.MethodPost, path+"/other", `{}`, http.StatusNotFound)
	call(accountID, http.MethodPost, path+"/attempts", `{"submissionId":"1","answer":"x"}`, http.StatusBadRequest)
	call(accountID, http.MethodPost, path+"/attempts",
		`{"submissionId":"`+uuid.NewString()+`","answer":" "}`, http.StatusBadRequest)
	call(accountID, http.MethodPost, path+"/continue", `{}`, http.StatusConflict)

	call(accountID, http.MethodGet, "/receipts/p-values", "", http.StatusNotFound)
	call(accountID, http.MethodPost, "/receipts/p-values", `{}`, http.StatusMethodNotAllowed)

	submission := `{"submissionId":"` + uuid.NewString() + `","answer":"No.","confidence":80,"activeSeconds":3}`
	for range 2 {
		view = call(accountID, http.MethodPost, path+"/attempts", submission, http.StatusOK)
		feedback, _ := view["feedback"].(map[string]any)
		if view["answer"] != "No." || feedback["unavailable"] != true {
			t.Fatalf("view = %v", view)
		}
	}
	call(accountID, http.MethodPost, path+"/continue", `{}`, http.StatusOK)
	overview := call(accountID, http.MethodGet, "", "", http.StatusOK)
	if next := overview["next"].(map[string]any); next["sessionId"] != view["id"] {
		t.Errorf("overview = %v", overview)
	}
}
