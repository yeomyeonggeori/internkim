package blueclawworkspace

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const publishedPluginsPath = "../../plugins"

type publishedServerConfiguration struct {
	Type string `json:"type"`
	URL  string `json:"url"`
}

type publishedMCPConfiguration struct {
	Servers map[string]publishedServerConfiguration `json:"mcpServers"`
}

func TestEveryPluginThisRepositoryPublishesIsOneACompanyCanInstall(t *testing.T) {
	pluginPaths := publishedPluginPaths(t)
	if len(pluginPaths) == 0 {
		t.Fatalf("no plugin is published under %s", publishedPluginsPath)
	}
	for _, pluginPath := range pluginPaths {
		manifest, errorValue := ReadPluginManifest(pluginPath)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		if manifest.Name != filepath.Base(pluginPath) {
			t.Fatalf("%s names itself %q; a published plugin's directory carries its name", pluginPath, manifest.Name)
		}
		requireOnlyRemoteServers(t, pluginPath)
		requirePublishedSkillsWithinPromptBudget(t, pluginPath)
	}
}

func publishedPluginPaths(t *testing.T) []string {
	t.Helper()
	manifestPaths, errorValue := filepath.Glob(filepath.Join(publishedPluginsPath, "*", "plugin.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	pluginPaths := []string{}
	for _, manifestPath := range manifestPaths {
		pluginPaths = append(pluginPaths, filepath.Dir(manifestPath))
	}
	return pluginPaths
}

func requireOnlyRemoteServers(t *testing.T, pluginPath string) {
	t.Helper()
	configurationPath := filepath.Join(pluginPath, "mcp.json")
	document, errorValue := os.ReadFile(configurationPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	configuration := publishedMCPConfiguration{}
	if errorValue := json.Unmarshal(document, &configuration); errorValue != nil {
		t.Fatalf("%s: %v", configurationPath, errorValue)
	}
	if len(configuration.Servers) == 0 {
		t.Fatalf("%s names no server", configurationPath)
	}
	for serverName, server := range configuration.Servers {
		if server.Type != "streamable-http" || !strings.HasPrefix(server.URL, "https://") {
			t.Fatalf("%s: server %s is %s at %q; a company installs only streamable-http servers reached over HTTPS", configurationPath, serverName, server.Type, server.URL)
		}
	}
}

func requirePublishedSkillsWithinPromptBudget(t *testing.T, pluginPath string) {
	t.Helper()
	skillDocumentPaths, errorValue := filepath.Glob(filepath.Join(pluginPath, "skills", "*", "SKILL.md"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(skillDocumentPaths) == 0 {
		t.Fatalf("%s has no skill", pluginPath)
	}
	for _, skillDocumentPath := range skillDocumentPaths {
		requireSkillDocumentWithinPromptBudget(t, skillDocumentPath)
	}
}
