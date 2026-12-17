package capabilityd

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

const pluginTestHostCredential = "host-credential-for-the-test"

type companyAppStandIn struct {
	server     *httptest.Server
	isRefusing atomic.Bool
}

func startCompanyAppStandIn(t *testing.T, installedPlugins func() string) *companyAppStandIn {
	t.Helper()
	app := &companyAppStandIn{}
	app.server = httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet || request.URL.Path != installedPluginsPath {
			http.NotFound(responseWriter, request)
			return
		}
		if request.Header.Get("Authorization") != "Bearer "+pluginTestHostCredential {
			http.Error(responseWriter, "no company computer credential", http.StatusUnauthorized)
			return
		}
		if app.isRefusing.Load() {
			http.Error(responseWriter, "another box holds the company", http.StatusConflict)
			return
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.Write([]byte(installedPlugins()))
	}))
	t.Cleanup(app.server.Close)
	return app
}

func (rig *pluginTestRig) keepingCheckoutsFrom(t *testing.T, app *companyAppStandIn) string {
	t.Helper()
	credentialPath := filepath.Join(t.TempDir(), "agent-key")
	if errorValue := os.WriteFile(credentialPath, []byte(pluginTestHostCredential+"\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	root := filepath.Join(t.TempDir(), "plugins")
	rig.service.Configuration.CentralPlaneAppURL = app.server.URL
	rig.service.Configuration.HostSessionPath = credentialPath
	rig.service.Configuration.PluginCheckoutsPath = root
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	rig.service = rig.service.withPluginCheckoutsKept(ctx)
	return root
}

func (rig *pluginTestRig) installedPluginsAfterPluginSet() string {
	if len(rig.record.calls(pluginSetToolName)) == 0 {
		return `{"plugins":[]}`
	}
	return `{"plugins":[{"pluginID":"plugin-1","name":"scripted-calendar","repository":"` + pluginTestRepository + `","commit":"` + pluginTestCommit + `","path":""}]}`
}

func TestInstallingAPluginPlacesItsSkillsWhereTheAgentReadsThemBeforeAnswering(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true, IsClientMetadataDocumentSupported: true}, "[]")
	root := rig.keepingCheckoutsFrom(t, startCompanyAppStandIn(t, rig.installedPluginsAfterPluginSet))

	response := rig.invoke(t, pluginAddCall("[]"))
	if response.IsError {
		t.Fatalf("response = %+v", response)
	}
	document, errorValue := os.ReadFile(filepath.Join(root, "scripted-calendar", "skills", "setup", "SKILL.md"))
	if errorValue != nil || !strings.Contains(string(document), "name: setup") {
		t.Fatalf("the installed plugin's skill is not placed when plugin_add answers: %q, %v", document, errorValue)
	}
}

func TestARefusedPluginListLeavesThePlacedCheckoutsAlone(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true, IsClientMetadataDocumentSupported: true}, "[]")
	app := startCompanyAppStandIn(t, rig.installedPluginsAfterPluginSet)
	root := rig.keepingCheckoutsFrom(t, app)
	rig.invoke(t, pluginAddCall("[]"))

	app.isRefusing.Store(true)
	errorValue := rig.service.refreshPluginCheckouts(context.Background())
	if errorValue == nil || !strings.Contains(errorValue.Error(), "409") {
		t.Fatalf("a refused list was taken as an answer: %v", errorValue)
	}
	if _, errorValue := os.Stat(filepath.Join(root, "scripted-calendar", "skills", "setup", "SKILL.md")); errorValue != nil {
		t.Fatalf("a refused list removed what was placed: %v", errorValue)
	}
}
