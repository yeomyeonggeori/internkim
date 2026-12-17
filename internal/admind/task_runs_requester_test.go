package admind

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestTaskRunListNarrowsAnAdminToTheirOwnRunsWhenAskedForMe(t *testing.T) {
	cases := []struct {
		name          string
		path          string
		wantAdminView string
	}{
		{name: "everyone", path: "/runs/api?limit=100", wantAdminView: "true"},
		{name: "own", path: "/runs/api?limit=100&requester=me", wantAdminView: "false"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			var received url.Values
			blueclaw := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
				if request.URL.Path != "/admin/api/run" {
					t.Fatalf("Blueclaw request = %s %s", request.Method, request.URL.Path)
				}
				received = request.URL.Query()
				responseWriter.Header().Set("Content-Type", "application/json")
				_, _ = responseWriter.Write([]byte(`[]`))
			}))
			defer blueclaw.Close()
			configuration := taskRetryTestConfiguration(t, "admin@example.com")
			configuration.BlueclawBaseURL = blueclaw.URL
			service := NewService(configuration)
			seatAdministratorInTheCompanyForTest(t, service, "admin@example.com")
			request := httptest.NewRequest(http.MethodGet, testCase.path, nil)
			request.Header.Set(requesterEmailHeader, "admin@example.com")
			response := httptest.NewRecorder()
			markRequestsAsAssertedByTheListener(service.router()).ServeHTTP(response, request)
			if response.Code != http.StatusOK {
				t.Fatalf("run list answered %d: %s", response.Code, response.Body.String())
			}
			if received.Get("viewerIsAdmin") != testCase.wantAdminView || received.Get("viewerEmail") != "admin@example.com" {
				t.Fatalf("Blueclaw was asked for viewer %q as admin %q", received.Get("viewerEmail"), received.Get("viewerIsAdmin"))
			}
			if received.Has("requester") {
				t.Fatal("the requester filter reached Blueclaw instead of being answered here")
			}
		})
	}
}

func TestTaskRunListRefusesARequesterOtherThanMe(t *testing.T) {
	blueclaw := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		t.Fatalf("Blueclaw was asked %s although the requester was refused", request.URL.String())
	}))
	defer blueclaw.Close()
	configuration := taskRetryTestConfiguration(t, "admin@example.com")
	configuration.BlueclawBaseURL = blueclaw.URL
	service := NewService(configuration)
	seatAdministratorInTheCompanyForTest(t, service, "admin@example.com")
	for _, requester := range []string{"all", "someone@example.com", ""} {
		request := httptest.NewRequest(http.MethodGet, "/runs/api?requester="+url.QueryEscape(requester), nil)
		request.Header.Set(requesterEmailHeader, "admin@example.com")
		response := httptest.NewRecorder()
		markRequestsAsAssertedByTheListener(service.router()).ServeHTTP(response, request)
		if response.Code != http.StatusBadRequest {
			t.Fatalf("requester %q answered %d, want 400", requester, response.Code)
		}
	}
}
