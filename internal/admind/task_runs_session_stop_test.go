package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type receivedThreadCancel struct {
	ThreadConversationID string   `json:"threadConversationID"`
	ThreadReplyTargetID  string   `json:"threadReplyTargetID"`
	RequesterEmail       string   `json:"requesterEmail"`
	TaskRunIDs           []string `json:"taskRunIDs"`
}

func stopSessionThroughAdmind(t *testing.T, viewerEmail string, isAdministrator bool, body string, cancelledCount int) (*httptest.ResponseRecorder, receivedThreadCancel, bool) {
	t.Helper()
	var received receivedThreadCancel
	isAsked := false
	blueclaw := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost || request.URL.Path != "/admin/api/run/cancel" {
			t.Fatalf("Blueclaw request = %s %s", request.Method, request.URL.Path)
		}
		isAsked = true
		if json.NewDecoder(request.Body).Decode(&received) != nil {
			t.Fatal("Blueclaw received malformed JSON")
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(responseWriter).Encode(map[string]int{"cancelledTaskRunCount": cancelledCount})
	}))
	t.Cleanup(blueclaw.Close)
	configuration := taskRetryTestConfiguration(t, "admin@example.com")
	configuration.BlueclawBaseURL = blueclaw.URL
	service := NewService(configuration)
	if isAdministrator {
		seatAdministratorInTheCompanyForTest(t, service, viewerEmail)
	} else {
		seatAdministratorInTheCompanyForTest(t, service, "admin@example.com", memberForTest(viewerEmail, "박예시", "member"))
	}
	request := httptest.NewRequest(http.MethodPost, "/runs/api/session/stop", strings.NewReader(body))
	request.Header.Set(requesterEmailHeader, viewerEmail)
	response := httptest.NewRecorder()
	markRequestsAsAssertedByTheListener(service.router()).ServeHTTP(response, request)
	return response, received, isAsked
}

const aSession = `{"conversationID":"direct-1","threadRootID":"root-1"}`

func TestAMemberStopsTheirOwnRunsInOneSession(t *testing.T) {
	response, received, _ := stopSessionThroughAdmind(t, "member@example.com", false, aSession, 2)
	if response.Code != http.StatusOK {
		t.Fatalf("session stop answered %d: %s", response.Code, response.Body.String())
	}
	if received.ThreadConversationID != "buzz:direct-1" || received.ThreadReplyTargetID != "buzz:direct-1:root-1" {
		t.Fatalf("Blueclaw was asked about the thread %#v, want the addresses chatd gives it", received)
	}
	if received.RequesterEmail != "member@example.com" || len(received.TaskRunIDs) != 0 {
		t.Fatalf("Blueclaw was asked to cancel %#v", received)
	}
	if !strings.Contains(response.Body.String(), `"stoppedRunCount":2`) {
		t.Fatalf("session stop answered %s", response.Body.String())
	}
}

func TestAnAdministratorStopsEveryonesRunsInOneSession(t *testing.T) {
	_, received, _ := stopSessionThroughAdmind(t, "admin@example.com", true, aSession, 3)
	if received.RequesterEmail != "" {
		t.Fatalf("an administrator's session stop was narrowed to %q", received.RequesterEmail)
	}
}

func TestSessionStopRefusesAHalfNamedSession(t *testing.T) {
	for _, body := range []string{"not-json", `{}`, `{"conversationID":"direct-1"}`, `{"threadRootID":"root-1"}`} {
		response, _, isAsked := stopSessionThroughAdmind(t, "admin@example.com", true, body, 0)
		if response.Code != http.StatusBadRequest || isAsked {
			t.Fatalf("session stop body %q answered %d and asked Blueclaw=%v, want 400 without asking", body, response.Code, isAsked)
		}
	}
}
