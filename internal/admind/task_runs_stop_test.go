package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type receivedTaskCancel struct {
	TaskRunIDs     []string `json:"taskRunIDs"`
	RequesterEmail string   `json:"requesterEmail"`
}

func stopThroughAdmind(t *testing.T, viewerEmail string, isAdministrator bool, cancelledCount int) (*httptest.ResponseRecorder, receivedTaskCancel) {
	t.Helper()
	var received receivedTaskCancel
	blueclaw := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost || request.URL.Path != "/admin/api/run/cancel" {
			t.Fatalf("Blueclaw request = %s %s", request.Method, request.URL.Path)
		}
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
	request := httptest.NewRequest(http.MethodPost, "/runs/api/stop", strings.NewReader(`{"taskRunID":"run-1"}`))
	request.Header.Set(requesterEmailHeader, viewerEmail)
	response := httptest.NewRecorder()
	markRequestsAsAssertedByTheListener(service.router()).ServeHTTP(response, request)
	return response, received
}

func TestAMemberStopsOnlyTheirOwnRun(t *testing.T) {
	response, received := stopThroughAdmind(t, "member@example.com", false, 1)
	if response.Code != http.StatusOK {
		t.Fatalf("stop answered %d: %s", response.Code, response.Body.String())
	}
	if len(received.TaskRunIDs) != 1 || received.TaskRunIDs[0] != "run-1" || received.RequesterEmail != "member@example.com" {
		t.Fatalf("Blueclaw was asked to cancel %#v", received)
	}
	if !strings.Contains(response.Body.String(), `"isStopped":true`) {
		t.Fatalf("stop answered %s", response.Body.String())
	}
}

func TestAnAdministratorStopsAnyonesRun(t *testing.T) {
	_, received := stopThroughAdmind(t, "admin@example.com", true, 1)
	if received.RequesterEmail != "" {
		t.Fatalf("an administrator's stop was narrowed to %q", received.RequesterEmail)
	}
}

func TestARunThatHadEndedIsNotStopped(t *testing.T) {
	response, _ := stopThroughAdmind(t, "member@example.com", false, 0)
	if !strings.Contains(response.Body.String(), `"isStopped":false`) {
		t.Fatalf("stop of an ended run answered %s", response.Body.String())
	}
}

func TestTaskRunStopRejectsAMissingTaskRunID(t *testing.T) {
	service := NewService(taskRetryTestConfiguration(t, "admin@example.com"))
	seatAdministratorInTheCompanyForTest(t, service, "admin@example.com")
	for _, body := range []string{"not-json", `{}`} {
		request := httptest.NewRequest(http.MethodPost, "/runs/api/stop", strings.NewReader(body))
		request.Header.Set(requesterEmailHeader, "admin@example.com")
		response := httptest.NewRecorder()
		markRequestsAsAssertedByTheListener(service.router()).ServeHTTP(response, request)
		if response.Code != http.StatusBadRequest {
			t.Fatalf("stop body %q answered %d, want 400", body, response.Code)
		}
	}
}
