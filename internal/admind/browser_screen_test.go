package admind

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestABrowserIsAskedAboutOnlyForThePersonTheRelayAsserts(t *testing.T) {
	directoryPath, errorValue := os.MkdirTemp("/tmp", "ik-screen-*")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { _ = os.RemoveAll(directoryPath) })
	socketPath := filepath.Join(directoryPath, "capability.sock")
	listener, errorValue := net.Listen("unix", socketPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	asked := map[string]any{}
	askedAt := ""
	server := &http.Server{Handler: http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		askedAt = request.URL.Path
		_ = json.NewDecoder(request.Body).Decode(&asked)
		writer.WriteHeader(http.StatusNotFound)
		_, _ = writer.Write([]byte(`{"error":"no browser"}`))
	})}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	service := newTaskAuthorizationTestService(t)
	service.Configuration.CapabilitySocketPath = socketPath
	posted := func() *http.Request {
		request := httptest.NewRequest(http.MethodPost, browserScreenPath+"look", strings.NewReader(`{"requesterEmail":"other@example.com","place":"company"}`))
		request.Header.Set(requesterEmailHeader, "Sample@Example.com")
		return request
	}

	refused, answered := httptest.NewRecorder(), httptest.NewRecorder()
	service.handleBrowserScreen(refused, posted())
	service.handleBrowserScreen(answered, arrivingOnTheRequesterSocket(posted()))

	if refused.Code != http.StatusForbidden {
		t.Fatalf("a request outside the relay's socket was answered %d", refused.Code)
	}
	if answered.Code != http.StatusNotFound || !strings.Contains(answered.Body.String(), "no browser") {
		t.Fatalf("answered %d %s", answered.Code, answered.Body)
	}
	if askedAt != "/v1/browser-screen/look" || asked["requesterEmail"] != "sample@example.com" || asked["place"] != "company" {
		t.Fatalf("the capability daemon was asked %v at %s", asked, askedAt)
	}
}
