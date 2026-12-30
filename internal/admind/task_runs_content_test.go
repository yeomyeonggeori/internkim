package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type heardByBlueclaw struct {
	path string
	body map[string]any
}

func postRunContent(t *testing.T, path string, body string, status int) (heardByBlueclaw, *httptest.ResponseRecorder) {
	t.Helper()
	var heard heardByBlueclaw
	blueclaw := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		heard.path = request.URL.Path
		_ = json.NewDecoder(request.Body).Decode(&heard.body)
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(status)
		_, _ = responseWriter.Write([]byte(`{"state":"requested"}`))
	}))
	defer blueclaw.Close()
	configuration := taskRetryTestConfiguration(t, "admin@example.com")
	configuration.BlueclawBaseURL = blueclaw.URL
	service := NewService(configuration)
	seatAdministratorInTheCompanyForTest(t, service, "admin@example.com")
	request := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	request.Header.Set(requesterEmailHeader, "admin@example.com")
	response := httptest.NewRecorder()
	markRequestsAsAssertedByTheListener(service.router()).ServeHTTP(response, request)
	return heard, response
}

func TestAskingForARunNamesTheOneWhoIsSignedIn(t *testing.T) {
	heard, response := postRunContent(t, runContentRequestPath, `{"taskRunID":"run-1","viewerEmail":"forged@example.com","viewerIsAdmin":false}`, http.StatusOK)

	if response.Code != http.StatusOK || heard.path != "/admin/api/run/content/request" {
		t.Fatalf("Blueclaw heard %s and the answer was %d", heard.path, response.Code)
	}
	if heard.body["taskRunID"] != "run-1" || heard.body["viewerEmail"] != "admin@example.com" || heard.body["viewerIsAdmin"] != true || heard.body["pageURL"] != "https://app.example.test/runs/run-1" {
		t.Fatalf("Blueclaw was told %v", heard.body)
	}
}

func TestDecidingOnARunNamesTheOneWhoIsSignedIn(t *testing.T) {
	heard, _ := postRunContent(t, runContentDecidePath, `{"taskRunID":"run-1","readerPersonID":"person-2","isShared":false,"viewerEmail":"forged@example.com"}`, http.StatusOK)

	if heard.path != "/admin/api/run/content/answer" || heard.body["readerPersonID"] != "person-2" || heard.body["isShared"] != false || heard.body["viewerEmail"] != "admin@example.com" {
		t.Fatalf("Blueclaw heard %s %v", heard.path, heard.body)
	}
}

func TestARefusalAboutARunIsPassedOnAsItIs(t *testing.T) {
	if _, response := postRunContent(t, runContentRequestPath, `{"taskRunID":"run-1"}`, http.StatusConflict); response.Code != http.StatusConflict {
		t.Fatalf("the refusal became %d", response.Code)
	}
	if heard, response := postRunContent(t, runContentRequestPath, `not a document`, http.StatusOK); response.Code != http.StatusBadRequest || heard.path != "" {
		t.Fatalf("an unreadable request reached %q and was answered %d", heard.path, response.Code)
	}
}
