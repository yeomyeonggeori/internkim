package capabilityd

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

const pluginTestDirectoryRepository = "https://git.example.com/directory"

func directoryManifest(name string, version string, extra string) string {
	return `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"` + name + `","version":"` + version + `"` + extra + `}`
}

func newDirectoryTestRig(t *testing.T) *pluginTestRig {
	t.Helper()
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.service.Configuration.PluginDirectoryRepository = pluginTestDirectoryRepository
	rig.fetcher.references = map[string]string{externalplugin.DefaultBranchReference: pluginTestCommit}
	rig.fetcher.directory = map[string]string{
		"sample-calendar/plugin.json":   directoryManifest("sample-calendar", "0.2.0", `,"displayName":"Sample Calendar","description":"Book meetings on a sample calendar."`),
		"scripted-calendar/plugin.json": directoryManifest("scripted-calendar", "0.3.0", ""),
	}
	rig.record.answers[pluginListToolName] = `{"result":{"count":1,"plugins":[{"pluginID":"plugin-1","name":"scripted-calendar","version":"0.1.0","repository":"` + pluginTestDirectoryRepository + `","commit":"` + strings.Repeat("b", 40) + `","path":"plugins/scripted-calendar"}]}}`
	return rig
}

func TestTheDirectoryMarksWhatTheCompanyInstalledWithItsVersion(t *testing.T) {
	rig := newDirectoryTestRig(t)
	response := rig.invoke(t, pluginCall(pluginDirectoryListToolName, `{}`))
	if response.IsError {
		t.Fatalf("response = %+v", response)
	}
	var listing pluginDirectoryListing
	json.Unmarshal(response.Result, &listing)
	displayName, description, installedVersion := "Sample Calendar", "Book meetings on a sample calendar.", "0.1.0"
	expected := pluginDirectoryListing{Repository: pluginTestDirectoryRepository, Commit: pluginTestCommit, Count: 2, Plugins: []listedPlugin{
		{Name: "sample-calendar", DisplayName: &displayName, Description: &description, Version: "0.2.0", Path: "plugins/sample-calendar"},
		{Name: "scripted-calendar", Version: "0.3.0", Path: "plugins/scripted-calendar", InstalledVersion: &installedVersion},
	}}
	if !reflect.DeepEqual(listing, expected) {
		t.Fatalf("listing = %s", response.Result)
	}
}

func TestAnotherRepositoryIsReadAsADirectoryWhenNamed(t *testing.T) {
	rig := newDirectoryTestRig(t)
	if response := rig.invoke(t, pluginCall(pluginDirectoryListToolName, `{"repository":"`+pluginTestRepository+`"}`)); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	if !reflect.DeepEqual(rig.fetcher.listed, []string{pluginTestRepository + "@" + pluginTestCommit}) {
		t.Fatalf("listed %v", rig.fetcher.listed)
	}
}
