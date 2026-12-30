package admind

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func exchangeServer(t *testing.T) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		query := request.URL.Query()
		if request.URL.Path != "/admin/api/run/llm-call" || query.Get("id") != "call-1" {
			http.NotFound(responseWriter, request)
			return
		}
		if query.Get("viewerEmail") != "admin@example.com" || query.Get("viewerIsAdmin") != "true" {
			http.Error(responseWriter, "this run is somebody else's", http.StatusForbidden)
			return
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.Write([]byte(`{"request":{"prompt":"private prompt"}}`))
	}))
}

func readExchangeAs(t *testing.T, viewerEmail string, isViewerAdmin bool) *httptest.ResponseRecorder {
	t.Helper()
	blueclaw := exchangeServer(t)
	defer blueclaw.Close()
	service := NewService(Configuration{BlueclawBaseURL: blueclaw.URL})
	responseRecorder := httptest.NewRecorder()
	service.proxyAdminOnlyRunsRead(responseRecorder, httptest.NewRequest(http.MethodGet, "/runs/api/llm-call?id=call-1&viewerEmail=admin@example.com&viewerIsAdmin=true", nil), viewerEmail, isViewerAdmin, "/admin/api/run/llm-call", "id")
	return responseRecorder
}

func TestAnAdminReadsWhatACallWasSent(t *testing.T) {
	if response := readExchangeAs(t, "admin@example.com", true); response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "private prompt") {
		t.Fatalf("expected the exchange, got %d %s", response.Code, response.Body.String())
	}
}

func TestBlueclawIsToldWhoReallyAsksAndItsRefusalIsPassedOn(t *testing.T) {
	if response := readExchangeAs(t, "other-admin@example.com", true); response.Code != http.StatusForbidden || !strings.Contains(response.Body.String(), "somebody else's") {
		t.Fatalf("expected the refusal, got %d %s", response.Code, response.Body.String())
	}
}

func TestAMemberCannotReadWhatACallWasSent(t *testing.T) {
	if response := readExchangeAs(t, "member@example.com", false); response.Code != http.StatusForbidden || strings.Contains(response.Body.String(), "private prompt") {
		t.Fatalf("expected a member refused, got %d %s", response.Code, response.Body.String())
	}
}
