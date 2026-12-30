package capabilityd

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

const (
	sessionOfThisComputer  = "session-of-this-computer"
	sharedTestClientID     = "the-client-every-company-shares"
	sharedTestClientSecret = "secret-only-the-company-app-holds"
)

type sharingAppStandIn struct {
	mutex    sync.Mutex
	provider *externalplugintest.Provider
	shared   []sharedClient
	asked    []string
}

func putASharingAppBefore(t *testing.T, service *Service, provider *externalplugintest.Provider) *sharingAppStandIn {
	t.Helper()
	sessionPath := filepath.Join(t.TempDir(), "host-session")
	if errorValue := os.WriteFile(sessionPath, []byte(sessionOfThisComputer+"\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	app := &sharingAppStandIn{provider: provider, shared: []sharedClient{}}
	service.Configuration.CentralPlaneAppURL = pluginTestAppURL
	service.Configuration.HostSessionPath = sessionPath
	service.externalHTTPClient = &http.Client{Transport: app}
	return app
}

func (app *sharingAppStandIn) shareAClient() {
	app.shared = []sharedClient{{ClientID: sharedTestClientID, TokenEndpoint: app.provider.Server.URL + externalplugintest.TokenPath}}
}

func (app *sharingAppStandIn) askedPaths() []string {
	app.mutex.Lock()
	defer app.mutex.Unlock()
	return append([]string{}, app.asked...)
}

func (app *sharingAppStandIn) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.URL.Hostname() != hostOf(pluginTestAppURL) {
		return app.provider.Server.Client().Transport.RoundTrip(request)
	}
	app.mutex.Lock()
	app.asked = append(app.asked, request.URL.Path)
	app.mutex.Unlock()
	if request.Header.Get("Authorization") != "Bearer "+sessionOfThisComputer {
		return answeredByTheCompanyApp(http.StatusUnauthorized, "no company computer credential"), nil
	}
	switch request.URL.Path {
	case sharedClientsPath:
		listed, errorValue := json.Marshal(sharedClientsAnswer{Clients: app.shared})
		return answeredByTheCompanyApp(http.StatusOK, string(listed)), errorValue
	case sharedClientTokenPath:
		return app.carry(request, externalplugintest.TokenPath)
	case sharedClientRevocationPath:
		return app.carry(request, externalplugintest.RevocationPath)
	}
	return answeredByTheCompanyApp(http.StatusNotFound, "no such route"), nil
}

func (app *sharingAppStandIn) carry(request *http.Request, providerPath string) (*http.Response, error) {
	if request.Header.Get("Origin") != pluginTestAppURL {
		return answeredByTheCompanyApp(http.StatusForbidden, "Cross-site POST form submissions are forbidden"), nil
	}
	body, errorValue := io.ReadAll(request.Body)
	if errorValue != nil {
		return nil, errorValue
	}
	form, errorValue := url.ParseQuery(string(body))
	if errorValue != nil || form.Get("client_id") != sharedTestClientID {
		return answeredByTheCompanyApp(http.StatusBadRequest, `{"error":"invalid_client"}`), nil
	}
	form.Del("client_id")
	carried, errorValue := http.NewRequestWithContext(request.Context(), http.MethodPost, app.provider.Server.URL+providerPath, strings.NewReader(form.Encode()))
	if errorValue != nil {
		return nil, errorValue
	}
	carried.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	carried.SetBasicAuth(sharedTestClientID, sharedTestClientSecret)
	return app.provider.Server.Client().Transport.RoundTrip(carried)
}

func answeredByTheCompanyApp(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Status: http.StatusText(status), Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{"Content-Type": {"application/json"}}}
}
