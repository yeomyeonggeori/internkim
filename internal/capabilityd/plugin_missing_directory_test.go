package capabilityd

import (
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

func newServedPluginRig(t *testing.T, files map[string]string) (*pluginTestRig, externalplugintest.ServedRepository) {
	t.Helper()
	repository := externalplugintest.ServeRepository(t, files)
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.service.pluginFetcher = externalplugin.Fetcher{Environment: repository.FetchEnvironment()}
	return rig, repository
}

func assertMissingDirectoryAnswer(t *testing.T, response capabilities.ToolInvokeResponse, repository externalplugintest.ServedRepository, missingPath string) {
	t.Helper()
	isNamingTheFacts := strings.Contains(response.Message, repository.Address+" at commit "+repository.Commit+" holds no directory "+missingPath) &&
		strings.Contains(response.Message, "The company's plugin directory is "+externalplugin.DefaultDirectoryRepository)
	if !response.IsError || response.ErrorCode != "not_found" || response.FailureStage != "target_resolution" || !isNamingTheFacts {
		t.Fatalf("response = %+v", response)
	}
}

func TestARepositoryWithoutPluginsIsAnsweredAsNoDirectoryNamingTheCompanysOwn(t *testing.T) {
	rig, repository := newServedPluginRig(t, map[string]string{"README.md": "a product, not a plugin directory"})
	listed := rig.invoke(t, pluginCall(pluginDirectoryListToolName, `{"repository":"`+repository.Address+`"}`))
	assertMissingDirectoryAnswer(t, listed, repository, externalplugin.DirectoryPluginsPath)
	named := rig.resolve(t, pluginCall(pluginAddToolName, `{"pluginHint":"google-workspace","repository":"`+repository.Address+`"}`))
	assertMissingDirectoryAnswer(t, named, repository, externalplugin.DirectoryPluginsPath)
}

func TestAPluginPathTheRepositoryLacksIsAnsweredNamingTheCompanysDirectory(t *testing.T) {
	rig, repository := newServedPluginRig(t, map[string]string{
		"plugins/sample-calendar/plugin.json": directoryManifest("sample-calendar", "0.2.0", ""),
		"plugins/README.md":                   "the plugins",
	})
	for _, path := range []string{"plugins/google-workspace", "plugins/README.md"} {
		response := rig.resolve(t, pluginCall(pluginAddToolName, `{"repository":"`+repository.Address+`","path":"`+path+`","reference":"HEAD"}`))
		assertMissingDirectoryAnswer(t, response, repository, path)
	}
	if len(rig.record.calls(pluginSetToolName)) != 0 {
		t.Fatal("a plugin at no path was written")
	}
}

func TestTheCompanysOwnDirectoryWithoutPluginsDoesNotPointAtItself(t *testing.T) {
	rig, repository := newServedPluginRig(t, map[string]string{"README.md": "emptied"})
	rig.service.Configuration.PluginDirectoryRepository = repository.Address
	response := rig.invoke(t, pluginCall(pluginDirectoryListToolName, `{}`))
	if response.ErrorCode != "not_found" || strings.Contains(response.Message, "The company's plugin directory is") {
		t.Fatalf("response = %+v", response)
	}
}

func TestARepositoryThatCannotBeReachedStillFailsToResolve(t *testing.T) {
	rig, repository := newServedPluginRig(t, map[string]string{"README.md": "elsewhere"})
	absent := strings.TrimSuffix(repository.Address, "/plugins/.git") + "/absent/.git"
	listed := rig.invoke(t, pluginCall(pluginDirectoryListToolName, `{"repository":"`+absent+`"}`))
	added := rig.resolve(t, pluginCall(pluginAddToolName, `{"repository":"`+absent+`","path":"plugins/google-workspace"}`))
	for _, response := range []capabilities.ToolInvokeResponse{listed, added} {
		if response.ErrorCode != "reference_unresolved" {
			t.Fatalf("response = %+v", response)
		}
	}
}
